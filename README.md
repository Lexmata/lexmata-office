# Lexmata Office

A cosy little office on your desktop where the AI coding agents running on
your machine show up as anime chibis. Each agent gets a desk in its
repository's pod, and you can see at a glance who is working, who is idle and
who is waiting on you.

## Features

- **Finds your agents automatically.** It reads [Claude Code](https://claude.com/claude-code)
  sessions, [Kiro](https://kiro.dev) CLI sessions and anything running under
  herdr (including opencode), on Windows and in
  every WSL distro.
- **One chibi per agent.** 18 hand-picked characters across Claude, Kiro,
  opencode and other agents, evenly split between boys and girls. You can swap
  any worker's character from its panel.
- **Desks by repository.** Agents working in the same git repo share a pod;
  they walk, sit, type and react as their status changes.
- **Know when you're needed.** A chime and a desktop notification when an
  agent starts waiting on you, plus a hover tooltip and a detail panel that
  peeks at the agent's terminal.
- **Talk back.** Focus an agent's pane or send it a prompt from the panel
  (herdr workers).
- **Mini mode.** A small always-on-top window showing only the busy pods.
- **Offices on your network.** Other copies of Lexmata Office on the LAN are
  found over mDNS. Their agents appear in labelled pods you can watch and
  peek at (read-only). Turn sharing off from the tray menu.
- **Day and night.** The office follows your local clock, with a whiteboard
  tally of today's finished work.

## Install

Download the installer for your platform from the
[latest release](https://github.com/Lexmata/lexmata-office/releases/latest):

| Platform | Files |
| --- | --- |
| Windows x64 | `.msi` or `-setup.exe` |
| Windows ARM64 | `-setup.exe` |
| macOS (Apple silicon or Intel) | `.dmg` |
| Linux x64 / ARM64 | `.deb`, `.rpm` or `.AppImage` |

The builds are not code-signed yet, so Windows SmartScreen and macOS
Gatekeeper will warn on first launch. On macOS, right-click the app and choose
**Open**, or run `xattr -cr "/Applications/Lexmata Office.app"`.

When Windows Firewall asks, allow **Private** networks so offices on your LAN
can find each other.

## Development

You need [Node.js](https://nodejs.org) (LTS), [pnpm](https://pnpm.io),
[Rust](https://rustup.rs) and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.
The sprite images are stored with [Git LFS](https://git-lfs.com), so install it
before cloning (or run `git lfs pull` afterwards).

```sh
pnpm install
pnpm tauri dev      # run the app
pnpm tauri build    # build installers into target/release/bundle
```

Checks:

```sh
pnpm check          # svelte-check
pnpm test           # vitest
cd src-tauri && cargo test && cargo clippy
```

`pnpm dev` alone serves the UI in a browser with demo workers.

### Environment variables

| Variable | Effect |
| --- | --- |
| `OFFICE_FAKE=1` | Show made-up workers cycling through every status instead of real agents. |
| `OFFICE_NAME` | The name this office announces on the network (default: hostname). |
| `OFFICE_DEBUG=1` | Log the raw addresses peers resolve to over mDNS. |
| `CLAUDE_CONFIG_DIR` | An extra Claude Code profile directory to read on the local machine. |

### Sprites

The chibis were generated as sprite sheets with Nano Banana and cut into
frames by `scripts/sprites/build.mjs`, using the cast in
`scripts/sprites/cast.json`:

```sh
node scripts/sprites/build.mjs <sheet-dir>
```

It writes `src/lib/sprites/cast/<id>/<frame>.webp` and `manifest.json`.

## Stack

[Tauri 2](https://v2.tauri.app) (Rust) with [Svelte 5](https://svelte.dev),
[Threlte](https://threlte.xyz) and [three.js](https://threejs.org).

## License

[MIT](LICENSE)
