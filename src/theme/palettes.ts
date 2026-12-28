/**
 * Color themes, one entry per look. Derived from TradingView's default look plus
 * editor and web palettes (Gruvbox, Catppuccin, Tokyo Night, Solarized, ...).
 *
 * Pure data plus small helpers, so tests run in Node. The only DOM touch is
 * `applyThemeVars`, which takes its target element as a parameter.
 */

export interface ChartPalette {
  id: string;
  name: string;
  /** One line shown in the gallery: where the palette comes from. */
  note: string;
  kind: 'dark' | 'light';
  /** Page and chart background. */
  bg: string;
  /** Toolbars, panels, menus. */
  panel: string;
  panelHover: string;
  border: string;
  text: string;
  muted: string;
  /** Buttons, active tools, drawings. */
  accent: string;
  /** Secondary accent: harmonic patterns, extra emphasis. Falls back to `accent`. */
  accent2?: string;
  /** Warm amber/orange used for signal, ADX and the mid moving average. */
  warn?: string;
  /** Per-indicator color overrides; unset entries fall back to derived defaults. */
  indicators?: Partial<IndicatorColors>;
  /** Bullish / bearish. Candles, wicks, measure, watchlist changes. */
  up: string;
  down: string;
  /** Chart grid lines, deliberately quieter than `border`. */
  grid: string;
  crosshair: string;
  crosshairLabel: string;
  /** Price/time axis text and border. */
  axisText: string;
  axisBorder: string;
}

export const PALETTES: readonly ChartPalette[] = [
  {
    id: 'tv-dark',
    name: 'TradingView Dark',
    note: 'The TradingView default look',
    kind: 'dark',
    bg: '#131722',
    panel: '#1e222d',
    panelHover: '#2a2e39',
    border: '#2a2e39',
    text: '#d1d4dc',
    muted: '#787b86',
    accent: '#2962ff',
    accent2: '#a78bfa',
    up: '#26a69a',
    down: '#ef5350',
    grid: '#1c2331',
    crosshair: '#758696',
    crosshairLabel: '#363a45',
    axisText: '#b2b5be',
    axisBorder: '#2a2e39',
  },
  {
    id: 'tv-light',
    name: 'TradingView Light',
    note: 'The TradingView default, day mode',
    kind: 'light',
    bg: '#ffffff',
    panel: '#f0f3fa',
    panelHover: '#e0e3eb',
    border: '#e0e3eb',
    text: '#131722',
    muted: '#787b86',
    accent: '#2962ff',
    accent2: '#7c3aed',
    up: '#26a69a',
    down: '#ef5350',
    grid: '#eceff5',
    crosshair: '#9598a1',
    crosshairLabel: '#363a45',
    axisText: '#131722',
    axisBorder: '#d1d4dc',
  },
  {
    id: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    note: 'Retro-funk editor classic',
    kind: 'dark',
    bg: '#282828',
    panel: '#32302f',
    panelHover: '#3c3836',
    border: '#3c3836',
    text: '#ebdbb2',
    muted: '#a89984',
    accent: '#fe8019',
    accent2: '#d3869b',
    up: '#b8bb26',
    down: '#fb4934',
    grid: '#32302f',
    crosshair: '#928374',
    crosshairLabel: '#504945',
    axisText: '#d5c4a1',
    axisBorder: '#3c3836',
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    note: 'Pastel, easy on the eyes',
    kind: 'dark',
    bg: '#1e1e2e',
    panel: '#181825',
    panelHover: '#313244',
    border: '#313244',
    text: '#cdd6f4',
    muted: '#a6adc8',
    accent: '#89b4fa',
    accent2: '#cba6f7',
    up: '#a6e3a1',
    down: '#f38ba8',
    grid: '#2a2a3c',
    crosshair: '#9399b2',
    crosshairLabel: '#45475a',
    axisText: '#bac2de',
    axisBorder: '#313244',
  },
  {
    id: 'catppuccin-latte',
    name: 'Catppuccin Latte',
    note: 'The pastel set, day mode',
    kind: 'light',
    bg: '#eff1f5',
    panel: '#e6e9ef',
    panelHover: '#ccd0da',
    border: '#ccd0da',
    text: '#4c4f69',
    muted: '#7c7f93',
    accent: '#1e66f5',
    accent2: '#8839ef',
    up: '#40a02b',
    down: '#d20f39',
    grid: '#d9dce3',
    crosshair: '#9ca0b0',
    crosshairLabel: '#bcc0cc',
    axisText: '#4c4f69',
    axisBorder: '#ccd0da',
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    note: 'Deep blues from the Neovim theme',
    kind: 'dark',
    bg: '#1a1b26',
    panel: '#16161e',
    panelHover: '#292e42',
    border: '#292e42',
    text: '#a9b1d6',
    muted: '#565f89',
    accent: '#7aa2f7',
    accent2: '#bb9af7',
    up: '#9ece6a',
    down: '#f7768e',
    grid: '#1e202a',
    crosshair: '#565f89',
    crosshairLabel: '#343a55',
    axisText: '#a9b1d6',
    axisBorder: '#292e42',
  },
  {
    id: 'dracula',
    name: 'Dracula',
    note: 'High-contrast purple classic',
    kind: 'dark',
    bg: '#282a36',
    panel: '#21222c',
    panelHover: '#343746',
    border: '#44475a',
    text: '#f8f8f2',
    muted: '#6272a4',
    accent: '#bd93f9',
    accent2: '#ffb86c',
    up: '#50fa7b',
    down: '#ff5555',
    grid: '#303341',
    crosshair: '#6272a4',
    crosshairLabel: '#44475a',
    axisText: '#bfbfbf',
    axisBorder: '#44475a',
  },
  {
    id: 'nord',
    name: 'Nord',
    note: 'Cool arctic blues',
    kind: 'dark',
    bg: '#2e3440',
    panel: '#3b4252',
    panelHover: '#434c5e',
    border: '#434c5e',
    text: '#d8dee9',
    muted: '#7b88a1',
    accent: '#88c0d0',
    accent2: '#b48ead',
    up: '#a3be8c',
    down: '#bf616a',
    grid: '#333b4a',
    crosshair: '#616e81',
    crosshairLabel: '#434c5e',
    axisText: '#d8dee9',
    axisBorder: '#434c5e',
  },
  {
    id: 'rose-pine',
    name: 'Rosé Pine',
    note: 'Muted all-day dark',
    kind: 'dark',
    bg: '#191724',
    panel: '#1f1d2e',
    panelHover: '#26233a',
    border: '#26233a',
    text: '#e0def4',
    muted: '#908caa',
    accent: '#c4a7e7',
    accent2: '#f6c177',
    up: '#9ccfd8',
    down: '#eb6f92',
    grid: '#201e2e',
    crosshair: '#6e6a86',
    crosshairLabel: '#26233a',
    axisText: '#e0def4',
    axisBorder: '#26233a',
  },
  {
    id: 'everforest-dark',
    name: 'Everforest',
    note: 'Warm soft-green forest',
    kind: 'dark',
    bg: '#2f383e',
    panel: '#272e33',
    panelHover: '#3d484d',
    border: '#414b52',
    text: '#d3c6aa',
    muted: '#859289',
    accent: '#83c092',
    accent2: '#d699b6',
    up: '#a7c080',
    down: '#e67e80',
    grid: '#343f46',
    crosshair: '#859289',
    crosshairLabel: '#3d484d',
    axisText: '#d3c6aa',
    axisBorder: '#414b52',
  },
  {
    id: 'kanagawa',
    name: 'Kanagawa',
    note: 'Ink-and-paper wave palette',
    kind: 'dark',
    bg: '#1f1f28',
    panel: '#2a2a37',
    panelHover: '#363646',
    border: '#2a2a37',
    text: '#dcd7ba',
    muted: '#727169',
    accent: '#7e9cd8',
    accent2: '#957fb8',
    up: '#98bb6c',
    down: '#e46876',
    grid: '#262636',
    crosshair: '#727169',
    crosshairLabel: '#363646',
    axisText: '#c8c093',
    axisBorder: '#2a2a37',
  },
  {
    id: 'one-dark',
    name: 'One Dark',
    note: 'The Atom editor staple',
    kind: 'dark',
    bg: '#282c34',
    panel: '#21252b',
    panelHover: '#2c313a',
    border: '#3e4451',
    text: '#abb2bf',
    muted: '#5c6370',
    accent: '#61afef',
    accent2: '#c678dd',
    up: '#98c379',
    down: '#e06c75',
    grid: '#2c313a',
    crosshair: '#5c6370',
    crosshairLabel: '#3e4451',
    axisText: '#abb2bf',
    axisBorder: '#3e4451',
  },
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    note: 'Clean low-blue UI dark',
    kind: 'dark',
    bg: '#0d1117',
    panel: '#161b22',
    panelHover: '#21262d',
    border: '#30363d',
    text: '#e6edf3',
    muted: '#8b949e',
    accent: '#58a6ff',
    accent2: '#bc8cff',
    up: '#3fb950',
    down: '#f85149',
    grid: '#1c2129',
    crosshair: '#6e7681',
    crosshairLabel: '#30363d',
    axisText: '#8b949e',
    axisBorder: '#30363d',
  },
  {
    id: 'monokai',
    name: 'Monokai',
    note: 'Loud neon on warm black',
    kind: 'dark',
    bg: '#272822',
    panel: '#21221d',
    panelHover: '#3e3d32',
    border: '#3e3d32',
    text: '#f8f8f2',
    muted: '#948f71',
    accent: '#66d9ef',
    accent2: '#fd971f',
    up: '#a6e22e',
    down: '#f92672',
    grid: '#32332b',
    crosshair: '#75715e',
    crosshairLabel: '#49483e',
    axisText: '#a6a27d',
    axisBorder: '#3e3d32',
  },
  {
    id: 'vesper',
    name: 'Vesper',
    note: 'Near-black minimal, peach accent',
    kind: 'dark',
    bg: '#101010',
    panel: '#181818',
    panelHover: '#232323',
    border: '#232323',
    text: '#dbdbdb',
    muted: '#8a8a8a',
    accent: '#ffc799',
    accent2: '#99ffe4',
    up: '#8fdc82',
    down: '#e06c75',
    grid: '#1c1c1c',
    crosshair: '#4a4a4a',
    crosshairLabel: '#232323',
    axisText: '#a0a0a0',
    axisBorder: '#232323',
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    note: 'The paper-toned day classic',
    kind: 'light',
    bg: '#fdf6e3',
    panel: '#eee8d5',
    panelHover: '#ddd6c1',
    border: '#ddd6c1',
    text: '#586e75',
    muted: '#93a1a1',
    accent: '#268bd2',
    accent2: '#6c71c4',
    up: '#859900',
    down: '#dc322f',
    grid: '#e7dfca',
    crosshair: '#93a1a1',
    crosshairLabel: '#ddd6c1',
    axisText: '#657b83',
    axisBorder: '#ddd6c1',
  },
  {
    id: 'neon',
    name: 'Neon Void',
    note: 'Blue-black with terminal glow',
    kind: 'dark',
    bg: '#0a0e17',
    panel: '#0d1220',
    panelHover: '#16233a',
    border: '#16233a',
    text: '#d6f6ff',
    muted: '#5f7f9f',
    accent: '#00e5ff',
    accent2: '#b388ff',
    up: '#00ffa3',
    down: '#ff3b6b',
    grid: '#121a2b',
    crosshair: '#2d4a6b',
    crosshairLabel: '#16233a',
    axisText: '#7fd6e8',
    axisBorder: '#16233a',
  },
];

export const DEFAULT_THEME_ID = 'tv-dark';

/**
 * Indicator line colors. The defaults derive from the palette so every theme
 * reads coherently; a palette can override any entry.
 */
export interface IndicatorColors {
  maFast: string;
  maMid: string;
  maSlow: string;
  ema: string;
  bbBand: string;
  bbBasis: string;
  rsi: string;
  macd: string;
  signal: string;
  histUp: string;
  histDown: string;
  diPlus: string;
  diMinus: string;
  adx: string;
  rs: string;
  /** RSI 30/70 guide lines. */
  guide: string;
}

export function indicatorColorsFor(palette: ChartPalette): IndicatorColors {
  const ind = palette.indicators ?? {};
  const warn = palette.warn ?? '#f59e0b';
  return {
    maFast: ind.maFast ?? palette.accent,
    maMid: ind.maMid ?? warn,
    maSlow: ind.maSlow ?? palette.accent2 ?? palette.accent,
    ema: ind.ema ?? palette.accent,
    bbBand: ind.bbBand ?? palette.muted,
    bbBasis: ind.bbBasis ?? palette.accent,
    rsi: ind.rsi ?? palette.accent2 ?? palette.accent,
    macd: ind.macd ?? palette.accent,
    signal: ind.signal ?? warn,
    histUp: `${palette.up}80`,
    histDown: `${palette.down}80`,
    diPlus: ind.diPlus ?? palette.up,
    diMinus: ind.diMinus ?? palette.down,
    adx: ind.adx ?? warn,
    rs: ind.rs ?? palette.up,
    guide: palette.grid,
  };
}

/** Resolves a stored id, falling back to the default when a palette no longer exists. */
export function paletteFor(themeId: string | undefined): ChartPalette {
  return PALETTES.find((palette) => palette.id === themeId) ?? PALETTES[0];
}

/** Cycle order for Shift+T and daily rotation. */
export function nextThemeId(themeId: string): string {
  const index = PALETTES.findIndex((palette) => palette.id === themeId);
  const next = (index === -1 ? 0 : index + 1) % PALETTES.length;
  return PALETTES[next]!.id;
}

/** The theme for a theme-day, which rolls over at 03:00 local time, not midnight. Pure enough for tests via local dates. */
export function themeIdForDate(date: Date): string {
  // Shift the WALL CLOCK back 3 hours, then bucket by that civil calendar
  // date. Timestamp-based flooring leaks through UTC offsets (e.g. PST puts
  // 9pm into the next UTC day).
  const shifted = new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours() - 3);
  const civilDay = Math.floor(Date.UTC(shifted.getFullYear(), shifted.getMonth(), shifted.getDate()) / 86_400_000);
  return PALETTES[civilDay % PALETTES.length]!.id;
}

/** Canvas drawing colors derived from a palette. */
export interface DrawingColors {
  line: string;
  selected: string;
  harmonic: string;
  harmonicFill: string;
  prz: string;
  label: string;
  labelBackground: string;
  up: string;
  down: string;
  handleFill: string;
}

export function drawingColorsFor(palette: ChartPalette): DrawingColors {
  return {
    line: palette.accent,
    // Amber reads on every dark bg; a deeper amber is needed on light backgrounds.
    selected: palette.kind === 'light' ? '#b45309' : '#fbbf24',
    harmonic: palette.accent2 ?? palette.accent,
    harmonicFill: palette.accent2 ?? palette.accent,
    prz: palette.up,
    label: palette.text,
    labelBackground: palette.bg,
    up: palette.up,
    down: palette.down,
    handleFill: palette.bg,
  };
}

/**
 * The app chrome (toolbar, watchlist, menus) is fixed neutral dark on purpose:
 * palettes theme the chart content — background, grid, candles, indicators and
 * drawings — not the web UI.
 */
export const CHROME = {
  bg: '#131722',
  panel: '#1e222d',
  panelHover: '#2a2e39',
  border: '#2a2e39',
  text: '#d1d4dc',
  muted: '#787b86',
  accent: '#2962ff',
  up: '#26a69a',
  down: '#ef5350',
} as const;

/** Writes the fixed chrome `--pl-*` variables once, at boot. */
export function applyChromeVars(target: HTMLElement | null): void {
  if (target === null) return;
  const style = target.style;
  style.setProperty('--pl-bg', CHROME.bg);
  style.setProperty('--pl-panel', CHROME.panel);
  style.setProperty('--pl-panel-hover', CHROME.panelHover);
  style.setProperty('--pl-border', CHROME.border);
  style.setProperty('--pl-text', CHROME.text);
  style.setProperty('--pl-muted', CHROME.muted);
  style.setProperty('--pl-accent', CHROME.accent);
  style.setProperty('--pl-accent-soft', `color-mix(in srgb, ${CHROME.accent} 16%, transparent)`);
  style.setProperty('--pl-accent-border', `color-mix(in srgb, ${CHROME.accent} 45%, transparent)`);
  style.setProperty('--pl-up', CHROME.up);
  style.setProperty('--pl-up-soft', `color-mix(in srgb, ${CHROME.up} 16%, transparent)`);
  style.setProperty('--pl-down', CHROME.down);
  style.setProperty('--pl-down-soft', `color-mix(in srgb, ${CHROME.down} 16%, transparent)`);
}

/** Canvas drawing colors used before any theme has been applied (also the test default). */
export const DEFAULT_DRAW_COLORS: DrawingColors = {
  line: '#38bdf8',
  selected: '#fbbf24',
  harmonic: '#a78bfa',
  harmonicFill: '#8b5cf6',
  prz: '#22c55e',
  label: '#e4e4e7',
  labelBackground: '#18181b',
  up: '#22c55e',
  down: '#ef4444',
  handleFill: '#09090b',
};
