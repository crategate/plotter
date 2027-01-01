import type { ChartAnchor, HarmonicPoint } from '../types/drawing';

/**
 * Pure harmonic pattern math. No DOM, canvas, or chart-library imports so it
 * stays fast to unit test and can run anywhere (browser, Node, future backend).
 */

export interface RatioRange {
  min: number;
  max: number;
}

/**
 * Retracement definitions. Each ratio is the named leg divided by the previous
 * leg (AB/XA, BC/AB, CD/BC), except AD which is retracement of XA.
 */
export interface PatternDefinition {
  name: string;
  ab: RatioRange;
  bc: RatioRange;
  cd: RatioRange;
  ad: RatioRange;
}

const range = (min: number, max: number): RatioRange => ({ min, max });

export const PATTERN_DEFINITIONS: readonly PatternDefinition[] = [
  { name: 'Gartley', ab: range(0.618, 0.618), bc: range(0.382, 0.886), cd: range(1.13, 1.618), ad: range(0.786, 0.786) },
  { name: 'Bat', ab: range(0.382, 0.5), bc: range(0.382, 0.886), cd: range(1.618, 2.618), ad: range(0.886, 0.886) },
  { name: 'Butterfly', ab: range(0.786, 0.786), bc: range(0.382, 0.886), cd: range(1.618, 2.618), ad: range(1.27, 1.618) },
  { name: 'Crab', ab: range(0.382, 0.618), bc: range(0.382, 0.886), cd: range(2.618, 3.618), ad: range(1.618, 1.618) },
  { name: 'Deep Crab', ab: range(0.886, 0.886), bc: range(0.382, 0.886), cd: range(2.618, 3.618), ad: range(1.618, 1.618) },
  { name: 'Cypher', ab: range(0.382, 0.618), bc: range(1.13, 1.414), cd: range(1.618, 2.618), ad: range(0.786, 0.786) },
  { name: 'Shark', ab: range(0.382, 0.618), bc: range(1.13, 1.618), cd: range(1.618, 2.618), ad: range(0.886, 1.13) },
];

export type PartialAnchors = Partial<Record<HarmonicPoint, ChartAnchor>>;

function countPlaced(anchors: PartialAnchors): number {
  return Object.values(anchors).filter((point): point is ChartAnchor => point !== undefined).length;
}

export interface LegRatios {
  ab: number | null;
  bc: number | null;
  cd: number | null;
  ad: number | null;
}

export interface PriceZone {
  min: number;
  max: number;
}

/** Absolute price length of a leg, or null when either point is missing or the leg has no height (avoids division by zero). */
function legLength(from?: ChartAnchor, to?: ChartAnchor): number | null {
  if (from === undefined || to === undefined) return null;
  const length = Math.abs(to.price - from.price);
  return length === 0 ? null : length;
}

const ratio = (numerator: number | null, denominator: number | null): number | null =>
  numerator === null || denominator === null ? null : numerator / denominator;

export function computeLegRatios(anchors: PartialAnchors): LegRatios {
  const xa = legLength(anchors.X, anchors.A);
  const ab = legLength(anchors.A, anchors.B);
  const bc = legLength(anchors.B, anchors.C);
  return {
    ab: ratio(ab, xa),
    bc: ratio(bc, ab),
    cd: ratio(legLength(anchors.C, anchors.D), bc),
    ad: ratio(legLength(anchors.A, anchors.D), xa),
  };
}

export interface PatternMatch {
  name: string;
  /** True once D is placed, meaning every ratio of the pattern can be checked. */
  complete: boolean;
}

export interface MatchOptions {
  definitions?: readonly PatternDefinition[];
  /** Widens every ratio range by this amount. 0.05 means a ratio may sit 5 points outside the textbook band. */
  tolerance?: number;
}

/** A pattern matches when every ratio that can be computed so far falls inside its (widened) range. */
export function matchPatterns(anchors: PartialAnchors, options: MatchOptions = {}): PatternMatch[] {
  const definitions = options.definitions ?? PATTERN_DEFINITIONS;
  const tolerance = options.tolerance ?? 0.05;
  // Nothing can be validated before X, A and B are placed.
  if (countPlaced(anchors) < 3) return [];

  const ratios = computeLegRatios(anchors);
  const within = (value: number | null, band: RatioRange): boolean =>
    value === null || (value >= band.min - tolerance && value <= band.max + tolerance);

  return definitions
    .filter((def) => within(ratios.ab, def.ab) && within(ratios.bc, def.bc) && within(ratios.cd, def.cd) && within(ratios.ad, def.ad))
    .map((def) => ({ name: def.name, complete: anchors.D !== undefined }));
}

/**
 * Price zone in which D would complete `pattern`, derived from XA and the
 * pattern's AD retracement range. Depends only on X and A, so it is available
 * as soon as those two points exist.
 */
export function projectDZone(anchors: PartialAnchors, pattern: PatternDefinition): PriceZone | null {
  const xa = legLength(anchors.X, anchors.A);
  if (anchors.X === undefined || anchors.A === undefined || xa === null) return null;
  // D retraces XA back toward X.
  const direction = anchors.A.price > anchors.X.price ? -1 : 1;
  const far = anchors.A.price + direction * pattern.ad.max * xa;
  const near = anchors.A.price + direction * pattern.ad.min * xa;
  return { min: Math.min(far, near), max: Math.max(far, near) };
}

export interface HarmonicAssist {
  ratios: LegRatios;
  candidates: { name: string; prz: PriceZone | null; complete: boolean }[];
}

/**
 * True while the partial shape cannot be judged yet (fewer than three points,
 * so no ratio is computable) or still matches at least one textbook pattern.
 * False once the placed points have ruled every pattern out — the placement
 * preview tints toward the palette's `invalid` color while this is false.
 */
export function harmonicStillValid(anchors: PartialAnchors, options: MatchOptions = {}): boolean {
  if (countPlaced(anchors) < 3) return true;
  return matchPatterns(anchors, options).length > 0;
}

/**
 * Live range assist for the plotter. Call it on every pointer move with the
 * anchors placed so far. Before B exists every pattern is still possible, so
 * all potential reversal zones (PRZs) are returned. Each new point narrows the list.
 */
export function assistHarmonic(anchors: PartialAnchors, options: MatchOptions = {}): HarmonicAssist {
  const definitions = options.definitions ?? PATTERN_DEFINITIONS;
  const matches = matchPatterns(anchors, options);
  const names = new Set(matches.map((match) => match.name));
  // With fewer than three points nothing has been ruled out yet, so every zone is still possible.
  const candidates = countPlaced(anchors) < 3 ? definitions : definitions.filter((def) => names.has(def.name));
  return {
    ratios: computeLegRatios(anchors),
    candidates: candidates.map((def) => ({
      name: def.name,
      prz: projectDZone(anchors, def),
      complete: matches.find((match) => match.name === def.name)?.complete ?? false,
    })),
  };
}
