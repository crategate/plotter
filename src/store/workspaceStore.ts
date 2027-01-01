import { create, type StateCreator } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import {
  cloneDrawing,
  createAxisLineDrawing,
  createFibChannelDrawing,
  createHarmonicDrawing,
  createTwoAnchorDrawing,
  HARMONIC_POINTS,
  isAxisLine,
  isFibChannel,
  isHarmonic,
  isTwoAnchor,
  type AnchorPair,
  type AxisLineKind,
  type ChartAnchor,
  type Drawing,
  type DrawingStyle,
  type FibChannelAnchors,
  type HarmonicAnchors,
  type ToolId,
  type TwoAnchorKind,
  type DrawingScope,
} from '../types/drawing';
import { DEFAULT_WATCHLIST, INSTRUMENTS } from '../data/instruments';
import { isWatchlistMode, type WatchlistMode } from '../data/watchlistModes';
import { DEFAULT_INDICATORS, defaultBenchmarkFor, PANE_INDICATORS, type IndicatorConfig, type PaneIndicatorKind } from '../types/indicator';
import { isTimeframe, TIMEFRAME_SECONDS, type Timeframe } from '../types/market';
import type { TradeTicket, WalletContext } from '../types/trading';
import { DEFAULT_THEME_ID, harmonicPopColorForSlot, nextThemeId, paletteFor, themeIdForDate, type ChartPalette } from '../theme/palettes';
import type { DrawingKind } from '../types/drawing';

export type MagnetMode = 'off' | 'on';
/** Whether the last change reached the repository. Driven by `bindWorkspacePersistence`. */
export type PersistenceStatus = 'idle' | 'saved' | 'error';

/** Undo reaches back this many changes. */
export const HISTORY_LIMIT = 100;
/** A pasted copy lands this many bars to the right of what was copied, on the chart timeframe at paste time. */
export const PASTE_OFFSET_BARS = 10;

interface Clipboard {
  drawing: Drawing;
  /** How many copies have been pasted. Each one lands one step further right. */
  pastes: number;
}

/** What a repository hands back when the workspace loads. A missing optional field keeps its current value. */
export interface WorkspaceData {
  drawings: Drawing[];
  symbol?: string;
  timeframe?: Timeframe;
  watchlist?: string[];
  watchlistMode?: WatchlistMode;
  customWatchlist?: string[];
  indicators?: IndicatorConfig[];
  themeId?: string;
  themeRotation?: boolean;
}

/**
 * Durable application state plus the session state that hangs off it (undo
 * history, the clipboard). Per-frame pointer positions, drag previews and raw
 * candle arrays must never live here (see .agents/state-and-storage.md).
 */
export interface WorkspaceState {
  // Identity. Carried on every drawing so a multi-user backend needs no schema change later.
  workspaceId: string;
  ownerId: string;
  // Chart context.
  symbol: string;
  timeframe: Timeframe;
  // Theme. `themeId` is durable; rotation picks it automatically each day.
  themeId: string;
  themeRotation: boolean;
  // Watchlist.
  watchlist: string[];
  watchlistMode: WatchlistMode;
  /** The "My List" tab: the user's own mixed-class symbols, independent of the shared list. */
  customWatchlist: string[];
  watchlistOpen: boolean;
  // Tool state.
  activeTool: ToolId;
  magnetMode: MagnetMode;
  selectedDrawingId: string | null;
  drawings: Drawing[];
  /** Session-only sticky opacity for new drawings (set via a drawing's Opacity slider; colors never carry over). */
  defaultDrawingOpacity: number;
  /**
   * Session-only sticky per-kind style defaults: the overrides last picked on a
   * drawing kind (colors, fill opacity, width — never the global Op) seed the
   * next drawing of that same kind.
   */
  defaultStyleByKind: Partial<Record<DrawingKind, DrawingStyle>>;
  /** Session-only sticky extension flags: the last trendline's Extend L/R seed the next trendline. */
  defaultTrendlineExtend: { extendLeft: boolean; extendRight: boolean };
  /** Durable indicator settings. Bars and calculated values remain outside the store. */
  indicators: IndicatorConfig[];
  // Session only, never persisted.
  /** The drawings as they were before each change, oldest first. */
  past: Drawing[][];
  /** Drawings brought back by undo, ready for redo, most recent first. */
  future: Drawing[][];
  clipboard: Clipboard | null;
  persistenceStatus: PersistenceStatus;
  // Pane focus (mode-based UX): which pane keyboard actions target. Session only.
  /** Keyboard focus: 0 = candles, then enabled lower panes in fixed order. Defaults to the main pane. */
  focusedPaneIndex: number;
  /** Pane under the mouse, overriding keyboard focus while hovering. */
  hoveredPaneIndex: number | null;
  /** Whether the focused pane's settings panel is open (Ctrl+, toggles it). */
  paneSettingsOpen: boolean;
  /** Main price-scale mode: logarithmic by default (session only; metric panes always stay linear). */
  logScale: boolean;
  // Trade execution (radial buy menu, Shift+T). Session only.
  /** Whether the radial trade menu overlay is open. */
  tradeMenuOpen: boolean;
  /** Tickets fired this session, oldest first. The execution seam (src/trading/executor.ts) consumes them. */
  tradeTickets: TradeTicket[];
  /** Connected wallet addresses (Phantom injects both chains). Session only. */
  wallets: WalletContext;
  /** Real-money gate for mainnet crypto venues; Alpaca stays paper server-side. Session only. */
  liveTrading: boolean;

  setSymbol(symbol: string): void;
  setTimeframe(timeframe: Timeframe): void;
  addToWatchlist(symbol: string): void;
  removeFromWatchlist(symbol: string): void;
  toggleWatchlist(): void;
  /** Switches the active mode tab (Crypto/Stocks/Macro/My List). */
  setWatchlistMode(mode: WatchlistMode): void;
  addToCustomWatchlist(symbol: string): void;
  removeFromCustomWatchlist(symbol: string): void;
  setActiveTool(tool: ToolId): void;
  toggleMagnet(): void;
  selectDrawing(id: string | null): void;
  /** Adds a drawing and returns its id. */
  addTwoAnchorDrawing(kind: TwoAnchorKind, anchors: AnchorPair): string;
  /** Adds a viewport-spanning horizontal or vertical line and returns its id. */
  addAxisLineDrawing(kind: AxisLineKind, anchor: ChartAnchor): string;
  /** Adds a harmonic XABCD drawing and returns its id. */
  addHarmonicDrawing(anchors: HarmonicAnchors): string;
  /** Adds a free-form 3-point fib channel and returns its id. */
  addFibChannelDrawing(anchors: FibChannelAnchors): string;
  /** A drag commits here once, on pointer up. Anchors that did not move change nothing. */
  updateDrawingAnchors(id: string, anchors: AnchorPair): void;
  updateAxisLineAnchor(id: string, anchor: ChartAnchor): void;
  updateHarmonicAnchors(id: string, anchors: HarmonicAnchors): void;
  updateFibChannelAnchors(id: string, anchors: FibChannelAnchors): void;
  updateTrendline(id: string, patch: { extendLeft?: boolean; extendRight?: boolean }): void;
  updateFibChannel(id: string, patch: { extendLeft?: boolean; extendRight?: boolean }): void;
  removeDrawing(id: string): void;
  undo(): void;
  redo(): void;
  /** Copies the selected drawing to the workspace clipboard. Returns false when nothing is selected. */
  copySelected(): boolean;
  cutSelected(): boolean;
  /** Pastes the clipboard onto the current symbol, offset to the right. Returns the new id, or null when the clipboard is empty. */
  paste(): string | null;
  /** Duplicates the selected drawing onto the current symbol without changing the clipboard. */
  duplicateSelected(): string | null;
  toggleIndicator(id: string): void;
  togglePaneIndicator(kind: PaneIndicatorKind): void;
  updateIndicator(indicator: IndicatorConfig): void;
  addIndicator(kind: 'sma' | 'ema'): void;
  removeIndicator(id: string): void;
  /** Switches to a palette. A manual pick turns daily rotation off. */
  setTheme(themeId: string): void;
  /** Moves to the next palette (Shift+T). Also turns daily rotation off. */
  cycleTheme(): void;
  /** When enabled, the palette advances to the next one every day. */
  toggleThemeRotation(): void;
  /** The rotation tick swaps the palette at midnight without turning rotation off. */
  advanceDailyTheme(): void;
  /** Merges per-drawing style overrides; `null` clears them back to the theme. One undo step. */
  updateDrawingStyle(id: string, patch: Partial<DrawingStyle> | null): void;
  /** Replaces everything that is persisted. Not an undoable change. */
  hydrateWorkspace(data: WorkspaceData): void;
  setPersistenceStatus(status: PersistenceStatus): void;
  /** Moves keyboard pane focus to an absolute index. */
  focusPane(index: number): void;
  /** Steps keyboard pane focus by `direction`, wrapping across the existing panes. */
  cyclePaneFocus(direction: 1 | -1): void;
  setHoveredPane(index: number | null): void;
  setPaneSettingsOpen(open: boolean): void;
  togglePaneSettings(): void;
  toggleLogScale(): void;
  toggleMovingAverages(): void;
  toggleBollinger(): void;
  /** Opens/closes the radial trade menu overlay. */
  setTradeMenuOpen(open: boolean): void;
  /** Appends a fired ticket to the session trade log. */
  recordTrade(ticket: TradeTicket): void;
  /** Records connected wallet addresses from Phantom. */
  setWallet(patch: Partial<WalletContext>): void;
  /** Flips real-money crypto execution on/off for this session. */
  setLiveTrading(live: boolean): void;
}

const sameAnchors = (a: AnchorPair, b: AnchorPair): boolean =>
  a[0].price === b[0].price &&
  a[1].price === b[1].price &&
  Number(a[0].time) === Number(b[0].time) &&
  Number(a[1].time) === Number(b[1].time);

const sameHarmonicAnchors = (a: HarmonicAnchors, b: HarmonicAnchors): boolean =>
  HARMONIC_POINTS.every((point) => {
    const first = a[point];
    const second = b[point];
    if (first === undefined || second === undefined) return first === second;
    return first.price === second.price && Number(first.time) === Number(second.time);
  });

const sameAnchor = (a: ChartAnchor, b: ChartAnchor): boolean =>
  a.price === b.price && Number(a.time) === Number(b.time);

const sameTripleAnchors = (a: FibChannelAnchors, b: FibChannelAnchors): boolean =>
  a.every((anchor, index) => sameAnchor(anchor, b[index]!));

export const createWorkspaceState: StateCreator<WorkspaceState> = (set, get) => {
  /** Replaces the drawings as one undoable change. A fresh change drops any redo branch. */
  const commit = (drawings: Drawing[], patch: Partial<WorkspaceState> = {}): void => {
    const state = get();
    set({ ...patch, drawings, past: [...state.past, state.drawings].slice(-HISTORY_LIMIT), future: [] });
  };

  /** Keeps the selection only when the selected drawing is still there. */
  const selectionIn = (drawings: Drawing[]): string | null => {
    const { selectedDrawingId } = get();
    return selectedDrawingId !== null && drawings.some((drawing) => drawing.id === selectedDrawingId)
      ? selectedDrawingId
      : null;
  };

  const selectedDrawing = (): Drawing | undefined => {
    const { drawings, selectedDrawingId } = get();
    return drawings.find((drawing) => drawing.id === selectedDrawingId);
  };

  /** Adds a copy of `source`, `step` paste offsets to the right, and selects it. One undo step. */
  const insertCopy = (source: Drawing, step: number, patch: Partial<WorkspaceState> = {}): string => {
    const state = get();
    const offset = TIMEFRAME_SECONDS[state.timeframe] * PASTE_OFFSET_BARS * step;
    const drawing = cloneDrawing(source, drawingScope(state), offset);
    commit([...state.drawings, drawing], { ...patch, selectedDrawingId: drawing.id });
    return drawing.id;
  };

  /** Only the three identity fields factories need — never the whole state, whose action functions break structuredClone on the BroadcastChannel. */
  const drawingScope = (state: WorkspaceState): DrawingScope => ({ symbol: state.symbol, workspaceId: state.workspaceId, ownerId: state.ownerId });

  /** New drawings inherit the last opacity picked in the editor, never color overrides. */
  const withDefaultOpacity = <T extends Drawing>(drawing: T): T => {
    const opacity = get().defaultDrawingOpacity;
    return opacity === 1 ? drawing : { ...drawing, style: { ...drawing.style, opacity } };
  };

  /**
   * Seeds a new drawing with its kind's sticky style defaults and, for
   * trendlines, the last extension flags. Explicit keys on the fresh drawing
   * (like the overlap style already merged onto harmonics) win.
   */
  const withStickyDefaults = <T extends Drawing>(drawing: T): T => {
    const state = get();
    const kindStyle = state.defaultStyleByKind[drawing.kind];
    const style =
      kindStyle === undefined || Object.keys(kindStyle).length === 0 ? drawing.style : { ...kindStyle, ...drawing.style };
    const extend = drawing.kind === 'trendline' ? state.defaultTrendlineExtend : undefined;
    return {
      ...drawing,
      ...(extend ?? {}),
      style,
    } as T;
  };

  /** Which pop-color slot a harmonic occupies, matched by its stored stroke. */
  const harmonicSlotOf = (drawing: Drawing, palette: ChartPalette): number => {
    const line = drawing.style?.line;
    for (let slot = 0; slot <= 2; slot++) {
      if (harmonicPopColorForSlot(palette, slot) === line) return slot;
    }
    return 0;
  };

  /** True when two harmonics' anchor bounding boxes overlap — they are stacked on the chart. */
  const harmonicsOverlap = (a: HarmonicAnchors, b: HarmonicAnchors): boolean => {
    const box = (anchors: HarmonicAnchors) => {
      const points = HARMONIC_POINTS.map((point) => anchors[point]).filter((point) => point !== undefined);
      return {
        from: Math.min(...points.map((point) => Number(point.time))),
        to: Math.max(...points.map((point) => Number(point.time))),
        low: Math.min(...points.map((point) => point.price)),
        high: Math.max(...points.map((point) => point.price)),
      };
    };
    const first = box(a);
    const second = box(b);
    return first.from <= second.to && second.from <= first.to && first.low <= second.high && second.low <= first.high;
  };

  /** A harmonic landing on top of another takes the next free pop-color slot so the stack stays readable. */
  const overlapStyle = (anchors: HarmonicAnchors, drawings: readonly Drawing[]): DrawingStyle | undefined => {
    if (!drawings.some((drawing) => isHarmonic(drawing))) return undefined;
    const palette = paletteFor(get().themeId);
    const used = new Set(
      drawings
        .filter((drawing) => isHarmonic(drawing) && harmonicsOverlap(anchors, drawing.anchors))
        .map((drawing) => harmonicSlotOf(drawing, palette)),
    );
    if (used.size === 0) return undefined;
    let slot = 0;
    while (used.has(slot)) slot++;
    const color = harmonicPopColorForSlot(palette, slot);
    return { line: color, fill: color };
  };

  return {
    workspaceId: 'default',
    ownerId: 'local',
    symbol: 'BTCUSD',
    timeframe: '1h',
    themeId: DEFAULT_THEME_ID,
    themeRotation: false,
    watchlist: [...DEFAULT_WATCHLIST],
    watchlistMode: 'crypto',
    customWatchlist: [],
    watchlistOpen: false,
    activeTool: 'select',
    magnetMode: 'off',
    selectedDrawingId: null,
    drawings: [],
    defaultDrawingOpacity: 1,
    defaultStyleByKind: {},
    defaultTrendlineExtend: { extendLeft: false, extendRight: false },
    indicators: DEFAULT_INDICATORS.map((indicator) => ({ ...indicator })),
    past: [],
    future: [],
    clipboard: null,
    persistenceStatus: 'idle',
    focusedPaneIndex: 0,
    hoveredPaneIndex: null,
    paneSettingsOpen: false,
    logScale: true,
    tradeMenuOpen: false,
    tradeTickets: [],
    wallets: { solana: null, evm: null },
    liveTrading: false,

    setSymbol: (symbol) => set((state) => {
      const previousClass = INSTRUMENTS.find((instrument) => instrument.symbol === state.symbol)?.assetClass;
      const nextClass = INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass;
      const previousDefault = previousClass === undefined ? null : defaultBenchmarkFor(previousClass);
      // A ticker switch starts that chart fresh on the default panes (RSI + ADX);
      // pane state then follows the timeframe within the ticker.
      const switching = symbol !== state.symbol;
      return {
        symbol,
        timeframe: nextClass === 'bond' ? '1D' : state.timeframe,
        selectedDrawingId: null,
        indicators: switching
          ? DEFAULT_INDICATORS.map((indicator) => indicator.kind === 'relative_strength' && nextClass !== undefined
            ? { ...indicator, benchmark: defaultBenchmarkFor(nextClass) }
            : { ...indicator })
          : previousClass === nextClass || nextClass === undefined
            ? state.indicators
            : state.indicators.map((indicator) => indicator.kind === 'relative_strength' && indicator.benchmark === previousDefault
              ? { ...indicator, benchmark: defaultBenchmarkFor(nextClass) }
              : indicator),
      };
    }),

    setTimeframe: (timeframe) => {
      const state = get();
      const bond = INSTRUMENTS.find((instrument) => instrument.symbol === state.symbol)?.assetClass === 'bond';
      if (!bond || timeframe === '1D') set({ timeframe });
    },

    addToWatchlist: (symbol) =>
      set((state) => (state.watchlist.includes(symbol) ? state : { watchlist: [...state.watchlist, symbol] })),

    removeFromWatchlist: (symbol) =>
      set((state) => ({ watchlist: state.watchlist.filter((listed) => listed !== symbol) })),

    toggleWatchlist: () => set((state) => ({ watchlistOpen: !state.watchlistOpen })),

    setWatchlistMode: (watchlistMode) => set({ watchlistMode }),

    addToCustomWatchlist: (symbol) =>
      set((state) => (state.customWatchlist.includes(symbol) ? state : { customWatchlist: [...state.customWatchlist, symbol] })),

    removeFromCustomWatchlist: (symbol) =>
      set((state) => ({ customWatchlist: state.customWatchlist.filter((listed) => listed !== symbol) })),

    setActiveTool: (activeTool) =>
      set((state) => ({ activeTool, selectedDrawingId: activeTool === 'select' ? state.selectedDrawingId : null })),

    toggleMagnet: () => set((state) => ({ magnetMode: state.magnetMode === 'off' ? 'on' : 'off' })),

    selectDrawing: (selectedDrawingId) => set({ selectedDrawingId }),

    addTwoAnchorDrawing: (kind, anchors) => {
      const drawing = withStickyDefaults(withDefaultOpacity(createTwoAnchorDrawing(kind, anchors, drawingScope(get()))));
      commit([...get().drawings, drawing]);
      return drawing.id;
    },

    addAxisLineDrawing: (kind, anchor) => {
      const drawing = withDefaultOpacity(createAxisLineDrawing(kind, anchor, drawingScope(get())));
      commit([...get().drawings, drawing]);
      return drawing.id;
    },

    addHarmonicDrawing: (anchors) => {
      const drawing = withDefaultOpacity(createHarmonicDrawing(anchors, drawingScope(get())));
      const overlap = overlapStyle(anchors, get().drawings);
      if (overlap !== undefined) drawing.style = { ...drawing.style, ...overlap };
      commit([...get().drawings, drawing]);
      return drawing.id;
    },

    addFibChannelDrawing: (anchors) => {
      const drawing = withDefaultOpacity(createFibChannelDrawing(anchors, drawingScope(get())));
      commit([...get().drawings, drawing]);
      return drawing.id;
    },

    updateDrawingAnchors: (id, anchors) => {
      const state = get();
      const drawing = state.drawings.find((candidate) => candidate.id === id);
      // A click without a drag is not a change, so it must not become an undo step.
      if (drawing === undefined || !isTwoAnchor(drawing) || sameAnchors(drawing.anchors, anchors)) return;
      commit(
        state.drawings.map((candidate) =>
          candidate.id === id && isTwoAnchor(candidate) ? { ...candidate, anchors, updatedAt: Date.now() } : candidate,
        ),
      );
    },

    updateAxisLineAnchor: (id, anchor) => {
      const state = get();
      const drawing = state.drawings.find((candidate) => candidate.id === id);
      if (drawing === undefined || !isAxisLine(drawing) || sameAnchor(drawing.anchor, anchor)) return;
      commit(
        state.drawings.map((candidate) =>
          candidate.id === id && isAxisLine(candidate)
            ? { ...candidate, anchor: { ...anchor }, updatedAt: Date.now() }
            : candidate,
        ),
      );
    },

    updateHarmonicAnchors: (id, anchors) => {
      const state = get();
      const drawing = state.drawings.find((candidate) => candidate.id === id);
      if (drawing === undefined || !isHarmonic(drawing) || sameHarmonicAnchors(drawing.anchors, anchors)) return;
      const copy: HarmonicAnchors = {};
      for (const point of HARMONIC_POINTS) {
        const anchor = anchors[point];
        if (anchor !== undefined) copy[point] = { ...anchor };
      }
      commit(
        state.drawings.map((candidate) =>
          candidate.id === id && isHarmonic(candidate) ? { ...candidate, anchors: copy, updatedAt: Date.now() } : candidate,
        ),
      );
    },

    updateFibChannelAnchors: (id, anchors) => {
      const state = get();
      const drawing = state.drawings.find((candidate) => candidate.id === id);
      if (drawing === undefined || !isFibChannel(drawing) || sameTripleAnchors(drawing.anchors, anchors)) return;
      const copy = anchors.map((anchor) => ({ ...anchor })) as FibChannelAnchors;
      commit(
        state.drawings.map((candidate) =>
          candidate.id === id && isFibChannel(candidate) ? { ...candidate, anchors: copy, updatedAt: Date.now() } : candidate,
        ),
      );
    },

    updateFibChannel: (id, patch) => {
      const state = get();
      const drawing = state.drawings.find((candidate) => candidate.id === id);
      if (drawing === undefined || !isFibChannel(drawing)) return;
      const extendLeft = patch.extendLeft ?? drawing.extendLeft;
      const extendRight = patch.extendRight ?? drawing.extendRight;
      if (extendLeft === drawing.extendLeft && extendRight === drawing.extendRight) return;
      commit(
        state.drawings.map((candidate) =>
          candidate.id === id && isFibChannel(candidate) ? { ...candidate, extendLeft, extendRight, updatedAt: Date.now() } : candidate,
        ),
      );
    },

    updateTrendline: (id, patch) => {
      const state = get();
      const drawing = state.drawings.find((candidate) => candidate.id === id);
      if (drawing === undefined || drawing.kind !== 'trendline') return;
      const extendLeft = patch.extendLeft ?? drawing.extendLeft;
      const extendRight = patch.extendRight ?? drawing.extendRight;
      if (extendLeft === drawing.extendLeft && extendRight === drawing.extendRight) return;
      commit(
        state.drawings.map((candidate) =>
          candidate.id === id && candidate.kind === 'trendline'
            ? { ...candidate, extendLeft, extendRight, updatedAt: Date.now() }
            : candidate,
        ),
        // The next trendline starts from the flags just picked (session-only).
        { defaultTrendlineExtend: { extendLeft, extendRight } },
      );
    },

    removeDrawing: (id) => {
      const state = get();
      if (!state.drawings.some((drawing) => drawing.id === id)) return;
      commit(
        state.drawings.filter((drawing) => drawing.id !== id),
        { selectedDrawingId: state.selectedDrawingId === id ? null : state.selectedDrawingId },
      );
    },

    undo: () => {
      const state = get();
      const previous = state.past.at(-1);
      if (previous === undefined) return;
      set({
        drawings: previous,
        past: state.past.slice(0, -1),
        future: [state.drawings, ...state.future],
        selectedDrawingId: selectionIn(previous),
      });
    },

    redo: () => {
      const state = get();
      const next = state.future[0];
      if (next === undefined) return;
      set({
        drawings: next,
        past: [...state.past, state.drawings].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
        selectedDrawingId: selectionIn(next),
      });
    },

    copySelected: () => {
      const drawing = selectedDrawing();
      if (drawing === undefined) return false;
      set({ clipboard: { drawing, pastes: 0 } });
      return true;
    },

    cutSelected: () => {
      const { selectedDrawingId } = get();
      const drawing = selectedDrawing();
      if (selectedDrawingId === null || drawing === undefined) return false;
      commit(get().drawings.filter((candidate) => candidate.id !== selectedDrawingId), {
        selectedDrawingId: null,
        clipboard: { drawing, pastes: 0 },
      });
      return true;
    },

    paste: () => {
      const { clipboard } = get();
      if (clipboard === null) return null;
      const pastes = clipboard.pastes + 1;
      return insertCopy(clipboard.drawing, pastes, { clipboard: { drawing: clipboard.drawing, pastes } });
    },

    duplicateSelected: () => {
      const drawing = selectedDrawing();
      if (drawing === undefined) return null;
      return insertCopy(drawing, 1);
    },

    toggleIndicator: (id) => {
      const state = get();
      const assetClass = INSTRUMENTS.find((instrument) => instrument.symbol === state.symbol)?.assetClass ?? 'stock';
      set({
        indicators: state.indicators.map((indicator) => {
          if (indicator.id !== id) return indicator;
          const enabled = !indicator.enabled;
          if (enabled && indicator.kind === 'relative_strength' && (indicator.benchmark === 'SPY' || indicator.benchmark === 'BTCUSD')) {
            return { ...indicator, enabled, benchmark: defaultBenchmarkFor(assetClass) };
          }
          return { ...indicator, enabled };
        }),
      });
    },

    /** Toggles a fixed-numbered pane indicator (2=RSI, 3=DMI/ADX, 4=MACD), re-adding the default if removed. */
    togglePaneIndicator: (kind) => set((state) => {
      const existing = state.indicators.find((indicator) => indicator.kind === kind);
      if (existing === undefined) {
        const fallback = DEFAULT_INDICATORS.find((indicator) => indicator.kind === kind);
        return fallback === undefined ? {} : { indicators: [...state.indicators, { ...fallback, enabled: true }] };
      }
      return {
        indicators: state.indicators.map((indicator) => (indicator === existing ? { ...indicator, enabled: !indicator.enabled } : indicator)),
      };
    }),

    updateIndicator: (indicator) => set((state) => ({
      indicators: state.indicators.map((candidate) => candidate.id === indicator.id && candidate.kind === indicator.kind ? indicator : candidate),
    })),

    addIndicator: (kind) => set((state) => ({
      indicators: [...state.indicators, {
        id: crypto.randomUUID(),
        kind,
        period: 20,
        color: kind === 'sma' ? '#38bdf8' : '#a78bfa',
        enabled: true,
      }],
    })),

    removeIndicator: (id) => set((state) => ({ indicators: state.indicators.filter((indicator) => indicator.id !== id) })),

    setTheme: (themeId) => set({ themeId, themeRotation: false }),

    cycleTheme: () => set((state) => ({ themeId: nextThemeId(state.themeId), themeRotation: false })),

    toggleThemeRotation: () => set((state) => {
      const themeRotation = !state.themeRotation;
      // Turning rotation on snaps straight to today's palette.
      return themeRotation ? { themeRotation, themeId: themeIdForDate(new Date()) } : { themeRotation };
    }),

    /** The rotation tick swaps the palette at midnight without turning rotation off. */
    advanceDailyTheme: () => set({ themeId: themeIdForDate(new Date()) }),

    updateDrawingStyle: (id, patch) => {
      const state = get();
      const drawing = state.drawings.find((candidate) => candidate.id === id);
      if (drawing === undefined) return;
      if (patch === null) {
        if (drawing.style === undefined && state.defaultDrawingOpacity === 1) return;
        commit(state.drawings.map((candidate) => {
          if (candidate.id !== id) return candidate;
          const { style: _cleared, ...rest } = candidate;
          return { ...rest, updatedAt: Date.now() };
        }), { defaultDrawingOpacity: 1, defaultStyleByKind: { ...state.defaultStyleByKind, [drawing.kind]: {} } });
        return;
      }
      const current = (drawing.style ?? {}) as Record<string, unknown>;
      const patchEntries = Object.entries(patch);
      const nextDefault = patch.opacity ?? state.defaultDrawingOpacity;
      if (patchEntries.every(([key, value]) => current[key] === value) && nextDefault === state.defaultDrawingOpacity) return;
      commit(state.drawings.map((candidate) => (
        candidate.id === id ? { ...candidate, style: { ...(drawing.style ?? {}), ...patch }, updatedAt: Date.now() } : candidate
      )), {
        defaultDrawingOpacity: nextDefault,
        // Color / fill / width picks stick per kind (the global Op stays the shared opacity default).
        defaultStyleByKind: {
          ...state.defaultStyleByKind,
          [drawing.kind]: { ...state.defaultStyleByKind[drawing.kind], ...patch, opacity: undefined },
        },
      });
    },

    hydrateWorkspace: (data) => {
      const symbol = data.symbol ?? get().symbol;
      const bond = INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass === 'bond';
      set({
        drawings: data.drawings,
        symbol,
        timeframe: bond ? '1D' : isTimeframe(data.timeframe) ? data.timeframe : get().timeframe,
        watchlist: data.watchlist ?? get().watchlist,
        watchlistMode: isWatchlistMode(data.watchlistMode) ? data.watchlistMode : get().watchlistMode,
        customWatchlist: data.customWatchlist ?? get().customWatchlist,
        indicators: data.indicators ?? get().indicators,
        themeId: data.themeId ?? get().themeId,
        themeRotation: data.themeRotation ?? get().themeRotation,
        selectedDrawingId: null,
        past: [],
        future: [],
      });
    },

    setPersistenceStatus: (persistenceStatus) => set({ persistenceStatus }),

    focusPane: (focusedPaneIndex) => set({ focusedPaneIndex: Math.max(0, focusedPaneIndex) }),

    /** Chart pane count = candles + enabled lower panes in fixed PANE_INDICATORS order. */
    cyclePaneFocus: (direction) => set((state) => {
      const count = 1 + PANE_INDICATORS.filter(({ kind }) => state.indicators.some((config) => config.kind === kind && config.enabled)).length;
      const next = (state.focusedPaneIndex + direction + count) % count;
      // Keyboard takes over: drop any mouse hover so the focus feedback lands
      // on the pane the keys steered to, even with the cursor parked on the chart.
      return { focusedPaneIndex: next, hoveredPaneIndex: null, paneSettingsOpen: false };
    }),

    setHoveredPane: (hoveredPaneIndex) => set({ hoveredPaneIndex }),

    setPaneSettingsOpen: (paneSettingsOpen) => set({ paneSettingsOpen }),

    togglePaneSettings: () => set((state) => ({ paneSettingsOpen: !state.paneSettingsOpen })),

    toggleLogScale: () => set((state) => ({ logScale: !state.logScale })),

    toggleMovingAverages: () => set((state) => {
      const isMa = (kind: IndicatorConfig['kind']): boolean => kind === 'sma' || kind === 'ema';
      const target = !state.indicators.some((indicator) => isMa(indicator.kind) && indicator.enabled);
      return {
        indicators: state.indicators.map((indicator) => (isMa(indicator.kind) ? { ...indicator, enabled: target } : indicator)),
      };
    }),

    toggleBollinger: () => set((state) => {
      const target = !state.indicators.some((indicator) => indicator.kind === 'bollinger' && indicator.enabled);
      return {
        indicators: state.indicators.map((indicator) => (indicator.kind === 'bollinger' ? { ...indicator, enabled: target } : indicator)),
      };
    }),

    setTradeMenuOpen: (tradeMenuOpen) => set({ tradeMenuOpen }),

    recordTrade: (ticket) => set((state) => ({ tradeTickets: [...state.tradeTickets, ticket] })),

    setWallet: (patch) => set((state) => ({ wallets: { ...state.wallets, ...patch } })),

    setLiveTrading: (liveTrading) => set({ liveTrading }),
  };
};

export const useWorkspaceStore = create<WorkspaceState>()(createWorkspaceState);

export type WorkspaceStore = StoreApi<WorkspaceState>;
