export const MOUTH_SHAPES = ['smile', 'open', 'flat', 'frown', 'cat'] as const;
export type MouthShape = (typeof MOUTH_SHAPES)[number];

export type Expression = {
  /** Upper eyelid closure: 0 open, 1 shut. */
  lid: number;
  /** Brow rotation in radians; positive raises the inner ends (worry). */
  browTilt: number;
  /** Brow height offset. */
  browLift: number;
  mouth: MouthShape;
  /** Blush strength, 0 to 1. */
  blush: number;
  /** Pupil scale; below 1 reads as startled. */
  pupil: number;
};

export const EXPRESSIONS = {
  focused: { lid: 0.22, browTilt: -0.28, browLift: -0.008, mouth: 'flat', blush: 0.25, pupil: 1 },
  content: { lid: 0.08, browTilt: 0.05, browLift: 0, mouth: 'smile', blush: 0.5, pupil: 1 },
  proud: { lid: 0.42, browTilt: -0.08, browLift: 0.012, mouth: 'cat', blush: 0.85, pupil: 1 },
  sleepy: { lid: 0.62, browTilt: 0.18, browLift: -0.006, mouth: 'flat', blush: 0.3, pupil: 1 },
  worried: { lid: 0.1, browTilt: 0.45, browLift: 0.01, mouth: 'frown', blush: 0.2, pupil: 0.9 },
  startled: { lid: 0, browTilt: 0.22, browLift: 0.028, mouth: 'open', blush: 0.15, pupil: 0.65 },
} as const satisfies Record<string, Expression>;

export type ExpressionName = keyof typeof EXPRESSIONS;
export const EXPRESSION_NAMES = Object.keys(EXPRESSIONS) as ExpressionName[];
