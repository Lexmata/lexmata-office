import { describe, expect, it } from 'vitest';
import { duration, hostLabel, whereLabel } from './format';

describe('duration', () => {
  it('formats elapsed times compactly', () => {
    expect(duration(1000)).toBe('just now');
    expect(duration(42_000)).toBe('42s');
    expect(duration(5 * 60_000)).toBe('5m');
    expect(duration(3 * 3_600_000)).toBe('3h');
    expect(duration(3 * 3_600_000 + 12 * 60_000)).toBe('3h 12m');
    expect(duration(52 * 3_600_000)).toBe('2d 4h');
    expect(duration(-5)).toBe('just now');
  });
});

describe('hostLabel', () => {
  it('names hosts for people', () => {
    expect(hostLabel('windows')).toBe('Windows');
    expect(hostLabel('wsl:Ubuntu')).toBe('Ubuntu (WSL)');
  });
});

describe('whereLabel', () => {
  it('names the office for remote workers', () => {
    expect(whereLabel({ host: 'wsl:Ubuntu' })).toBe('Ubuntu (WSL)');
    expect(whereLabel({ host: 'windows', office: 'studio' })).toBe('Windows on studio');
    expect(whereLabel({ host: 'local', office: 'studio' })).toBe('studio');
  });
});
