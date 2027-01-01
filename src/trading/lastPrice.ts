/**
 * Chart last-close cache — a module-level handoff so the trade menu can anchor
 * its limit-price dial without pushing per-frame prices through the store
 * (invariant 1: live market data never re-renders React).
 */

let lastClose: number | null = null;

export function setLastChartPrice(price: number): void {
  if (Number.isFinite(price) && price > 0) lastClose = price;
}

export function getLastChartPrice(): number | null {
  return lastClose;
}
