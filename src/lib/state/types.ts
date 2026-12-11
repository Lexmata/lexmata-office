/** Mirrors the Rust `sources::Worker` and `merger` types (serde camelCase). */

export type WorkerStatus = 'working' | 'idle' | 'done' | 'needsInput' | 'error' | 'gone';

export type RepoInfo = {
  /** Main checkout root, shared by all of the repo's worktrees. */
  root: string;
  name: string;
  branch: string | null;
  worktree: string | null;
};

export type Worker = {
  id: string;
  /** `windows`, `local` or `wsl:<distro>`. */
  host: string;
  /** `claude`, `kiro` or any other agent name. */
  kind: string;
  source: 'herdr' | 'kiro' | 'claudeTranscript' | 'fake';
  cwd: string | null;
  repo: RepoInfo | null;
  title: string | null;
  status: WorkerStatus;
  completions: number;
  focused: boolean;
  /** The agent's process id on its host; absent when unknown (always for herdr). */
  pid?: number;
  /** The office on the local network this worker is in; absent for this machine's own. */
  office?: string;
  /** Unix ms when `status` last changed. */
  sinceMs: number;
};

export type Delta = {
  seq: number;
  added: Worker[];
  updated: Worker[];
  removed: string[];
};

export type Snapshot = {
  seq: number;
  workers: Worker[];
};
