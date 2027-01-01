import type { UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import type { ChartAnchor } from '../types/drawing';
import { assistHarmonic, computeLegRatios, harmonicStillValid, matchPatterns, PATTERN_DEFINITIONS, projectDZone, type PatternDefinition } from './harmonics';

const point = (price: number): ChartAnchor => ({ time: 0 as UTCTimestamp, price });
const points = (prices: number[]): ChartAnchor[] => prices.map(point);

const definition = (name: string): PatternDefinition => {
  const found = PATTERN_DEFINITIONS.find((def) => def.name === name);
  if (found === undefined) throw new Error(`No pattern named ${name}`);
  return found;
};

const namesOf = (anchors: Parameters<typeof assistHarmonic>[0]): string[] =>
  assistHarmonic(anchors).candidates.map((candidate) => candidate.name);

describe('computeLegRatios', () => {
  it('expresses each leg as a retracement of the previous leg', () => {
    const [X, A, B, C, D] = points([100, 150, 125, 147.15, 105.7]);
    const ratios = computeLegRatios({ X, A, B, C, D });
    expect(ratios.ab).toBeCloseTo(0.5, 5);
    expect(ratios.bc).toBeCloseTo(0.886, 5);
    expect(ratios.cd).toBeCloseTo(1.87133, 4);
    expect(ratios.ad).toBeCloseTo(0.886, 5);
  });

  it('returns null for ratios it cannot compute, instead of dividing by zero', () => {
    const [X, A, B] = points([100, 100, 110]);
    expect(computeLegRatios({ X, A, B })).toEqual({ ab: null, bc: null, cd: null, ad: null });
    const [x2, a2] = points([100, 150]);
    expect(computeLegRatios({ X: x2, A: a2 })).toEqual({ ab: null, bc: null, cd: null, ad: null });
  });
});

describe('matchPatterns', () => {
  it('identifies a completed Bat and nothing else', () => {
    const [X, A, B, C, D] = points([100, 150, 125, 147.15, 105.7]);
    expect(matchPatterns({ X, A, B, C, D })).toEqual([{ name: 'Bat', complete: true }]);
  });

  it('identifies a completed Gartley and nothing else', () => {
    const [X, A, B, C, D] = points([100, 150, 119.1, 146.4774, 110.7]);
    expect(matchPatterns({ X, A, B, C, D })).toEqual([{ name: 'Gartley', complete: true }]);
  });

  it('narrows candidates each time a point is placed', () => {
    const [X, A, B, C] = points([100, 150, 125, 147.15]);
    expect(namesOf({ X, A, B })).toEqual(['Bat', 'Crab', 'Cypher', 'Shark']);
    expect(namesOf({ X, A, B, C })).toEqual(['Bat', 'Crab']);
  });

  it('returns nothing once AB rules every pattern out', () => {
    const [X, A, B] = points([100, 150, 140]);
    expect(matchPatterns({ X, A, B })).toEqual([]);
    expect(namesOf({ X, A, B })).toEqual([]);
  });
});

describe('harmonicStillValid', () => {
  it('is neutral (valid) before three points make any ratio computable', () => {
    const [X, A] = points([100, 150]);
    expect(harmonicStillValid({ X })).toBe(true);
    expect(harmonicStillValid({ X, A })).toBe(true);
  });

  it('stays true while at least one textbook pattern is still possible, false once none are', () => {
    // AB = 0.5 of XA: Bat/Crab/Cypher/Shark still open.
    const [x1, a1, b1] = points([100, 150, 125]);
    expect(harmonicStillValid({ X: x1, A: a1, B: b1 })).toBe(true);
    // AB = 0.8 of XA: no textbook band reaches it.
    const [x2, a2, b2] = points([100, 150, 140]);
    expect(harmonicStillValid({ X: x2, A: a2, B: b2 })).toBe(false);
    // A completed Bat.
    const [X, A, B, C, D] = points([100, 150, 125, 147.15, 105.7]);
    expect(harmonicStillValid({ X, A, B, C, D })).toBe(true);
  });
});

describe('projectDZone', () => {
  it('places the Butterfly zone beyond X for a bullish XA leg', () => {
    const [X, A] = points([100, 150]);
    const zone = projectDZone({ X, A }, definition('Butterfly'));
    expect(zone?.min).toBeCloseTo(150 - 1.618 * 50, 6);
    expect(zone?.max).toBeCloseTo(150 - 1.27 * 50, 6);
  });

  it('mirrors the zone above A for a bearish XA leg', () => {
    const [X, A] = points([150, 100]);
    const zone = projectDZone({ X, A }, definition('Butterfly'));
    expect(zone?.min).toBeCloseTo(100 + 1.27 * 50, 6);
    expect(zone?.max).toBeCloseTo(100 + 1.618 * 50, 6);
  });

  it('is null when XA has no height', () => {
    const [X, A] = points([100, 100]);
    expect(projectDZone({ X, A }, definition('Gartley'))).toBeNull();
  });
});

describe('assistHarmonic', () => {
  it('offers every pattern zone before B is placed, none of them complete', () => {
    const [X, A] = points([100, 150]);
    const { candidates } = assistHarmonic({ X, A });
    expect(candidates.map((candidate) => candidate.name)).toEqual(PATTERN_DEFINITIONS.map((def) => def.name));
    expect(candidates.every((candidate) => candidate.prz !== null && candidate.complete === false)).toBe(true);
  });

  it('reports the live ratios alongside the candidates', () => {
    const [X, A, B] = points([100, 150, 119.1]);
    expect(assistHarmonic({ X, A, B }).ratios.ab).toBeCloseTo(0.618, 5);
  });
});
