import type { UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { floorBarIndex, logicalOfTime, type SeriesMeta } from './projector';

const DAY = 86_400;

/** Daily bars across a weekend gap: Dec 21-24 (Mon-Thu), Dec 28-31 (Mon-Thu), 2026. */
const DAILY_TIMES = [21, 22, 23, 24, 28, 29, 30, 31].map((day) => (Date.UTC(2026, 11, day) / 1000));

const META: SeriesMeta = {
  barSeconds: DAY,
  firstTime: DAILY_TIMES[0] as UTCTimestamp,
  lastTime: DAILY_TIMES[DAILY_TIMES.length - 1] as UTCTimestamp,
  count: DAILY_TIMES.length,
  times: DAILY_TIMES,
};

describe('floorBarIndex', () => {
  it('finds the last bar at or before the given time', () => {
    expect(floorBarIndex(DAILY_TIMES, DAILY_TIMES[3])).toBe(3);
    // Mid-day Friday: still Friday's bar, never Saturday.
    expect(floorBarIndex(DAILY_TIMES, DAILY_TIMES[3] + 14 * 3600)).toBe(3);
  });

  it('pins an intraday anchor from another timeframe onto its day bar', () => {
    const fourHourAnchor = DAILY_TIMES[6] + 14 * 3600; // Dec 30 14:00, a 4h bar open
    expect(floorBarIndex(DAILY_TIMES, fourHourAnchor)).toBe(6);
  });

  it('is null outside the loaded range', () => {
    expect(floorBarIndex(DAILY_TIMES, DAILY_TIMES[0] - 1)).toBeNull();
    expect(floorBarIndex(DAILY_TIMES, DAILY_TIMES[DAILY_TIMES.length - 1] + 1)).toBeNull();
    expect(floorBarIndex([], 1)).toBeNull();
  });
});

describe('logicalOfTime', () => {
  it('returns the exact index for a bar on this timeframe', () => {
    expect(logicalOfTime(DAILY_TIMES[5] as UTCTimestamp, META)).toBe(5);
  });

  it('pins a coarser timeframe anchor to its floor bar instead of drifting across session gaps', () => {
    // A 4h anchor 14 hours into Dec 30 must land on Dec 30's bar (index 6).
    // Extrapolating linearly from the last bar would place it at ~6.58 —
    // one bar into the future — because of the weekend gap before Dec 30.
    const fourHourAnchor = (DAILY_TIMES[6] + 14 * 3600) as UTCTimestamp;
    expect(logicalOfTime(fourHourAnchor, META)).toBe(6);
  });

  it('extrapolates forward past the last bar by the bar interval', () => {
    const ahead = (Number(META.lastTime) + 3 * DAY) as UTCTimestamp;
    expect(logicalOfTime(ahead, META)).toBe(META.count - 1 + 3);
  });

  it('extrapolates backward before the first bar from the first bar', () => {
    const behind = (Number(META.firstTime) - 2 * DAY) as UTCTimestamp;
    expect(logicalOfTime(behind, META)).toBe(-2);
  });

  it('is null without usable metadata', () => {
    expect(logicalOfTime(1 as UTCTimestamp, { ...META, barSeconds: 0 })).toBeNull();
    expect(logicalOfTime(1 as UTCTimestamp, { ...META, firstTime: null })).toBeNull();
    expect(logicalOfTime(1 as UTCTimestamp, { ...META, lastTime: null })).toBeNull();
  });
});
