import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn() }));

const { canControl, canPeek } = await import('./actions');
import type { Worker } from './types';

const base: Worker = {
  id: 'herdr:windows:w1:p1',
  host: 'windows',
  kind: 'claude',
  source: 'herdr',
  cwd: null,
  repo: null,
  title: null,
  status: 'working',
  completions: 0,
  focused: false,
  sinceMs: 0,
};

describe('what the office can do with a worker', () => {
  it('drives and peeks at its own herdr panes', () => {
    expect(canControl(base)).toBe(true);
    expect(canPeek(base)).toBe(true);
  });

  it('only peeks at herdr panes in other offices', () => {
    const remote = { ...base, id: 'lan:studio:herdr:windows:w1:p1', office: 'studio' };
    expect(canControl(remote)).toBe(false);
    expect(canPeek(remote)).toBe(true);
  });

  it('only watches transcript-based workers', () => {
    const claude = { ...base, source: 'claudeTranscript' as const };
    expect(canControl(claude)).toBe(false);
    expect(canPeek(claude)).toBe(false);
  });
});
