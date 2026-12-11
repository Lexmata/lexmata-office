import { describe, expect, it } from 'vitest';
import { kindClass } from './kinds';

describe('kindClass', () => {
  it('keeps the kinds with their own cast and folds the rest into other', () => {
    expect(kindClass(' Claude ')).toBe('claude');
    expect(kindClass('KIRO')).toBe('kiro');
    expect(kindClass('OpenCode')).toBe('opencode');
    expect(kindClass('codex')).toBe('other');
  });
});
