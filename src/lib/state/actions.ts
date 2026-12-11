import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Worker } from './types';

/** Whether the office can act on this worker (only herdr panes can be read, focused or prompted). */
/** Prompting and focusing: only this machine's own herdr panes. */
export const canControl = (worker: Worker): boolean =>
  !worker.office && (worker.source === 'herdr' || (!isTauri() && worker.source === 'fake'));

/** Reading the screen also works for herdr panes in other offices on the network. */
export const canPeek = (worker: Worker): boolean => worker.source === 'herdr' || (!isTauri() && worker.source === 'fake');

function demoScreen(worker: Worker): string {
  const t = new Date().toLocaleTimeString();
  return [
    `● ${worker.title ?? 'Working'}`,
    '',
    `  Read src/lib/office/Scene.svelte`,
    `  Edit src/lib/anim/machine.ts (+12 -3)`,
    `  Bash pnpm test`,
    `    ✓ 66 tests passed`,
    '',
    `  (demo screen at ${t}; run the desktop app for live terminals)`,
  ].join('\n');
}

export async function readWorker(worker: Worker, lines = 40): Promise<string> {
  if (!isTauri()) return demoScreen(worker);
  return invoke<string>('read_worker', { id: worker.id, lines });
}

export async function focusWorker(worker: Worker): Promise<void> {
  if (!isTauri()) return;
  await invoke('focus_worker', { id: worker.id });
}

export async function promptWorker(worker: Worker, text: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('prompt_worker', { id: worker.id, text });
}
