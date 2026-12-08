# State Management & Persistence

Lightweight Charts has no state manager of its own. Its internal state is private to the chart instance and nothing in it needs replacing. Zustand sits beside it as the single source of truth for durable app state.

## What Lives in the Store (`src/store/workspaceStore.ts`)
- Identity: `workspaceId`, `ownerId` (`'local'` until accounts exist)
- Chart context: `symbol`, `timeframe`
- Tool state: `activeTool`, `magnetMode` (`'off' | 'on'`), `selectedDrawingId`
- `drawings: Drawing[]`

### What Must Never Go Into the Store
- Live pointer positions and mid-drag previews. They live on the controller and primitive and commit once per gesture.
- Raw candle arrays. They go straight to the series.

`createWorkspaceState` is exported separately from the hook so tests can build stores with `createStore` from `zustand/vanilla`.

## Persistence: Local-First, Then Hosted
Everything goes through `WorkspaceRepository` (`src/storage/repository.ts`). There is no Zustand `persist` middleware, on purpose. Keeping storage behind the interface is what makes the swap to a database a one-file change.

- **`bindWorkspacePersistence`** (`persistWorkspace.ts`) hydrates drawings on bind, saves 400 ms after the last change, and flushes on dispose. It only reacts to `drawings` and `workspaceId` changes.
- **Phase 1 (current)**: `LocalStorageWorkspaceRepository`, one key per workspace (`plotter:workspace:<id>`). Snapshots carry `schemaVersion`. A mismatched version is dropped until a migration exists.
- **Phase 1.5 (zero-backend sharing)**: serialize a workspace snapshot (symbol, timeframe, drawings) into a URL or an export file so friends can open the exact chart.
- **Phase 2 (multi-user)**: add a `RemoteWorkspaceRepository` on Postgres (Supabase, Neon) or SQLite (Turso, Cloudflare D1) plus auth. Every drawing already carries `id`, `ownerId`, `workspaceId`, `symbol`, `updatedAt`, and `schemaVersion`, so UI and chart code need no changes.

## Drawings Across Symbols and Timeframes
`ChartCanvas` filters drawings by symbol when it mirrors them into the primitive. It does not filter by timeframe. An anchor keeps its bar time, so a drawing made on one timeframe is expected to resolve on another through the projector's lookup and extrapolation. That cross-timeframe case has not been checked in a browser yet.
