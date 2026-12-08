import { create, type StateCreator } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import {
  createTwoAnchorDrawing,
  isTwoAnchor,
  type AnchorPair,
  type Drawing,
  type ToolId,
  type TwoAnchorKind,
} from '../types/drawing';
import type { Timeframe } from '../types/market';

export type MagnetMode = 'off' | 'on';

/**
 * Durable application state only. Per-frame pointer positions, drag previews and
 * raw candle arrays must never live here (see .agents/state-and-storage.md).
 */
export interface WorkspaceState {
  // Identity. Carried on every drawing so a multi-user backend needs no schema change later.
  workspaceId: string;
  ownerId: string;
  // Chart context.
  symbol: string;
  timeframe: Timeframe;
  // Tool state.
  activeTool: ToolId;
  magnetMode: MagnetMode;
  selectedDrawingId: string | null;
  drawings: Drawing[];

  setSymbol(symbol: string): void;
  setTimeframe(timeframe: Timeframe): void;
  setActiveTool(tool: ToolId): void;
  toggleMagnet(): void;
  selectDrawing(id: string | null): void;
  /** Adds a drawing and returns its id. */
  addTwoAnchorDrawing(kind: TwoAnchorKind, anchors: AnchorPair): string;
  updateDrawingAnchors(id: string, anchors: AnchorPair): void;
  removeDrawing(id: string): void;
  hydrateDrawings(drawings: Drawing[]): void;
}

export const createWorkspaceState: StateCreator<WorkspaceState> = (set, get) => ({
  workspaceId: 'default',
  ownerId: 'local',
  symbol: 'BTCUSD',
  timeframe: '1h',
  activeTool: 'select',
  magnetMode: 'off',
  selectedDrawingId: null,
  drawings: [],

  setSymbol: (symbol) => set({ symbol, selectedDrawingId: null }),

  setTimeframe: (timeframe) => set({ timeframe }),

  setActiveTool: (activeTool) =>
    set((state) => ({ activeTool, selectedDrawingId: activeTool === 'select' ? state.selectedDrawingId : null })),

  toggleMagnet: () => set((state) => ({ magnetMode: state.magnetMode === 'off' ? 'on' : 'off' })),

  selectDrawing: (selectedDrawingId) => set({ selectedDrawingId }),

  addTwoAnchorDrawing: (kind, anchors) => {
    const state = get();
    const drawing = createTwoAnchorDrawing(kind, anchors, state);
    set({ drawings: [...state.drawings, drawing] });
    return drawing.id;
  },

  updateDrawingAnchors: (id, anchors) =>
    set((state) => ({
      drawings: state.drawings.map((drawing) =>
        drawing.id === id && isTwoAnchor(drawing) ? { ...drawing, anchors, updatedAt: Date.now() } : drawing,
      ),
    })),

  removeDrawing: (id) =>
    set((state) => ({
      drawings: state.drawings.filter((drawing) => drawing.id !== id),
      selectedDrawingId: state.selectedDrawingId === id ? null : state.selectedDrawingId,
    })),

  hydrateDrawings: (drawings) => set({ drawings }),
});

export const useWorkspaceStore = create<WorkspaceState>()(createWorkspaceState);

export type WorkspaceStore = StoreApi<WorkspaceState>;
