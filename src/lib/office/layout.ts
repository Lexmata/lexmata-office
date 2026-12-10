import type { Worker } from '../state/types';

export type Vec3 = [number, number, number];

/** The four desks of a pod: two facing two, as in M1's scene. */
export const DESKS: readonly { position: Vec3; rotation: number }[] = [
  { position: [-0.85, 0, -0.55], rotation: Math.PI },
  { position: [0.85, 0, -0.55], rotation: Math.PI },
  { position: [-0.85, 0, 0.55], rotation: 0 },
  { position: [0.85, 0, 0.55], rotation: 0 },
];

export const POD_SIZE = DESKS.length;
/** Distance between pod centres. */
export const POD_SPACING: readonly [number, number] = [4.2, 4.0];
/** The smallest room, which fits one pod with space to walk around. */
export const MIN_ROOM = 9;

export type Seat = {
  worker: Worker;
  /** Index into {@link DESKS}. */
  desk: number;
  /** Appearance seed: the repo, plus an ordinal when the repo has more than one of a kind. */
  seed: string;
};

export type Pod = {
  key: string;
  name: string;
  host: string;
  /** The office on the network the pod's workers are in; absent for this machine's own. */
  office?: string;
  position: Vec3;
  seats: Seat[];
};

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Where a worker belongs: its repo (all worktrees together), else its directory. */
function home(worker: Worker): { key: string; name: string; place: string } {
  // Workers in other offices get their own pods (and looks), even in the same repo.
  const at = worker.office ? `${worker.office}/${worker.host}` : worker.host;
  const prefix = worker.office ? `${worker.office}:` : '';
  if (worker.repo) {
    return { key: `${at}|${worker.repo.root}`, name: worker.repo.name, place: prefix + worker.repo.root };
  }
  if (worker.cwd) {
    return { key: `${at}|${worker.cwd}`, name: basename(worker.cwd), place: prefix + worker.cwd };
  }
  return { key: `${at}|?`, name: 'Elsewhere', place: `${prefix}${worker.host}:elsewhere` };
}

/**
 * Groups workers into pods of up to four desks, one or more per repo, and lays
 * the pods out on a centred grid. Pure, so the scene and tests share it.
 */
export function layoutPods(workers: Iterable<Worker>): Pod[] {
  const groups = new Map<string, { name: string; host: string; office?: string; place: string; workers: Worker[] }>();
  for (const worker of workers) {
    const { key, name, place } = home(worker);
    let group = groups.get(key);
    if (!group) {
      group = { name, host: worker.host, office: worker.office, place, workers: [] };
      groups.set(key, group);
    }
    group.workers.push(worker);
  }

  // This machine's pods first, then each other office's, by name.
  const ordered = [...groups.entries()].sort(
    ([ka, a], [kb, b]) =>
      (a.office ?? '').localeCompare(b.office ?? '') || a.name.localeCompare(b.name) || ka.localeCompare(kb),
  );

  const pods: Omit<Pod, 'position'>[] = [];
  for (const [key, group] of ordered) {
    const members = [...group.workers].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    const perKind = new Map<string, number>();
    const seats = members.map((worker, i) => {
      const n = perKind.get(worker.kind) ?? 0;
      perKind.set(worker.kind, n + 1);
      return { worker, desk: i % POD_SIZE, seed: n === 0 ? group.place : `${group.place}#${n}` };
    });
    for (let start = 0; start < seats.length; start += POD_SIZE) {
      const part = start / POD_SIZE;
      pods.push({
        key: part === 0 ? key : `${key}#${part}`,
        name: part === 0 ? group.name : `${group.name} (${part + 1})`,
        host: group.host,
        ...(group.office ? { office: group.office } : {}),
        seats: seats.slice(start, start + POD_SIZE),
      });
    }
  }

  const { cols, rows } = gridFor(pods.length);
  return pods.map((pod, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      ...pod,
      position: [(col - (cols - 1) / 2) * POD_SPACING[0], 0, (row - (rows - 1) / 2) * POD_SPACING[1]],
    };
  });
}

/** Columns and rows for `count` pods: as square as possible, wider than deep. */
export function gridFor(count: number): { cols: number; rows: number } {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  return { cols, rows: Math.max(1, Math.ceil(count / cols)) };
}

/** Room size that fits the pod grid with a margin. */
export function roomSizeFor(podCount: number): number {
  const { cols, rows } = gridFor(podCount);
  return Math.max(MIN_ROOM, cols * POD_SPACING[0] + 2.5, rows * POD_SPACING[1] + 2.5);
}
