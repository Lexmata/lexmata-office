# Lexmata Office: design

A Tauri desktop app that shows the AI agents running on this machine (herdr panes, Kiro sessions, standalone Claude sessions) as chibi office workers in a small isometric 3D office.

## Decisions

- **Shell:** Tauri 2 (the Rust backend reads the data sources; the webview renders the office).
- **Frontend:** Svelte 5 + Threlte (`@threlte/core`, `@threlte/extras`) on Three.js, built with Vite and managed with pnpm.
- **Characters:** procedural chibi workers, more detailed than primitive blobs (see "Characters"). No external character assets in v1.
- **Primary data source:** herdr. Kiro and standalone Claude are added behind the same `Source` trait.
- **Platform:** a native Windows build, for GPU-accelerated WebView2 rendering. The agents mostly run inside WSL (Ubuntu), so every source has to reach agents both on Windows and in WSL (see "Reaching WSL").

Versions are confirmed with `pnpm view` / `cargo info` at scaffold time. As of this spec: `@threlte/core` 8.7, `@threlte/extras` 9.23, `three` 0.187, `svelte` 5.60, `@tauri-apps/cli` and `@tauri-apps/api` 2.13. The crates.io `tauri` crate's newest release is 3.0.0-alpha.6; we use the latest stable 2.x crate to match the 2.13 CLI and API.

## Data model

```rust
struct Worker {
    id: WorkerId,              // stable: source + pane/session id
    kind: AgentKind,           // Claude | Kiro | Other(String)
    source: SourceKind,        // Herdr | Kiro | ClaudeTranscript
    repo: Option<RepoInfo>,    // root path, name, branch, worktree flag
    title: Option<String>,     // herdr terminal_title_stripped / session summary
    status: WorkerStatus,      // Working | Idle | Done | NeedsInput | Error | Gone
    since: Instant,            // when status last changed
    completions: u64,          // herdr completion_seq, or counted from transcripts
    focused: bool,
}
```

### Sources

| Source | Read from | Notes |
|---|---|---|
| `HerdrSource` | `herdr api snapshot` (socket API when available) | Fields used: `agent`, `agent_status`, `cwd`, `workspace_id`, `pane_id`, `focused`, `terminal_title_stripped`, `state_change_seq`, `completion_seq`. Poll every 1s and diff on `state_change_seq`, or subscribe if the socket schema offers events. |
| `KiroSource` | `~/.kiro/session-leases`, `~/.kiro/session-index/*.jsonl`, `~/.kiro/sessions/cli/*.history` | A lease means the session is live; history mtime is the activity heartbeat. |
| `ClaudeSource` | Running `claude` processes plus transcript JSONL files under every Claude profile's `projects/` directory | The last transcript event gives the status: a tool call or assistant streaming means Working; a pending permission or question means NeedsInput. |

### Reaching WSL

Each source runs once per **host**: the Windows host, plus each WSL distro listed by `wsl.exe -l -q`.

- herdr: on Windows, run `herdr.exe api snapshot`. For WSL, run `wsl.exe -d <distro> -e herdr api snapshot` (one long-lived process per distro if the socket API supports streaming).
- Kiro and Claude files are read directly over `\\wsl.localhost\<distro>\home\<user>\...`. Processes inside WSL are listed with `wsl.exe -d <distro> -e ps`.
- Commands (`focus`, `read`, `prompt`) go to the herdr instance on the worker's host.
- The worker id includes the host, so identical cwds on different hosts never collide.

A `Merger` dedupes workers seen by more than one source (match on cwd + PID, herdr wins), then emits `office://delta` events (added / updated / removed) to the frontend. A small hysteresis (about 1.5s) stops status flicker from reaching the scene.

### Tauri commands

- `snapshot() -> Vec<Worker>`
- `focus_worker(id)` runs `herdr agent focus`
- `read_worker(id, lines)` runs `herdr agent read`
- `prompt_worker(id, text)` runs `herdr agent prompt`
- `get_dna(id)` / `set_dna(id, dna)` read and write persisted appearance

## The office

- Orthographic isometric camera with pan and zoom, plus a slow idle drift.
- One **pod** (a cluster of 2–4 desks with a hanging name sign) per repo. Pods are laid out on a grid and the floor grows as pods are added.
- Shared furniture: an entrance door, a water cooler, a coffee machine, a whiteboard (today's completion count), a trophy shelf, plants and windows.
- Day/night lighting follows the local clock.
- Toon shading (`MeshToonMaterial` with a 3–4 step gradient map), inverted-hull outlines and soft contact shadows. Pastel palette.

## Characters

### Proportions and rig

- About 2.5 heads tall. The head is roughly 40% of total height.
- A hierarchical rig of `Group`s: `root > hips > spine > chest > neck > head`, with `chest > shoulder.L/R > upperArm > forearm > hand` and `hips > thigh.L/R > shin > foot`.
- Body parts are rounded meshes (capsules, `RoundedBox`, lathe profiles for the torso) parented to the rig. Joints are hidden by overlapping geometry, so no skinning is needed in v1.
- Hands are mittens with a separate thumb, so they can hold a mug and press keys.

### Face

- Eyes: a white sclera, a coloured iris and a pupil, plus one or two specular highlight dots. Eyelid meshes scale to blink and squint.
- Eyebrows: small capsules whose rotation and offset express mood.
- Mouth: a set of swappable shapes (smile, open "o", flat, frown, cat-mouth `:3`).
- Blush decals, and optional freckles.
- Expression presets combine eyes, brows and mouth: `focused`, `content`, `proud`, `sleepy`, `worried`, `startled`.

### Appearance ("DNA")

A deterministic `CharacterDna` is seeded from a hash of the worker's repo path plus agent kind. The same repo always produces the same person, and any field can be overridden and persisted.

- Skin tone, chosen from a curated palette.
- Hair: a style (bob, spiky, bun, ponytail, curly cluster, buzz, long straight) and a colour.
- Eyes: shape (round, almond, sleepy) and iris colour.
- Outfit layers: a base shirt (tee or collared) and an outer layer (cardigan, hoodie, vest, none), plus trousers or a skirt and shoes.
- Accessories (0–2): glasses, headphones, beanie, cat-ear hoodie, bandana, an earring.
- Agent-kind signature: Claude workers wear a warm orange outer layer and Kiro workers a purple one with a small ghost keychain. Other kinds get a neutral colour and a coloured lanyard.
- A lanyard badge shows the repo name.

### Secondary motion

- Spring bones (a damped spring on the local rotation) for the ponytail and bun, hoodie strings, the lanyard and the keychain.
- Squash and stretch on sitting down, standing up and celebrating.
- Breathing: a slow scale on the chest.
- Head look-at: toward the cursor when hovered, toward neighbours occasionally, otherwise toward the monitor.
- Blinks at random intervals of 2–6 seconds.

### Animation

All animation is procedural: per-pose target rotations with a layer of noise, blended by a per-worker state machine. There are no animation clips in v1.

| Status | Pose and behaviour | Expression | Props and effects |
|---|---|---|---|
| Working | Seated and typing, with alternating hand IK toward keyboard targets. Occasionally leans in, sips coffee, or scratches their head. | focused | Monitor glow, code particles, coffee steam |
| Idle | Leans back in the chair, spins slowly, stretches arms, doodles, waters the plant | content / sleepy (after 10 min) | Desk lamp dims |
| Done | Stands, stretches, and a check bubble appears. After 30s, walks to the water cooler and back. | proud | Confetti puff; a paper lands in the outbox |
| NeedsInput | Raises a hand and waves it, looking toward the camera | startled / worried | A bobbing "!" bubble, a chime and an OS notification |
| Error | Head down on the desk | worried | A rain cloud overhead |
| Arrival / Gone | Walks in through the door to a free desk, or packs a briefcase, waves and walks out | content | |

Walking uses a simple navigation grid around desks. The walk cycle is a sine-driven leg and arm swing with a body bob.

## Interaction

- **Hover:** a tooltip with repo, branch, status and time in state.
- **Click:** a side panel with the worker's details and the last 40 lines from `read_worker`, shown as a "peek at their screen".
- **Double-click:** `focus_worker`.
- **"Tap on the shoulder"** in the panel sends `prompt_worker`. It is available for every worker, and is highlighted when the worker needs input.
- **Customise** in the panel edits the DNA, with a live preview.
- **Tray icon:** a badge shows how many workers need input. Its menu offers Show office and Mini mode.
- **Mini mode:** a frameless, transparent, always-on-top window that shows only the pods with active workers.

## Architecture

```
src-tauri/
  sources/{herdr,kiro,claude}.rs   Source trait impls
  merger.rs                        dedupe, hysteresis, deltas
  commands.rs                      Tauri commands
  dna_store.rs                     persisted appearance overrides
src/
  lib/office/      Scene, Camera, Pod, Desk, Furniture, Lighting
  lib/character/   Rig, Face, Hair, Outfit, Accessories, Dna, SpringBone
  lib/anim/        poses, state machine, IK helpers, walk/nav
  lib/state/       worker store fed by office://delta
  lib/ui/          tooltip, side panel, customiser
```

## Testing

- Rust: unit tests for each source's parser on captured fixtures (herdr snapshot JSON, Kiro index lines, Claude transcript lines), and merger tests for dedupe and hysteresis.
- Frontend: Vitest for the DNA generator (determinism), the state machine's transitions, and the delta store.
- A dev-only "fake source" that cycles workers through every status, used for visual checks.

## Milestones

1. Scaffold Tauri 2 + Svelte 5 + Threlte. Add an empty isometric room with lighting and toon materials.
2. Character v1: rig, face, DNA generator, outfits and hair. A gallery page renders 12 seeds.
3. `HerdrSource`, the merger and the delta store. Workers appear at desks with live status.
4. The animation state machine for all six statuses, plus spring bones and look-at.
5. Interaction: tooltip, side panel, focus, read, prompt, notifications and the tray.
6. `KiroSource` and `ClaudeSource`.
7. Mini mode, day/night, the whiteboard and trophies, and the customiser.

## Open questions

- Mini mode and tray in v1 or later? The milestones currently place them in 5 and 7.
