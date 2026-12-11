/** The agent kinds that have their own chibi cast; everything else shares "other". */
export type KindClass = 'claude' | 'kiro' | 'opencode' | 'other';

/** Collapse a free-form agent kind into the casts we draw. */
export function kindClass(kind: string): KindClass {
  const k = kind.trim().toLowerCase();
  return k === 'claude' || k === 'kiro' || k === 'opencode' ? k : 'other';
}
