//! Offices on the local network find each other over mDNS and share their workers.
//!
//! Each office advertises `_lexmata-office._tcp` and serves its own workers
//! (never ones it learned from peers) over plain HTTP, read-only:
//!
//! - `GET /v1/workers`: this office's name and its local workers.
//! - `GET /v1/peek?id=<worker>&lines=<n>`: the last lines of a local worker's terminal.
//!
//! It polls every peer it discovers and adds their workers to its own office,
//! with ids prefixed `lan:<office>:` and `office` set. Remote workers can be
//! watched and peeked at, but never prompted or focused. Sharing can be turned
//! off from the tray; browsing for other offices carries on regardless.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::poller::OfficeState;
use crate::sources::Observation;

pub const SERVICE_TYPE: &str = "_lexmata-office._tcp.local.";
/// Protocol version, advertised in TXT and checked on every response.
const PROTOCOL: u32 = 1;
/// Fixed so a firewall rule keeps working; another free port is used if it is taken.
const PREFERRED_PORT: u16 = 17623;
const POLL_EVERY: Duration = Duration::from_secs(2);
const HTTP_TIMEOUT: Duration = Duration::from_secs(2);
/// A peer that stops answering keeps its workers this long.
const PEER_STALE: Duration = Duration::from_secs(15);
const MAX_PEEK_LINES: u32 = 200;

/// What `/v1/workers` returns.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficeReport {
    pub protocol: u32,
    pub name: String,
    pub workers: Vec<Observation>,
}

#[derive(Debug)]
struct Peer {
    name: String,
    addrs: Vec<SocketAddr>,
    /// The address that last answered, tried first.
    live: Option<SocketAddr>,
    last: Option<(Instant, Vec<Observation>)>,
}

/// A peer as shown in the UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerStatus {
    pub name: String,
    pub address: Option<String>,
    pub online: bool,
    pub workers: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanStatus {
    pub name: String,
    pub sharing: bool,
    pub port: u16,
    pub peers: Vec<PeerStatus>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Settings {
    sharing: Option<bool>,
}

pub struct Lan {
    name: String,
    /// Random per run, to recognise our own advertisement.
    nonce: String,
    sharing: AtomicBool,
    port: AtomicU16,
    /// Keyed by mDNS full name.
    peers: Mutex<HashMap<String, Peer>>,
    daemon: Mutex<Option<ServiceDaemon>>,
    settings_path: PathBuf,
    http: reqwest::Client,
}

/// Turns a hostname into a short, URL- and id-safe office name.
pub fn office_name(hostname: &str) -> String {
    let name: String = hostname
        .split('.')
        .next()
        .unwrap_or_default()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let name = name.trim_matches('-');
    if name.is_empty() {
        "office".to_owned()
    } else {
        name.to_owned()
    }
}

/// Takes a peer's worker into this office, or drops it if the peer relayed it.
pub fn adopt(office: &str, mut obs: Observation) -> Option<Observation> {
    if obs.office.is_some() {
        return None;
    }
    obs.id = format!("lan:{office}:{}", obs.id);
    obs.office = Some(office.to_owned());
    obs.focused = false;
    Some(obs)
}

/// Addresses worth trying for a peer, best first: LAN IPv4, then global IPv6,
/// then loopback, which only works for an office on this same machine.
/// Link-local IPv6 needs a zone id that URLs cannot carry, so it is skipped.
pub fn usable_addrs(ips: impl IntoIterator<Item = IpAddr>, port: u16) -> Vec<SocketAddr> {
    let rank = |ip: &IpAddr| match ip {
        IpAddr::V4(v4) if v4.is_loopback() => Some(2),
        IpAddr::V4(v4) if v4.is_link_local() || v4.is_unspecified() => None,
        IpAddr::V4(_) => Some(0),
        IpAddr::V6(v6) if v6.is_loopback() || v6.is_unspecified() || v6.is_unicast_link_local() => {
            None
        }
        IpAddr::V6(_) => Some(1),
    };
    let mut ranked: Vec<(u8, IpAddr)> = ips
        .into_iter()
        .filter_map(|ip| rank(&ip).map(|r| (r, ip)))
        .collect();
    ranked.sort();
    ranked.dedup();
    ranked
        .into_iter()
        .map(|(_, ip)| SocketAddr::new(ip, port))
        .collect()
}

/// Splits `lan:<office>:<worker id>`.
pub fn parse_remote(id: &str) -> Option<(&str, &str)> {
    let rest = id.strip_prefix("lan:")?;
    let (office, worker) = rest.split_once(':')?;
    (!office.is_empty() && !worker.is_empty()).then_some((office, worker))
}

impl Lan {
    fn new(settings_path: PathBuf) -> Self {
        let settings: Settings = std::fs::read(&settings_path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        // OFFICE_NAME overrides the hostname, e.g. to run two offices on one machine.
        let hostname = std::env::var("OFFICE_NAME")
            .ok()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| gethostname::gethostname().to_string_lossy().into_owned());
        Self {
            name: office_name(&hostname),
            nonce: format!("{:016x}", rand_u64()),
            sharing: AtomicBool::new(settings.sharing.unwrap_or(true)),
            port: AtomicU16::new(0),
            peers: Mutex::new(HashMap::new()),
            daemon: Mutex::new(None),
            settings_path,
            http: reqwest::Client::builder()
                .timeout(HTTP_TIMEOUT)
                .no_proxy()
                .build()
                .expect("an HTTP client without TLS always builds"),
        }
    }

    pub fn sharing(&self) -> bool {
        self.sharing.load(Ordering::Relaxed)
    }

    /// Turns sharing on or off, re-advertising or withdrawing this office.
    pub fn set_sharing(&self, on: bool) {
        self.sharing.store(on, Ordering::Relaxed);
        let settings = Settings { sharing: Some(on) };
        if let Some(dir) = self.settings_path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Err(err) = std::fs::write(
            &self.settings_path,
            serde_json::to_vec(&settings).unwrap_or_default(),
        ) {
            eprintln!("[office] could not save network settings: {err}");
        }
        if let Some(daemon) = self.daemon.lock().unwrap().as_ref() {
            if on {
                self.advertise(daemon);
            } else {
                let _ = daemon.unregister(&self.fullname());
            }
        }
    }

    fn fullname(&self) -> String {
        format!("{}.{SERVICE_TYPE}", self.name)
    }

    fn advertise(&self, daemon: &ServiceDaemon) {
        let port = self.port.load(Ordering::Relaxed);
        let txt = [
            ("v", PROTOCOL.to_string()),
            ("name", self.name.clone()),
            ("nonce", self.nonce.clone()),
        ];
        let info = ServiceInfo::new(
            SERVICE_TYPE,
            &self.name,
            &format!("{}.local.", self.name),
            "",
            port,
            &txt[..],
        )
        .map(ServiceInfo::enable_addr_auto);
        match info.and_then(|info| daemon.register(info)) {
            Ok(()) => eprintln!(
                "[office] sharing on the network as {} (port {port})",
                self.name
            ),
            Err(err) => eprintln!("[office] could not advertise on the network: {err}"),
        }
    }

    /// Every fresh worker from every peer, ready to merge.
    pub fn remote_observations(&self) -> Vec<Observation> {
        self.peers
            .lock()
            .unwrap()
            .values()
            .filter_map(|peer| peer.last.as_ref())
            .filter(|(at, _)| at.elapsed() < PEER_STALE)
            .flat_map(|(_, workers)| workers.iter().cloned())
            .collect()
    }

    pub fn status(&self) -> LanStatus {
        let mut peers: Vec<PeerStatus> = self
            .peers
            .lock()
            .unwrap()
            .values()
            .map(|peer| {
                let fresh = peer
                    .last
                    .as_ref()
                    .filter(|(at, _)| at.elapsed() < PEER_STALE);
                PeerStatus {
                    name: peer.name.clone(),
                    address: peer.live.map(|a| a.to_string()),
                    online: fresh.is_some(),
                    workers: fresh.map_or(0, |(_, w)| w.len()),
                }
            })
            .collect();
        peers.sort_by(|a, b| a.name.cmp(&b.name));
        LanStatus {
            name: self.name.clone(),
            sharing: self.sharing(),
            port: self.port.load(Ordering::Relaxed),
            peers,
        }
    }

    /// Reads a remote worker's terminal through its office.
    pub async fn peek(&self, office: &str, worker: &str, lines: u32) -> Result<String, String> {
        let addr = {
            let peers = self.peers.lock().unwrap();
            peers
                .values()
                .find(|p| p.name == office)
                .and_then(|p| p.live.or_else(|| p.addrs.first().copied()))
                .ok_or_else(|| format!("the office {office} is not on the network right now"))?
        };
        let response = self
            .http
            .get(format!("http://{addr}/v1/peek"))
            .query(&[("id", worker), ("lines", &lines.to_string())])
            .send()
            .await
            .map_err(|err| format!("could not reach {office}: {err}"))?;
        let status = response.status();
        let text = response.text().await.map_err(|err| err.to_string())?;
        if status.is_success() {
            Ok(text)
        } else {
            Err(text)
        }
    }

    async fn fetch(&self, name: &str, addrs: &[SocketAddr]) -> Option<(SocketAddr, OfficeReport)> {
        for &addr in addrs {
            let Ok(response) = self
                .http
                .get(format!("http://{addr}/v1/workers"))
                .send()
                .await
            else {
                continue;
            };
            if !response.status().is_success() {
                continue;
            }
            // The name check keeps a loopback address from reaching some other office.
            if let Ok(report) = response.json::<OfficeReport>().await
                && report.protocol == PROTOCOL
                && office_name(&report.name) == name
            {
                return Some((addr, report));
            }
        }
        None
    }
}

fn rand_u64() -> u64 {
    use std::hash::{BuildHasher, RandomState};
    RandomState::new().hash_one(std::time::SystemTime::now())
}

/// Starts sharing, discovery and peer polling.
pub fn spawn(app: &AppHandle) -> tauri::Result<()> {
    let settings_path = app.path().app_data_dir()?.join("lan.json");
    let lan = Arc::new(Lan::new(settings_path));
    app.manage(Arc::clone(&lan));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = run(app, lan).await {
            eprintln!("[office] network sharing stopped: {err:#}");
        }
    });
    Ok(())
}

async fn run(app: AppHandle, lan: Arc<Lan>) -> anyhow::Result<()> {
    let listener = match tokio::net::TcpListener::bind(("0.0.0.0", PREFERRED_PORT)).await {
        Ok(listener) => listener,
        Err(err) => {
            eprintln!("[office] port {PREFERRED_PORT} is taken ({err}); sharing on another");
            tokio::net::TcpListener::bind(("0.0.0.0", 0)).await?
        }
    };
    lan.port
        .store(listener.local_addr()?.port(), Ordering::Relaxed);
    let router = Router::new()
        .route("/v1/workers", get(workers))
        .route("/v1/peek", get(peek))
        .with_state(app.clone());
    tauri::async_runtime::spawn(async move {
        if let Err(err) = axum::serve(listener, router).await {
            eprintln!("[office] network server stopped: {err}");
        }
    });

    let daemon = ServiceDaemon::new()?;
    if lan.sharing() {
        lan.advertise(&daemon);
    }
    let events = daemon.browse(SERVICE_TYPE)?;
    *lan.daemon.lock().unwrap() = Some(daemon);

    let browse_lan = Arc::clone(&lan);
    tauri::async_runtime::spawn(async move {
        while let Ok(event) = events.recv_async().await {
            browse_lan.on_event(event);
        }
    });

    let mut ticker = tokio::time::interval(POLL_EVERY);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        ticker.tick().await;
        let targets: Vec<(String, String, Vec<SocketAddr>)> = lan
            .peers
            .lock()
            .unwrap()
            .iter()
            .map(|(key, peer)| {
                let mut addrs = peer.addrs.clone();
                if let Some(live) = peer.live {
                    addrs.retain(|a| *a != live);
                    addrs.insert(0, live);
                }
                (key.clone(), peer.name.clone(), addrs)
            })
            .collect();
        let polls = targets.into_iter().map(|(key, name, addrs)| {
            let lan = Arc::clone(&lan);
            async move {
                let result = lan.fetch(&name, &addrs).await;
                (key, name, result)
            }
        });
        for (key, name, result) in futures_join_all(polls).await {
            let mut peers = lan.peers.lock().unwrap();
            let Some(peer) = peers.get_mut(&key) else {
                continue;
            };
            if let Some((addr, report)) = result {
                if peer.live.is_none()
                    || peer
                        .last
                        .as_ref()
                        .is_none_or(|(at, _)| at.elapsed() >= PEER_STALE)
                {
                    eprintln!("[office] connected to {name} at {addr}");
                }
                peer.live = Some(addr);
                let workers = report
                    .workers
                    .into_iter()
                    .filter_map(|w| adopt(&name, w))
                    .collect();
                peer.last = Some((Instant::now(), workers));
            } else if peer.live.take().is_some() {
                eprintln!("[office] lost contact with {name}");
            }
        }
    }
}

/// Runs futures concurrently and collects their results in order.
async fn futures_join_all<F: std::future::Future + Send + 'static>(
    futures: impl Iterator<Item = F>,
) -> Vec<F::Output>
where
    F::Output: Send + 'static,
{
    let handles: Vec<_> = futures.map(tokio::spawn).collect();
    let mut out = Vec::with_capacity(handles.len());
    for handle in handles {
        if let Ok(value) = handle.await {
            out.push(value);
        }
    }
    out
}

impl Lan {
    fn on_event(&self, event: ServiceEvent) {
        match event {
            ServiceEvent::ServiceResolved(info) => {
                if info.get_property_val_str("nonce") == Some(self.nonce.as_str()) {
                    return;
                }
                if info.get_property_val_str("v") != Some(PROTOCOL.to_string().as_str()) {
                    return;
                }
                let name = office_name(info.get_property_val_str("name").unwrap_or(&info.host));
                if name == self.name {
                    eprintln!("[office] ignoring another office also called {name}");
                    return;
                }
                if std::env::var("OFFICE_DEBUG").is_ok() {
                    eprintln!(
                        "[office] resolved {} raw addresses {:?}",
                        info.fullname, info.addresses
                    );
                }
                let addrs =
                    usable_addrs(info.addresses.iter().map(|ip| ip.to_ip_addr()), info.port);
                let mut peers = self.peers.lock().unwrap();
                let peer = peers.entry(info.fullname.clone()).or_insert_with(|| {
                    eprintln!("[office] found {name} on the network");
                    Peer {
                        name: name.clone(),
                        addrs: Vec::new(),
                        live: None,
                        last: None,
                    }
                });
                if peer.addrs != addrs {
                    eprintln!("[office] {name} is at {addrs:?}");
                }
                peer.name = name;
                peer.addrs = addrs;
            }
            ServiceEvent::ServiceRemoved(_, fullname) => {
                if let Some(peer) = self.peers.lock().unwrap().remove(&fullname) {
                    eprintln!("[office] {} left the network", peer.name);
                }
            }
            _ => {}
        }
    }
}

/// This office's own workers: ones it learned from peers are never relayed.
fn local_workers(app: &AppHandle) -> Vec<Observation> {
    app.state::<OfficeState>()
        .snapshot()
        .workers
        .into_iter()
        .map(|w| w.observed)
        .filter(|w| w.office.is_none())
        .collect()
}

async fn workers(State(app): State<AppHandle>) -> Result<Json<OfficeReport>, StatusCode> {
    let lan = app.state::<Arc<Lan>>();
    if !lan.sharing() {
        return Err(StatusCode::FORBIDDEN);
    }
    Ok(Json(OfficeReport {
        protocol: PROTOCOL,
        name: lan.name.clone(),
        workers: local_workers(&app),
    }))
}

#[derive(Deserialize)]
struct PeekQuery {
    id: String,
    lines: Option<u32>,
}

async fn peek(
    State(app): State<AppHandle>,
    Query(query): Query<PeekQuery>,
) -> Result<String, (StatusCode, String)> {
    if !app.state::<Arc<Lan>>().sharing() {
        return Err((
            StatusCode::FORBIDDEN,
            "this office is not sharing".to_owned(),
        ));
    }
    // Only workers this office lists can be read: the id cannot name an arbitrary pane.
    if !local_workers(&app).iter().any(|w| w.id == query.id) {
        return Err((StatusCode::NOT_FOUND, "no such worker".to_owned()));
    }
    let lines = query.lines.unwrap_or(40).clamp(1, MAX_PEEK_LINES);
    crate::commands::read_local(&query.id, lines)
        .await
        .map_err(|err| (StatusCode::BAD_GATEWAY, err))
}

/// The network status for the UI.
#[tauri::command]
pub fn lan_status(lan: tauri::State<'_, Arc<Lan>>) -> LanStatus {
    lan.status()
}

/// Turns sharing this office's workers on the network on or off.
#[tauri::command]
pub fn set_lan_sharing(app: AppHandle, lan: tauri::State<'_, Arc<Lan>>, on: bool) {
    lan.set_sharing(on);
    crate::tray::show_sharing(&app, on);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::{AgentKind, SourceKind, WorkerStatus};

    fn obs(id: &str, office: Option<&str>) -> Observation {
        Observation {
            id: id.to_owned(),
            host: "windows".to_owned(),
            kind: AgentKind::Claude,
            source: SourceKind::Herdr,
            cwd: Some("C:/repo".to_owned()),
            repo: None,
            title: None,
            status: WorkerStatus::Working,
            completions: 0,
            focused: true,
            pid: Some(7),
            office: office.map(str::to_owned),
        }
    }

    #[test]
    fn lan_addresses_come_first_and_link_local_is_skipped() {
        let ips: Vec<IpAddr> = [
            "127.0.0.1",
            "fe80::1",
            "192.168.1.22",
            "2001:db8::5",
            "169.254.3.4",
            "::1",
        ]
        .iter()
        .map(|s| s.parse().unwrap())
        .collect();
        let addrs: Vec<String> = usable_addrs(ips, 17623)
            .iter()
            .map(ToString::to_string)
            .collect();
        assert_eq!(
            addrs,
            [
                "192.168.1.22:17623",
                "[2001:db8::5]:17623",
                "127.0.0.1:17623"
            ]
        );
    }

    #[test]
    fn office_names_are_short_and_safe() {
        assert_eq!(office_name("DESKTOP-AB12.local"), "desktop-ab12");
        assert_eq!(office_name("joe's mac"), "joe-s-mac");
        assert_eq!(office_name("..."), "office");
    }

    #[test]
    fn adopted_workers_are_prefixed_and_unfocused() {
        let w = adopt("studio", obs("herdr:windows:w1:p1", None)).unwrap();
        assert_eq!(w.id, "lan:studio:herdr:windows:w1:p1");
        assert_eq!(w.office.as_deref(), Some("studio"));
        assert!(!w.focused);
        assert_eq!(parse_remote(&w.id), Some(("studio", "herdr:windows:w1:p1")));
    }

    #[test]
    fn relayed_workers_are_dropped() {
        assert!(adopt("studio", obs("lan:attic:x", Some("attic"))).is_none());
    }

    #[test]
    fn remote_ids_must_name_an_office_and_a_worker() {
        assert_eq!(parse_remote("herdr:windows:w1:p1"), None);
        assert_eq!(parse_remote("lan::x"), None);
        assert_eq!(parse_remote("lan:studio:"), None);
    }

    #[test]
    fn local_and_remote_twins_are_both_kept() {
        let local = obs("herdr:windows:w1:p1", None);
        let remote = adopt("studio", obs("herdr:windows:w1:p1", None)).unwrap();
        let mut claude = obs("claude:windows:s1", None);
        claude.source = SourceKind::ClaudeTranscript;
        let kept = crate::merger::dedupe(vec![local, remote, claude]);
        // The local Claude transcript folds into the local pane; the remote pane stays.
        assert_eq!(kept.len(), 2);
        assert!(kept.iter().any(|w| w.office.as_deref() == Some("studio")));
    }
}
