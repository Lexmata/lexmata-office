# Lexmata Office: implementation plan

Spec: `docs/superpowers/specs/2026-12-09-lexmata-office-design.md`. Target: native Windows build (WebView2, GPU), developed in the Windows checkout. It reads agents on Windows and in WSL.

Every milestone is a `feature/*` branch off `develop`, merged by squash PR. Each task ends with `pnpm check`, `pnpm test`, and `cargo clippy` / `cargo nextest run` in `src-tauri` (with `CARGO_TARGET_DIR` pointed at the main checkout's shared `target/`).

## M1: Scaffold (`feature/office-design`)

1. Write the root `package.json` (pnpm), `vite.config.ts`, `tsconfig.json` and `svelte.config.js`, with Svelte 5 in SPA mode (plain Vite, no SvelteKit). Dependencies are the latest versions confirmed with `pnpm view`: `svelte`, `@sveltejs/vite-plugin-svelte`, `vite`, `typescript`, `svelte-check`, `vitest`, `three`, `@types/three`, `@threlte/core`, `@threlte/extras`, `@tauri-apps/api`, `@tauri-apps/cli`.
2. Write `src-tauri/` with `Cargo.toml` (`tauri` 2.13, `tauri-build` 2.8, `serde`, `serde_json`), `build.rs`, `tauri.conf.json`, `capabilities/default.json`, and `src/main.rs` + `src/lib.rs` exposing a `ping` command.
3. Generate icons with `pnpm tauri icon` from a placeholder 1024px PNG.
4. Office scene v0: `App.svelte` > `<Canvas>` > `Scene.svelte`, with an orthographic isometric camera (`OrbitControls` limited to pan, zoom and a small rotate range), a floor, two walls, a window, ambient and directional light with soft shadows, and a shared toon gradient texture (`lib/office/toon.ts`).
5. `Desk.svelte`: a rounded desk, monitor, keyboard, chair and mug, using toon materials.
6. Verify: `pnpm tauri dev` opens the window (first in WSLg, then natively on Windows), and `pnpm check` and `pnpm test` pass. On Windows, set `bundle.targets` to include `msi`/`nsis`.
7. Remove the old placeholder Cargo binary (root `Cargo.toml` / `src/main.rs`), which the main checkout has as untracked files.

## M2: Characters (`feature/characters`)

1. `lib/character/dna.ts`: a seeded PRNG (`mulberry32` over an FNV-1a hash), the `CharacterDna` type, `dnaFor(seed, kind)`, and the curated palettes. Vitest tests for determinism and value ranges.
2. `lib/character/rig.ts`: types for joint names and rest poses. `Rig.svelte` builds the nested group hierarchy and exposes joint refs.
3. Body meshes: torso (lathe), limbs (capsules) and mitten hands with thumb, plus outfit layers (shirt, outer layer, trousers or skirt, shoes).
4. `Face.svelte`: eyes (sclera, iris, pupil, highlights, eyelids), brows, a mouth shape set and blush. `expressions.ts` holds the presets.
5. `Hair.svelte`: seven styles. `Accessories.svelte`: glasses, headphones, beanie, cat-ear hood, bandana and earring. Kind signature: an orange or purple outer layer, and a ghost keychain for Kiro.
6. An inverted-hull outline helper.
7. A `#/gallery` route that renders 12 seeds in a grid with a re-roll button.

## M3: Herdr live data (`feature/herdr-source`)

1. `sources/mod.rs`: the `Source` trait, plus the `Worker`, `WorkerStatus` and `AgentKind` types (serde, camelCase).
2. `sources/host.rs`: enumerate hosts (Windows plus `wsl.exe -l -q` distros) and run a command on a given host. `sources/herdr.rs`: run `herdr api snapshot` on each host and parse it. Map `agent_status` to `WorkerStatus`. Find the repo root and branch via `git -C <cwd>`. Fixture tests use a captured snapshot.
3. `merger.rs`: dedupe, 1.5s hysteresis and the delta computation, with unit tests.
4. A Tokio poll loop that emits `office://delta`. The `snapshot` command returns the current list.
5. `lib/state/workers.svelte.ts`: a runes store fed by `snapshot` plus deltas. Pod layout groups workers by repo.
6. Each worker renders at a desk with DNA seeded from the repo path and kind.
7. A dev `FakeSource` (enabled by the `OFFICE_FAKE=1` env var) that cycles through statuses.

## M4: Animation (`feature/animation`)

1. `anim/poses.ts`: target rotations for seated, typing, leaning back, standing, hand raised and head down.
2. `anim/machine.ts`: a per-worker state machine with transition queues, timers and expression selection, with Vitest tests.
3. Procedural layers: breathing, blinking, noise, two-bone IK for the hands on the keyboard, and squash and stretch.
4. `SpringBone`: damped springs for the ponytail, strings, lanyard and keychain.
5. Head look-at (cursor, neighbour, monitor).
6. Navigation grid and walk cycle: door to desk, desk to water cooler.
7. Effects: monitor glow, code particles, steam, confetti, the "!" bubble and the rain cloud.

## M5: Interaction (`feature/interaction`)

1. Raycast hover gives a tooltip. A click opens the side panel.
2. Commands `read_worker`, `focus_worker` and `prompt_worker` (calling the herdr CLI), plus the panel UI.
3. `tauri-plugin-notification` alerts when a worker enters NeedsInput, with a chime.
4. A tray icon with a NeedsInput badge count and a menu.

## M6: More sources (`feature/kiro-claude-sources`)

1. `KiroSource`: session leases, the index and history mtimes, with fixture tests.
2. `ClaudeSource`: a process scan plus the newest transcript JSONL across profile directories, with fixture tests.
3. Merger dedupe across sources (cwd + PID, herdr wins).

## M7: Polish (`feature/polish`)

1. Mini mode: a frameless, transparent, always-on-top second window.
2. Day/night lighting from the local clock.
3. Whiteboard completion count, the outbox tray and trophies.
4. A customiser panel, plus `dna_store.rs` persistence in the app data dir.
