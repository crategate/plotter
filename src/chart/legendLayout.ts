/**
 * Pure math for left-edge indicator labels ("west labels"):
 * picking the value where the line meets the visible left edge and spreading
 * labels so they sit on/near their line without overlapping badges. Node-tested.
 */

export const LEGEND_BADGE_HEIGHT = 18;
export const LEGEND_BADGE_GAP = 21;

/**
 * Value of a series at the first visible bar index where it is non-null
 * (walks forward across warm-up nulls, falls back to last non-null).
 */
export function pickEdgeValue(values: readonly (number | null)[], leftIndex: number): number | null {
  const start = Math.min(values.length, Math.max(0, Math.floor(leftIndex)));
  for (let i = start; i < values.length; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  for (let i = start - 1; i >= 0; i--) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

export interface LabelLayoutItem {
  id: string;
  y: number;
}

/**
 * Orders labels by desired center Y and nudges overlapping ones apart so
 * centers are >= `gap` apart, keeping the group inside [minCenter, maxCenter]
 * and as close to the original line positions as possible.
 */
export function spreadLabels(
  items: readonly LabelLayoutItem[],
  gap: number = LEGEND_BADGE_GAP,
  minCenter = 0,
  maxCenter = Number.POSITIVE_INFINITY,
): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const n = sorted.length;
  if (n === 0) return new Map();
  if (maxCenter < minCenter) maxCenter = minCenter;
  const ys = sorted.map((item) => item.y);

  for (let i = 1; i < n; i++) {
    if (ys[i] < ys[i - 1] + gap) ys[i] = ys[i - 1] + gap;
  }
  if (ys[n - 1] > maxCenter) {
    const shift = ys[n - 1] - maxCenter;
    for (let i = 0; i < n; i++) ys[i] -= shift;
  }
  if (ys[0] < minCenter) {
    ys[0] = minCenter;
    for (let i = 1; i < n; i++) {
      if (ys[i] < ys[i - 1] + gap) ys[i] = ys[i - 1] + gap;
    }
  }
  return new Map(sorted.map((item, i) => [item.id, ys[i]]));
}

/** Readable text color (#111 or #fff) for a colored badge background (like the right price axis). */
export function badgeTextColor(backgroundHex: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(backgroundHex.trim());
  if (m === null) return '#ffffff';
  const lin = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * lin(parseInt(m[1], 16)) + 0.7152 * lin(parseInt(m[2], 16)) + 0.0722 * lin(parseInt(m[3], 16));
  return lum > 0.36 ? '#111318' : '#ffffff';
}
