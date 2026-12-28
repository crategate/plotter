import type { AssetClass } from './market';

export type IndicatorPlacement = 'overlay' | 'pane';

interface IndicatorBase {
  id: string;
  enabled: boolean;
}

export interface MovingAverageIndicator extends IndicatorBase {
  kind: 'sma' | 'ema';
  period: number;
  color: string;
}

export interface BollingerIndicator extends IndicatorBase {
  kind: 'bollinger';
  period: number;
  deviations: number;
  color: string;
}

export interface RsiIndicator extends IndicatorBase {
  kind: 'rsi';
  period: number;
  color: string;
}

export interface MacdIndicator extends IndicatorBase {
  kind: 'macd';
  fastPeriod: number;
  slowPeriod: number;
  signalPeriod: number;
}

export interface DmiIndicator extends IndicatorBase {
  kind: 'dmi';
  period: number;
}

export interface RelativeStrengthIndicator extends IndicatorBase {
  kind: 'relative_strength';
  benchmark: string;
  color: string;
}

export type IndicatorConfig =
  | MovingAverageIndicator
  | BollingerIndicator
  | RsiIndicator
  | MacdIndicator
  | DmiIndicator
  | RelativeStrengthIndicator;

export type IndicatorKind = IndicatorConfig['kind'];

export const INDICATOR_LABELS: Record<IndicatorKind, string> = {
  sma: 'SMA',
  ema: 'EMA',
  bollinger: 'Bollinger Bands',
  rsi: 'RSI',
  macd: 'MACD',
  dmi: 'DMI / ADX',
  relative_strength: 'Relative Strength',
};

/** Stable ids make persisted defaults upgradeable without duplicating instances. */
export const DEFAULT_INDICATORS: readonly IndicatorConfig[] = [
  { id: 'sma-20', kind: 'sma', period: 20, color: '#38bdf8', enabled: true },
  { id: 'sma-50', kind: 'sma', period: 50, color: '#f59e0b', enabled: true },
  { id: 'sma-200', kind: 'sma', period: 200, color: '#f472b6', enabled: true },
  { id: 'ema-21', kind: 'ema', period: 21, color: '#a78bfa', enabled: false },
  { id: 'bollinger-20-2', kind: 'bollinger', period: 20, deviations: 2, color: '#94a3b8', enabled: false },
  { id: 'rsi-14', kind: 'rsi', period: 14, color: '#c084fc', enabled: false },
  { id: 'macd-12-26-9', kind: 'macd', fastPeriod: 12, slowPeriod: 26, signalPeriod: 9, enabled: false },
  { id: 'dmi-14', kind: 'dmi', period: 14, enabled: false },
  { id: 'rs-spy', kind: 'relative_strength', benchmark: 'SPY', color: '#4ade80', enabled: false },
];

export type PaneIndicatorKind = 'rsi' | 'dmi' | 'macd';

/**
 * Fixed pane numbering. Pane 1 is always the candle pane (never toggled);
 * panes 2-4 host these indicators in this exact order, regardless of the
 * order indicators appear in the config list. Alt+<pane> toggles each.
 */
export const PANE_INDICATORS: readonly { pane: 2 | 3 | 4; kind: PaneIndicatorKind; id: string }[] = [
  { pane: 2, kind: 'rsi', id: 'rsi-14' },
  { pane: 3, kind: 'dmi', id: 'dmi-14' },
  { pane: 4, kind: 'macd', id: 'macd-12-26-9' },
];

export function defaultBenchmarkFor(assetClass: AssetClass): string {
  return assetClass === 'crypto' ? 'BTCUSD' : 'SPY';
}
