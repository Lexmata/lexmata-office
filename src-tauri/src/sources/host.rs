//! Hosts agents can run on: this machine, plus each WSL distro when on Windows.

use std::collections::HashMap;
use std::fmt;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context, bail};
use tokio::process::Command;

use super::RepoInfo;

/// How long a repo lookup stays fresh; branches change, so not forever.
const REPO_TTL: Duration = Duration::from_secs(15);

/// Each host's home directory, as a path this process can open. Looked up once.
static HOMES: LazyLock<Mutex<HashMap<Host, PathBuf>>> = LazyLock::new(Default::default);

/// Windows' `CREATE_NO_WINDOW`: keeps child consoles from flashing up.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// A machine or WSL distro that agents run on.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Host {
    /// The machine the app runs on.
    Local,
    /// A WSL distro, reached through `wsl.exe -d <name>`.
    Wsl(String),
}

impl Host {
    /// Stable id used in worker ids: `windows` (or `local` off Windows) or `wsl:<distro>`.
    pub fn id(&self) -> String {
        match self {
            Self::Local if cfg!(windows) => "windows".to_owned(),
            Self::Local => "local".to_owned(),
            Self::Wsl(distro) => format!("wsl:{distro}"),
        }
    }

    /// A command that runs `program` on this host, with no console window and
    /// killed if dropped.
    pub fn command(&self, program: &str, args: &[&str]) -> Command {
        let mut cmd = match self {
            Self::Local => Command::new(program),
            Self::Wsl(distro) => {
                let mut cmd = Command::new("wsl.exe");
                cmd.args(["-d", distro, "-e", program]);
                cmd
            }
        };
        cmd.args(args)
            .env("WSL_UTF8", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }

    /// Runs `program` and returns its stdout, failing on a non-zero exit or timeout.
    pub async fn run(
        &self,
        program: &str,
        args: &[&str],
        timeout: Duration,
    ) -> anyhow::Result<String> {
        let output = tokio::time::timeout(timeout, self.command(program, args).output())
            .await
            .with_context(|| format!("{program} timed out on {self}"))?
            .with_context(|| format!("could not start {program} on {self}"))?;
        if !output.status.success() {
            bail!(
                "{program} failed on {self} ({}): {}",
                output.status,
                String::from_utf8_lossy(&output.stderr).trim()
            );
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// `path`, absolute on this host, as a path this process can open. WSL
    /// files are reached over `\\wsl.localhost\<distro>`.
    pub fn local_path(&self, path: &str) -> PathBuf {
        match self {
            Self::Local => PathBuf::from(path),
            Self::Wsl(distro) => PathBuf::from(format!(
                r"\\wsl.localhost\{distro}{}",
                path.replace('/', "\\")
            )),
        }
    }

    /// The user's home directory on this host, as a path this process can open.
    pub async fn home(&self) -> anyhow::Result<PathBuf> {
        if let Some(home) = HOMES.lock().unwrap().get(self) {
            return Ok(home.clone());
        }
        let home = match self {
            Self::Local => std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
                .map(PathBuf::from)
                .context("no home directory")?,
            Self::Wsl(_) => {
                let out = self
                    .run(
                        "sh",
                        &["-c", "printf %s \"$HOME\""],
                        Duration::from_secs(10),
                    )
                    .await?;
                let dir = out.trim();
                if !dir.starts_with('/') {
                    bail!("odd $HOME on {self}: {dir:?}");
                }
                self.local_path(dir)
            }
        };
        HOMES.lock().unwrap().insert(self.clone(), home.clone());
        Ok(home)
    }

    /// The git repository containing `cwd` on this host, if any.
    pub async fn repo_info(&self, cwd: &str) -> Option<RepoInfo> {
        let out = self
            .run(
                "git",
                &[
                    "-C",
                    cwd,
                    "rev-parse",
                    "--path-format=absolute",
                    "--show-toplevel",
                    "--git-dir",
                    "--git-common-dir",
                    "--abbrev-ref",
                    "HEAD",
                ],
                Duration::from_secs(5),
            )
            .await
            .ok()?;
        parse_rev_parse(&out)
    }
}

impl fmt::Display for Host {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.id())
    }
}

/// A directory on a host.
type RepoKey = (Host, String);

/// Remembers [`Host::repo_info`] lookups for a while.
#[derive(Default)]
pub struct RepoCache {
    repos: Mutex<HashMap<RepoKey, (Instant, Option<RepoInfo>)>>,
}

impl RepoCache {
    pub async fn get(&self, host: &Host, dir: &str) -> Option<RepoInfo> {
        let key = (host.clone(), dir.to_owned());
        if let Some((at, repo)) = self.repos.lock().unwrap().get(&key)
            && at.elapsed() < REPO_TTL
        {
            return repo.clone();
        }
        let repo = host.repo_info(dir).await;
        let mut repos = self.repos.lock().unwrap();
        repos.retain(|_, (at, _)| at.elapsed() < REPO_TTL * 4);
        repos.insert(key, (Instant::now(), repo.clone()));
        repo
    }
}

/// Every host to watch: this machine, plus usable WSL distros on Windows.
pub async fn discover() -> Vec<Host> {
    let mut hosts = vec![Host::Local];
    if cfg!(windows) {
        match Host::Local
            .run("wsl.exe", &["-l", "-q"], Duration::from_secs(10))
            .await
        {
            Ok(out) => hosts.extend(parse_distros(&out).into_iter().map(Host::Wsl)),
            Err(err) => eprintln!("[office] no WSL distros: {err:#}"),
        }
    }
    hosts
}

/// Distro names from `wsl.exe -l -q`, minus Docker's internal distros.
///
/// `WSL_UTF8=1` makes wsl.exe print UTF-8; older builds ignore it and print
/// UTF-16, which arrives here with NULs between the characters.
pub fn parse_distros(output: &str) -> Vec<String> {
    output
        .replace('\0', "")
        .lines()
        .map(|line| line.trim().trim_start_matches('\u{feff}').to_owned())
        .filter(|name| !name.is_empty() && !name.starts_with("docker-desktop"))
        .collect()
}

/// Parses the four lines printed by [`Host::repo_info`]'s `git rev-parse`.
pub fn parse_rev_parse(output: &str) -> Option<RepoInfo> {
    let mut lines = output.lines().map(str::trim);
    let toplevel = lines.next().filter(|l| !l.is_empty())?;
    let git_dir = lines.next()?;
    let common_dir = lines.next()?;
    let branch = lines
        .next()
        .filter(|b| !b.is_empty() && *b != "HEAD")
        .map(str::to_owned);

    let common = common_dir.trim_end_matches('/');
    let in_worktree = git_dir.trim_end_matches('/') != common;
    // The main checkout is the common dir's parent when it is a `.git` folder;
    // a bare or unusual layout falls back to the current toplevel.
    let root = match common.strip_suffix("/.git") {
        Some(parent) if in_worktree => parent.to_owned(),
        _ => toplevel.to_owned(),
    };
    let name = root
        .rsplit(['/', '\\'])
        .find(|s| !s.is_empty())
        .unwrap_or(&root)
        .to_owned();

    Some(RepoInfo {
        root,
        name,
        branch,
        worktree: in_worktree.then(|| toplevel.to_owned()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_ids() {
        assert_eq!(Host::Wsl("Ubuntu".into()).id(), "wsl:Ubuntu");
        let local = Host::Local.id();
        assert!(local == "windows" || local == "local");
    }

    #[test]
    fn wsl_paths_go_through_the_unc_share() {
        let host = Host::Wsl("Ubuntu".into());
        assert_eq!(
            host.local_path("/home/dev/.kiro"),
            PathBuf::from(r"\\wsl.localhost\Ubuntu\home\dev\.kiro")
        );
        assert_eq!(Host::Local.local_path("/x/y"), PathBuf::from("/x/y"));
    }

    #[test]
    fn distros_skip_docker_and_handle_utf16() {
        assert_eq!(
            parse_distros("Ubuntu\r\ndocker-desktop\r\n\r\n"),
            vec!["Ubuntu"]
        );
        let utf16ish = "\u{feff}U\0b\0u\0n\0t\0u\0\r\0\n\0D\0e\0b\0i\0a\0n\0\r\0\n\0";
        assert_eq!(parse_distros(utf16ish), vec!["Ubuntu", "Debian"]);
    }

    #[test]
    fn rev_parse_in_main_checkout() {
        let repo = parse_rev_parse(
            "C:/Users/dev/Projects/office\nC:/Users/dev/Projects/office/.git\nC:/Users/dev/Projects/office/.git\ndevelop\n",
        )
        .unwrap();
        assert_eq!(repo.root, "C:/Users/dev/Projects/office");
        assert_eq!(repo.name, "office");
        assert_eq!(repo.branch.as_deref(), Some("develop"));
        assert_eq!(repo.worktree, None);
    }

    #[test]
    fn rev_parse_in_linked_worktree_points_at_main_repo() {
        let repo = parse_rev_parse(
            "/home/dev/office/.worktrees/feature/x\n/home/dev/office/.git/worktrees/x\n/home/dev/office/.git\nfeature/x\n",
        )
        .unwrap();
        assert_eq!(repo.root, "/home/dev/office");
        assert_eq!(repo.name, "office");
        assert_eq!(repo.branch.as_deref(), Some("feature/x"));
        assert_eq!(
            repo.worktree.as_deref(),
            Some("/home/dev/office/.worktrees/feature/x")
        );
    }

    #[test]
    fn rev_parse_detached_head_has_no_branch() {
        let repo = parse_rev_parse("/r\n/r/.git\n/r/.git\nHEAD\n").unwrap();
        assert_eq!(repo.branch, None);
        assert_eq!(repo.name, "r");
    }

    #[test]
    fn rev_parse_rejects_empty_output() {
        assert_eq!(parse_rev_parse(""), None);
    }
}
