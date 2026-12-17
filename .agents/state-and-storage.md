# State Management & Persistence

Lightweight Charts has no state manager of its own. Its internal state is private to the chart instance and nothing in it needs replacing. Zustand sits beside it as the single source of truth for durable app state.

## What Lives in the Store (`src/store/workspaceStore.ts`)
- Identity: `workspaceId`, `ownerId` (`'local'` until accounts exist)
- Chart context: `symbol`, `timeframe`
- Watchlist: `watchlist` (persisted), `watchlistOpen` (session)
- Tool state: `activeTool`, `magnetMode` (`'off' | 'on'`), `selectedDrawingId`
- `drawings: Drawing[]`
- `indicators: IndicatorConfig[]` (durable typed parameters, styles, enabled state, and RS benchmark)
- Session-only editing state (never persisted): `past`, `future` (undo/redo stack, limit 100), `clipboard`, `persistenceStatus` (`'idle' | 'saved' | 'error'`)

### What Must Never Go Into the Store
- Live pointer positions and mid-drag previews. They live on the controller and primitive and commit once per gesture.
- Raw candle arrays. They go straight to the series.

`createWorkspaceState` is exported separately from the hook so tests can build stores with `createStore` from `zustand/vanilla`.

## Persistence: Local-First, Then Hosted
Everything goes through `WorkspaceRepository` (`src/storage/repository.ts`). There is no Zustand `persist` middleware, on purpose. Keeping storage behind the interface is what makes the swap to a database a one-file change.

- **`bindWorkspacePersistence`** (`persistWorkspace.ts`) hydrates drawings, symbol, timeframe, watchlist, and indicator settings on bind, waits for load to settle before saving, saves 400 ms after the last change, serializes writes, flushes with `keepalive` on `pagehide`, and surfaces failures through `persistenceStatus`.
- **Versioned migration**: workspace schema v2 adds indicator settings while preserving v1 drawings. `WORKSPACE_SCHEMA_VERSION` is separate from `DRAWING_SCHEMA_VERSION`; never bump one merely because the other changed. `parseSnapshot` validates each drawing variant and indicator config at the storage boundary.
- **Development persistence**: `createWorkspaceRepository()` binds `DevWorkspaceRepository` -> `HttpWorkspaceRepository` -> Vite middleware (`dev/workspaceApi.ts`), which writes atomic JSON files (`~/.local/share/plotter/workspaces/<id>.json` on Linux). One-time imports any prior `localStorage` snapshot when the file store is empty. Because files live on disk rather than per-port browser storage, drawings survive restarting `pnpm dev` on another port or switching browsers.
- **Static build fallback**: `LocalStorageWorkspaceRepository`, one key per workspace (`plotter:workspace:<id>`). Snapshots carry `schemaVersion`.
- **Phase 2 (multi-user)**: point `HttpWorkspaceRepository` (or a new `RemoteWorkspaceRepository`) at a hosted API (`GET`/`PUT /api/workspaces/:id`). Every drawing already carries `id`, `ownerId`, `workspaceId`, `symbol`, `updatedAt`, and `schemaVersion`, so UI and chart code need no changes.

## Drawings Across Symbols and Timeframes
`ChartCanvas` filters drawings by symbol when it mirrors them into the primitive. It does not filter by timeframe. An anchor keeps its bar time, so a drawing made on one timeframe is expected to resolve on another through the projector's lookup and extrapolation. That cross-timeframe case has not been checked in a browser yet.
