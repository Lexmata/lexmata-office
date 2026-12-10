//! Tauri commands that act on a worker through herdr: read its screen,
//! focus its pane, or type a prompt into it.

use std::time::Duration;

use crate::sources::host::Host;

const COMMAND_TIMEOUT: Duration = Duration::from_secs(15);
/// The most terminal lines the panel may ask for.
const MAX_LINES: u32 = 400;

/// Where a herdr worker lives: its host and pane, parsed from its worker id.
#[derive(Debug, PartialEq, Eq)]
pub struct HerdrTarget {
    pub host: Host,
    pub pane: String,
}

/// Parses `herdr:<host>:<pane>`, where the host is `windows`, `local` or
/// `wsl:<distro>` and the pane id itself contains a colon (`w15:p1`).
pub fn parse_target(id: &str) -> Result<HerdrTarget, String> {
    let rest = id
        .strip_prefix("herdr:")
        .ok_or_else(|| "only herdr workers can be controlled from the office".to_owned())?;
    let (host, pane) = if let Some(after) = rest.strip_prefix("wsl:") {
        let (distro, pane) = after
            .split_once(':')
            .ok_or_else(|| format!("malformed worker id: {id}"))?;
        (Host::Wsl(distro.to_owned()), pane)
    } else {
        let (host, pane) = rest
            .split_once(':')
            .ok_or_else(|| format!("malformed worker id: {id}"))?;
        match host {
            "windows" | "local" => (Host::Local, pane),
            other => return Err(format!("unknown host {other} in worker id {id}")),
        }
    };
    if pane.is_empty() || pane.starts_with('-') {
        return Err(format!("malformed pane in worker id: {id}"));
    }
    Ok(HerdrTarget {
        host,
        pane: pane.to_owned(),
    })
}

/// Runs `herdr <args>` on the target's host. Inside WSL it goes through a
/// login shell (for PATH) with the arguments passed positionally, so nothing
/// the user types is ever parsed by the shell.
async fn herdr(host: &Host, args: &[&str]) -> Result<String, String> {
    let result = match host {
        Host::Local => host.run("herdr", args, COMMAND_TIMEOUT).await,
        Host::Wsl(_) => {
            let mut shell_args = vec!["-lc", r#"exec herdr "$@""#, "herdr"];
            shell_args.extend_from_slice(args);
            host.run("sh", &shell_args, COMMAND_TIMEOUT).await
        }
    };
    let out = result.map_err(|err| format!("{err:#}"))?;
    match herdr_error(&out) {
        Some(message) => Err(message),
        None => Ok(out),
    }
}

/// herdr reports failures as a JSON envelope, `{"error":{"code","message"}}`.
fn herdr_error(out: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(out.trim()).ok()?;
    let error = value.get("error")?;
    Some(
        error
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("herdr reported an error")
            .to_owned(),
    )
}

/// Workers in other offices can be watched, never driven.
fn refuse_remote(id: &str) -> Result<(), String> {
    match crate::lan::parse_remote(id) {
        Some((office, _)) => Err(format!(
            "this worker is in the office on {office}: it can be watched but not driven from here"
        )),
        None => Ok(()),
    }
}

/// The last `lines` lines of the worker's terminal, as plain text. Workers in
/// other offices are read through their office.
#[tauri::command]
pub async fn read_worker(
    lan: tauri::State<'_, std::sync::Arc<crate::lan::Lan>>,
    id: String,
    lines: Option<u32>,
) -> Result<String, String> {
    let lines = lines.unwrap_or(40).clamp(1, MAX_LINES);
    match crate::lan::parse_remote(&id) {
        Some((office, worker)) => lan.peek(office, worker, lines).await,
        None => read_local(&id, lines).await,
    }
}

/// Reads one of this machine's own workers.
pub async fn read_local(id: &str, lines: u32) -> Result<String, String> {
    let target = parse_target(id)?;
    let lines = lines.clamp(1, MAX_LINES).to_string();
    herdr(
        &target.host,
        &[
            "agent",
            "read",
            &target.pane,
            "--lines",
            &lines,
            "--format",
            "text",
        ],
    )
    .await
}

/// Brings the worker's pane to the front in herdr.
#[tauri::command]
pub async fn focus_worker(id: String) -> Result<(), String> {
    refuse_remote(&id)?;
    let target = parse_target(&id)?;
    herdr(&target.host, &["agent", "focus", &target.pane])
        .await
        .map(|_| ())
}

/// Submits `text` to the worker as a prompt ("tap on the shoulder").
#[tauri::command]
pub async fn prompt_worker(id: String, text: String) -> Result<(), String> {
    refuse_remote(&id)?;
    let target = parse_target(&id)?;
    let text = text.trim();
    if text.is_empty() {
        return Err("nothing to send".to_owned());
    }
    // herdr has no `--`; a leading space keeps text like "-v please" from reading as a flag.
    let text = if text.starts_with('-') {
        format!(" {text}")
    } else {
        text.to_owned()
    };
    herdr(&target.host, &["agent", "prompt", &target.pane, &text])
        .await
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_wsl_targets() {
        assert_eq!(
            parse_target("herdr:wsl:Ubuntu:w15:p1"),
            Ok(HerdrTarget {
                host: Host::Wsl("Ubuntu".into()),
                pane: "w15:p1".into()
            })
        );
    }

    #[test]
    fn parses_local_targets() {
        for id in ["herdr:windows:wC:p2", "herdr:local:wC:p2"] {
            assert_eq!(
                parse_target(id),
                Ok(HerdrTarget {
                    host: Host::Local,
                    pane: "wC:p2".into()
                })
            );
        }
    }

    #[test]
    fn reads_herdr_error_envelopes() {
        let out = r#"{"error":{"code":"agent_not_found","message":"agent target w9:p9 not found"},"id":"x"}"#;
        assert_eq!(
            herdr_error(out).as_deref(),
            Some("agent target w9:p9 not found")
        );
        assert_eq!(herdr_error("plain terminal text\n"), None);
        assert_eq!(herdr_error(r#"{"result":{}}"#), None);
    }

    #[test]
    fn rejects_other_sources_and_junk() {
        assert!(parse_target("kiro:windows:abc").is_err());
        assert!(parse_target("fake:local:1").is_err());
        assert!(parse_target("herdr:mars:w1:p1").is_err());
        assert!(parse_target("herdr:wsl:Ubuntu").is_err());
        assert!(parse_target("herdr:windows:").is_err());
        // A pane that would read as a flag.
        assert!(parse_target("herdr:windows:--help").is_err());
    }
}
