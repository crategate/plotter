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
  /** Hollow candles: transparent bodies, colored borders/wicks (a whole different look). */
  hollow?: boolean;
  /**
   * Optional CSS background for the chart area (any direction: linear, radial).
   * When set, the chart canvas paints transparent so the gradient shows through.
   * Subtle by design — same hue family, low luminance delta — this is data, not wallpaper.
   */
  backgroundGradient?: string;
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
    backgroundGradient: 'linear-gradient(180deg, #171c2a 0%, #131722 60%, #10141d 100%)',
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
    // Kev: a hair less bright than plain white, with a light gradient.
    bg: '#f7f8fb',
    panel: '#f0f3fa',
    panelHover: '#e0e3eb',
    border: '#e0e3eb',
    text: '#131722',
    muted: '#787b86',
    accent: '#2962ff',
    accent2: '#a78bfa',
    up: '#089981',
    down: '#f23645',
    // Kev: a light gradient so the background isn't a flat bright white.
    backgroundGradient: 'linear-gradient(180deg, #f2f4f9 0%, #f8fafd 100%)',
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
    accent: '#fabd2f',
    accent2: '#d3869b',
    warn: '#fe8019',
    up: '#83a598',
    down: '#fb4934',
    indicators: { maFast: '#b8bb26', maSlow: '#d3869b' },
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
    accent: '#89dceb',
    accent2: '#cba6f7',
    warn: '#fab387',
    // Kev: darkened the pastel candles for more contrast against the bg.
    up: '#5fd4c4',
    down: '#e56ba6',
    indicators: { maFast: '#a6e3a1', maSlow: '#f9e2af', rsi: '#e56ba6' },
    backgroundGradient: 'linear-gradient(180deg, #23233a 0%, #1e1e2e 55%, #181825 100%)',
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
    // Kev: a tad darker than stock Latte, was a hair too bright.
    bg: '#e9ebf1',
    panel: '#e6e9ef',
    panelHover: '#ccd0da',
    border: '#ccd0da',
    text: '#4c4f69',
    muted: '#7c7f93',
    accent: '#04a5e5',
    accent2: '#8839ef',
    warn: '#df8e1d',
    up: '#179299',
    down: '#ea76cb',
    indicators: { maFast: '#40a02b', maSlow: '#7287fd' },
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
    accent: '#e0af68',
    accent2: '#bb9af7',
    warn: '#ff9e64',
    up: '#7dcfff',
    down: '#ff7a93',
    // Kev: SMA 200 was blue-on-blue with the candles; darker purple now.
    indicators: { maFast: '#9ece6a', maSlow: '#9d5fd6' },
    backgroundGradient: 'linear-gradient(90deg, #191a24 0%, #1a1b26 50%, #1d2033 100%)',
    grid: '#262c3f',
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
    accent: '#ffb86c',
    accent2: '#bd93f9',
    warn: '#f1fa8c',
    up: '#8be9fd',
    down: '#ff79c6',
    indicators: { maFast: '#50fa7b', maSlow: '#ff79c6' },
    backgroundGradient: 'linear-gradient(135deg, #302244 0%, #282a36 55%, #1f2029 100%)',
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
    accent: '#81a1c1',
    accent2: '#b48ead',
    warn: '#ebcb8b',
    up: '#88c0d0',
    down: '#d08770',
    indicators: { maFast: '#a3be8c', maSlow: '#b48ead' },
    // Kev: the top-lit gradient read as haze over the whole chart — removed.
    grid: '#3b4252',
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
    accent: '#f6c177',
    accent2: '#c4a7e7',
    warn: '#3e8fb0',
    up: '#9ccfd8',
    down: '#eb6f92',
    indicators: { maFast: '#31748f', maSlow: '#f6c177' },
    backgroundGradient: 'linear-gradient(90deg, #1f1d2e 0%, #191724 100%)',
    grid: '#26233a',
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
    accent: '#dbbc88',
    accent2: '#d699b6',
    warn: '#e67e80',
    up: '#a7c080',
    down: '#e69875',
    indicators: { maFast: '#83c092', maSlow: '#d699b6' },
    // Kev: the top-lit gradient read as haze over the whole chart — removed.
    grid: '#3d484d',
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
    accent: '#ffa066',
    accent2: '#957fb8',
    warn: '#dca561',
    up: '#7aa89f',
    down: '#c34043',
    // Kev: MACD + signal were both peach; split them into blue vs orange.
    indicators: { maFast: '#7e9cd8', maSlow: '#957fb8', macd: '#7e9cd8', signal: '#ffa066' },
    backgroundGradient: 'linear-gradient(180deg, #25252f 0%, #1f1f28 100%)',
    grid: '#2e2e3c',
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
    accent: '#98c379',
    accent2: '#c678dd',
    warn: '#d19a66',
    // Kev: candles a hair darker; SMA 20 was blue-on-blue with the candles.
    up: '#41a5b2',
    down: '#be5033',
    indicators: { maFast: '#98c379', maSlow: '#c678dd' },
    backgroundGradient: 'linear-gradient(135deg, #2e333d 0%, #282c34 55%, #21252b 100%)',
    grid: '#353b45',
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
    accent: '#d2a8ff',
    accent2: '#79c0ff',
    warn: '#e3b341',
    up: '#58a6ff',
    down: '#f85149',
    indicators: { maFast: '#a5d6ff', maSlow: '#bc8cff' },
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
    accent: '#fd971f',
    accent2: '#66d9ef',
    warn: '#e6db74',
    up: '#a6e22e',
    down: '#f92672',
    indicators: { maFast: '#66d9ef', maMid: '#fd971f', maSlow: '#ae81ff' },
    backgroundGradient: 'linear-gradient(90deg, #2c2d26 0%, #272822 100%)',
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
    warn: '#e6c07b',
    up: '#eaeaea',
    down: '#ff5c5c',
    hollow: true,
    indicators: { maFast: '#99ffe4', maSlow: '#ffc799', macd: '#99ffe4', signal: '#ffc799' },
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
    accent: '#cb4b16',
    accent2: '#6c71c4',
    warn: '#b58900',
    up: '#268bd2',
    down: '#dc322f',
    indicators: { maFast: '#859900', maSlow: '#6c71c4' },
    backgroundGradient: 'linear-gradient(180deg, #fdf6e3 0%, #eee8d5 100%)',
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
    accent2: '#ff2e88',
    warn: '#ffe600',
    up: '#00ffa3',
    down: '#ff3b6b',
    indicators: { maFast: '#00e5ff', maSlow: '#b388ff' },
    backgroundGradient: 'radial-gradient(130% 100% at 50% 108%, #10304a 0%, #0a0e17 55%)',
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

/** The two palettes' color fields, interpolated for the theme-change tween. */
const TWEENED_COLOR_FIELDS = [
  'bg', 'panel', 'panelHover', 'border', 'text', 'muted', 'accent', 'accent2', 'warn',
  'up', 'down', 'grid', 'crosshair', 'crosshairLabel', 'axisText', 'axisBorder',
] as const satisfies readonly (keyof ChartPalette)[];

/**
 * A palette partway between two themes, for the 350ms theme-change tween.
 * Plain hex colors interpolate; `backgroundGradient` snaps to the target (the
 * container fades it via CSS transition) and `hollow` flips at the midpoint.
 */
export function mixPalettes(from: ChartPalette, to: ChartPalette, t: number): ChartPalette {
  const mixed: ChartPalette = { ...to };
  for (const field of TWEENED_COLOR_FIELDS) {
    const start = from[field];
    const end = to[field];
    if (typeof start === 'string' && typeof end === 'string') {
      (mixed[field] as string) = mixHex(start, end, 1 - t);
    }
  }
  const fromInd = from.indicators ?? {};
  const toInd = to.indicators ?? {};
  const indicators: Partial<IndicatorColors> = {};
  for (const [key, end] of Object.entries(toInd) as [keyof IndicatorColors, string][]) {
    const start = fromInd[key];
    indicators[key] = start === undefined ? end : mixHex(start, end, 1 - t);
  }
  if (Object.keys(indicators).length > 0) mixed.indicators = indicators;
  mixed.hollow = t < 0.5 ? from.hollow : to.hollow;
  return mixed;
}

/** Mixes two `#rrggbb` colors; `ratio` is the weight of `a`. Palette values are all hex. */
export function mixHex(a: string, b: string, ratio: number): string {
  const parse = (hex: string): [number, number, number] => {
    const match = /^#([0-9a-f]{6})$/i.exec(hex);
    if (match === null) throw new Error(`not a #rrggbb color: ${hex}`);
    const int = parseInt(match[1] as string, 16);
    return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
  };
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const channel = (c1: number, c2: number) => Math.round(c1 * ratio + c2 * (1 - ratio));
  const byte = (n: number) => n.toString(16).padStart(2, '0');
  return `#${byte(channel(r1, r2))}${byte(channel(g1, g2))}${byte(channel(b1, b2))}`;
}

/**
 * Pane separators must read as chrome between panes, not as another line on the
 * chart. They sit between the axis border and axis text: theme-aware, never the
 * stark library default — darker accents on light themes, lighter on dark ones.
 */
export function paneSeparatorFor(palette: ChartPalette): string {
  return mixHex(palette.axisBorder, palette.axisText, 0.35);
}

/** Hover fill for the separator's resize handle: a whisper of axis text. */
export function paneSeparatorHoverFor(palette: ChartPalette): string {
  return `${palette.axisText}26`;
}

/** Resolves a stored id, falling back to the default when a palette no longer exists. */
export function paletteFor(themeId: string | undefined): ChartPalette {
  return PALETTES.find((palette) => palette.id === themeId) ?? PALETTES[0];
}

/** Cycle order for Alt+Shift+T and daily rotation. */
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
  /** Per-level rainbow for fib channels, rotated to the palette's accent hue. */
  channel: string[];
  prz: string;
  /** Color a harmonic placement tints toward while its ratios match no textbook pattern. */
  invalid: string;
  label: string;
  labelBackground: string;
  up: string;
  down: string;
  handleFill: string;
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const match = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(hex);
  if (match === null) return { h: 0, s: 0.7, l: 0.6 };
  const digits = match[1]!;
  const full = digits.length === 3 ? digits.split('').map((c) => c + c).join('') : digits;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const segment = Math.floor(hue / 60);
  const rgb: [number, number, number] =
    segment === 0 ? [c, x, 0] : segment === 1 ? [x, c, 0] : segment === 2 ? [0, c, x] : segment === 3 ? [0, x, c] : segment === 4 ? [x, 0, c] : [c, 0, x];
  const channel = (value: number): string =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`;
}

/**
 * A dedicated pop color for harmonics: derived from the palette's accent but
 * rotated to the hue furthest from the accent and both candle colors, with
 * chroma pushed up. Harmonics are the trader's mark — they must stand out from
 * the candles while still being born from the theme.
 */
export function harmonicPopColor(palette: ChartPalette, hueShift = 0): string {
  const base = hexToHsl(palette.accent2 ?? palette.accent);
  const avoid = [palette.accent, palette.up, palette.down].map((color) => hexToHsl(color).h);
  let bestHue = base.h;
  let bestScore = -1;
  for (let step = 0; step < 360; step += 5) {
    const hue = (base.h + step) % 360;
    const score = Math.min(...avoid.map((other) => {
      const delta = Math.abs(hue - other);
      return Math.min(delta, 360 - delta);
    }));
    if (score > bestScore) {
      bestScore = score;
      bestHue = hue;
    }
  }
  const saturation = Math.min(1, Math.max(base.s, 0.7));
  const lightness = palette.kind === 'light' ? 0.42 : 0.62;
  return hslToHex((bestHue + hueShift) % 360, saturation, lightness);
}

/**
 * Pop color for harmonics stacked on top of each other: slot 0 is the theme's
 * pop color; each overlap slot rotates the hue so two patterns sharing chart
 * space stay tellable apart. Deterministic, so a drawing's stored color keeps
 * matching its slot across sessions.
 */
export function harmonicPopColorForSlot(palette: ChartPalette, slot: number): string {
  return harmonicPopColor(palette, slot <= 0 ? 0 : 150 * Math.min(slot, 2));
}

/** Rainbow ramp for fib channel levels: starts on the theme accent's hue and walks the wheel, so every theme gets its own spectrum. */
export function channelColorsFor(palette: Pick<ChartPalette, 'kind' | 'accent'>, count = 8): string[] {
  const baseHue = hexToHsl(palette.accent).h;
  const saturation = palette.kind === 'light' ? 0.82 : 0.78;
  const lightness = palette.kind === 'light' ? 0.44 : 0.64;
  return Array.from({ length: count }, (_, index) => hslToHex(baseHue + index * 38, saturation, lightness));
}

export function drawingColorsFor(palette: ChartPalette): DrawingColors {
  const harmonic = harmonicPopColor(palette);
  return {
    line: palette.accent,
    // Amber reads on every dark bg; a deeper amber is needed on light backgrounds.
    selected: palette.kind === 'light' ? '#b45309' : '#fbbf24',
    harmonic,
    harmonicFill: harmonic,
    channel: channelColorsFor(palette),
    prz: palette.up,
    // Candle-down red reads as "no" in every theme; the harmonic pop color is
    // derived to sit far from this hue, so the invalid tint always contrasts.
    invalid: palette.down,
    label: palette.text,
    labelBackground: palette.bg,
    up: palette.up,
    down: palette.down,
    handleFill: palette.bg,
  };
}

/**
 * Legacy reference neutral palette (matches tv-dark). Chrome no longer uses a
 * fixed palette: `--pl-*` vars follow the active ChartPalette via applyChromeVars
 * so buttons, toolbars, panels and menus theme alongside the chart.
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

/**
 * Writes the DOM chrome `--pl-*` variables from a ChartPalette (also accepts an
 * interpolated mixPalettes() result during the 350ms theme tween, so canvas and
 * UI chrome advance on one clock). Also sets `color-scheme` so native controls
 * (checkboxes, scrollbars) follow dark vs light palettes.
 */
export function applyChromeVars(target: HTMLElement | null, palette: ChartPalette): void {
  if (target === null) return;
  const style = target.style;
  const accent2 = palette.accent2 ?? palette.accent;
  style.setProperty('color-scheme', palette.kind);
  style.setProperty('--pl-bg', palette.bg);
  style.setProperty('--pl-panel', palette.panel);
  style.setProperty('--pl-panel-hover', palette.panelHover);
  style.setProperty('--pl-border', palette.border);
  style.setProperty('--pl-text', palette.text);
  style.setProperty('--pl-muted', palette.muted);
  style.setProperty('--pl-accent', palette.accent);
  style.setProperty('--pl-accent-2', accent2);
  style.setProperty('--pl-accent-soft', `color-mix(in oklab, ${palette.accent} 16%, transparent)`);
  style.setProperty('--pl-accent-border', `color-mix(in oklab, ${palette.accent} 45%, transparent)`);
  style.setProperty('--pl-up', palette.up);
  style.setProperty('--pl-up-soft', `color-mix(in oklab, ${palette.up} 16%, transparent)`);
  style.setProperty('--pl-down', palette.down);
  style.setProperty('--pl-down-soft', `color-mix(in oklab, ${palette.down} 16%, transparent)`);
  const warn = palette.warn ?? (palette.kind === 'dark' ? '#f59e0b' : '#b45309');
  style.setProperty('--pl-warn', warn);
  style.setProperty('--pl-warn-soft', `color-mix(in oklab, ${warn} 18%, transparent)`);
}

/** Canvas drawing colors used before any theme has been applied (also the test default). */
export const DEFAULT_DRAW_COLORS: DrawingColors = {
  line: '#38bdf8',
  selected: '#fbbf24',
  harmonic: '#22d3ee',
  harmonicFill: '#22d3ee',
  channel: channelColorsFor({ kind: 'dark', accent: '#38bdf8' }),
  prz: '#22c55e',
  invalid: '#ef4444',
  label: '#e4e4e7',
  labelBackground: '#18181b',
  up: '#22c55e',
  down: '#ef4444',
  handleFill: '#09090b',
};
