//! A short-lived, shared list of agent processes on each host.
//!
//! The Kiro and Claude sources both need to know which processes are alive;
//! listing them costs a `wsl.exe` (or `tasklist`) spawn, so the list is cached
//! briefly and shared.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use super::host::Host;

/// How long a process list is reused.
const TTL: Duration = Duration::from_secs(2);
const TIMEOUT: Duration = Duration::from_secs(10);

/// Lists processes whose command line mentions an agent, with their cwd, as
/// `pid<TAB>cwd<TAB>args`. The `[c]`/`[k]` patterns keep the script from
/// matching its own command line.
const PS_SCRIPT: &str = r#"ps -eo pid=,args= | while read -r pid args; do case "$args" in *[c]laude*|*[C]laude*|*[k]iro*|*[K]iro*) printf '%s\t%s\t%s\n' "$pid" "$(readlink /proc/$pid/cwd 2>/dev/null)" "$args";; esac; done"#;

/// One running process.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Proc {
    pub pid: u32,
    /// Lower-cased executable name: `claude`, `kiro-cli`, `claude.exe`, `node.exe`.
    pub name: String,
    /// Full command line, when the host reports it (not on Windows).
    pub args: Option<String>,
    pub cwd: Option<String>,
}

impl Proc {
    /// Whether this is an interactive Claude Code session, not one of its
    /// helper processes (`claude daemon`, `claude bg-spare`, `claude mcp`, ...).
    pub fn is_claude_session(&self) -> bool {
        let Some(args) = &self.args else {
            return self.name == "claude.exe";
        };
        let mut words = args.split_whitespace();
        let first = words.next().unwrap_or_default();
        let base = first.rsplit(['/', '\\']).next().unwrap_or(first);
        let subcommand = if base == "claude" || base == "claude.exe" {
            words.next()
        } else if args.contains("@anthropic-ai/claude-code") || args.contains("claude-code/cli") {
            // `node .../claude-code/cli.js [subcommand]`
            words.find(|w| !w.starts_with('/') && !w.contains("cli.js"))
        } else {
            return false;
        };
        !matches!(
            subcommand,
            Some(
                "daemon"
                    | "bg-pty-host"
                    | "bg-spare"
                    | "mcp"
                    | "config"
                    | "update"
                    | "doctor"
                    | "install"
            )
        )
    }

    /// Whether a recorded pid plausibly still belongs to a Claude process.
    pub fn looks_like_claude(&self) -> bool {
        match &self.args {
            Some(args) => args.contains("claude"),
            None => matches!(self.name.as_str(), "claude.exe" | "node.exe" | "bun.exe"),
        }
    }

    /// Whether a recorded pid plausibly still belongs to a Kiro process.
    pub fn looks_like_kiro(&self) -> bool {
        match &self.args {
            Some(args) => args.to_ascii_lowercase().contains("kiro"),
            None => self.name.contains("kiro") || self.name == "node.exe",
        }
    }
}

/// Processes on one host, by pid.
#[derive(Debug, Clone, Default)]
pub struct ProcTable {
    procs: HashMap<u32, Proc>,
}

impl ProcTable {
    pub fn new(procs: impl IntoIterator<Item = Proc>) -> Self {
        Self {
            procs: procs.into_iter().map(|p| (p.pid, p)).collect(),
        }
    }

    pub fn get(&self, pid: u32) -> Option<&Proc> {
        self.procs.get(&pid)
    }

    pub fn iter(&self) -> impl Iterator<Item = &Proc> {
        self.procs.values()
    }
}

/// Parses `tasklist /FO CSV /NH`: `"claude.exe","24616","Console","1","38,228 K"`.
pub fn parse_tasklist(output: &str) -> Vec<Proc> {
    output
        .lines()
        .filter_map(|line| {
            let mut fields = line.trim().split("\",\"");
            let name = fields.next()?.trim_start_matches('"').to_ascii_lowercase();
            let pid = fields.next()?.trim_matches('"').parse().ok()?;
            Some(Proc {
                pid,
                name,
                args: None,
                cwd: None,
            })
        })
        .collect()
}

/// Parses [`PS_SCRIPT`]'s `pid<TAB>cwd<TAB>args` lines.
pub fn parse_ps(output: &str) -> Vec<Proc> {
    output
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(3, '\t');
            let pid = fields.next()?.trim().parse().ok()?;
            let cwd = fields.next()?.trim();
            let args = fields.next()?.trim();
            let first = args.split_whitespace().next()?;
            let name = first
                .rsplit('/')
                .next()
                .unwrap_or(first)
                .to_ascii_lowercase();
            Some(Proc {
                pid,
                name,
                args: Some(args.to_owned()),
                cwd: (!cwd.is_empty()).then(|| cwd.to_owned()),
            })
        })
        .collect()
}

type Slot = Arc<tokio::sync::Mutex<Option<(Instant, Arc<ProcTable>)>>>;

static TABLES: LazyLock<Mutex<HashMap<Host, Slot>>> = LazyLock::new(Default::default);

/// The agent processes on `host`, listed at most every [`TTL`].
pub async fn processes(host: &Host) -> anyhow::Result<Arc<ProcTable>> {
    let slot = Arc::clone(TABLES.lock().unwrap().entry(host.clone()).or_default());
    // Held across the listing, so concurrent callers wait for one result.
    let mut slot = slot.lock().await;
    if let Some((at, table)) = slot.as_ref()
        && at.elapsed() < TTL
    {
        return Ok(Arc::clone(table));
    }
    let procs = if matches!(host, Host::Local) && cfg!(windows) {
        parse_tasklist(
            &host
                .run("tasklist", &["/FO", "CSV", "/NH"], TIMEOUT)
                .await?,
        )
    } else {
        parse_ps(&host.run("sh", &["-c", PS_SCRIPT], TIMEOUT).await?)
    };
    let table = Arc::new(ProcTable::new(procs));
    *slot = Some((Instant::now(), Arc::clone(&table)));
    Ok(table)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tasklist_csv() {
        let procs = parse_tasklist(
            "\"System Idle Process\",\"0\",\"Services\",\"0\",\"8 K\"\r\n\"claude.exe\",\"24616\",\"Console\",\"1\",\"38,228 K\"\r\n\r\n",
        );
        assert_eq!(procs.len(), 2);
        assert_eq!(procs[1].pid, 24616);
        assert_eq!(procs[1].name, "claude.exe");
        assert!(!procs[0].looks_like_kiro());
        assert!(procs[1].is_claude_session());
        assert!(!procs[0].looks_like_claude());
    }

    #[test]
    fn parses_ps_lines_and_spots_claude_sessions() {
        let procs = parse_ps(concat!(
            "13612\t/home/dev/Projects/penguin\tclaude --dangerously-skip-permissions -c\n",
            "136654\t/home/dev\tclaude bg-pty-host --bg-pty-host /tmp/x.sock 200 50\n",
            "301587\t/home/dev\t/home/dev/.local/bin/claude daemon run --json-path /x\n",
            "4242\t\tnode /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js\n",
            "777\t/home/dev/Projects/office\tkiro-cli chat\n",
            "garbage\n",
        ));
        assert_eq!(procs.len(), 5);
        let sessions: Vec<u32> = procs
            .iter()
            .filter(|p| p.is_claude_session())
            .map(|p| p.pid)
            .collect();
        assert_eq!(sessions, vec![13612, 4242]);
        assert_eq!(procs[0].cwd.as_deref(), Some("/home/dev/Projects/penguin"));
        assert_eq!(procs[3].cwd, None);
        assert_eq!(procs[2].name, "claude");
        assert!(procs[4].looks_like_kiro());
        assert!(!procs[0].looks_like_kiro());
        assert!(!procs[4].looks_like_claude());
    }

    /// Prints the agent processes on every host. Run with
    /// `cargo test live_processes -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "lists real processes on this machine"]
    async fn live_processes() {
        for host in crate::sources::host::discover().await {
            match processes(&host).await {
                Ok(table) => {
                    let claude = table.iter().filter(|p| p.is_claude_session()).count();
                    let kiro = table.iter().filter(|p| p.looks_like_kiro()).count();
                    println!("{host}: {claude} claude sessions, {kiro} kiro-like processes");
                }
                Err(err) => println!("{host}: error {err:#}"),
            }
        }
    }
}
