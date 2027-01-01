# Chart Engine — TradingView Lightweight Charts v5 (installed: 5.3.0)

**Check the typings before using any library member not already used in this repo:**
`grep -n "<member>" node_modules/lightweight-charts/dist/typings.d.ts`
Recall of this API is unreliable. On 2026-12-01 two confidently remembered members did not exist in 5.3.0 (`scrollToRealPosition`, and the `hitTestData` hover shape).

## Core Choice: Primitives over Custom Series
- All drawings are one `ISeriesPrimitive<Time>` (`DrawingsPrimitive`), attached with `series.attachPrimitive(...)`.
- React and DOM are used only for chrome, never for chart geometry.

## The 5.3.0 Shapes We Depend On
- Views: `IPrimitivePaneView` (`zOrder()` returns `'bottom' | 'normal' | 'top'`, plus `renderer()`) and `IPrimitivePaneRenderer` (`draw(target)`).
- `attached({ chart, series, requestUpdate })` and `detached()`.
- `hitTest(x, y)` returns `PrimitiveHoveredItem | null`. `externalId: string` and `zOrder` are required. The controller does not depend on it. It calls `primitive.hitTestAt` directly, so pointer handling never depends on chart event ordering.
- The render target type is derived, not imported: `Parameters<IPrimitivePaneRenderer['draw']>[0]`. `fancy-canvas` is not a direct dependency.
- `timeToIndex`, `logicalToCoordinate`, `coordinateToLogical`, `coordinateToTime`, and `priceToCoordinate` can all return `null`. Guard every one.

## Rules
1. **Stable references.** `paneViews()` must return the same array until the view set changes, because the library caches by reference. The primitive allocates it once in its constructor.
2. **Explicit invalidation.** The chart does not poll. Call `requestUpdate()` after any change to drawings, selection, or previews.
3. **Projection.** Rendering and hit-testing both go through `Projector` (`render/projector.ts`). It maps time with `timeToIndex` + `logicalToCoordinate` and extrapolates past the last bar by the bar interval, which is what lets fib time zones and future anchors work.
4. **HiDPI.** Geometry is drawn inside `useBitmapCoordinateSpace` through `scaleProjector`. Labels are drawn inside `useMediaCoordinateSpace`. Wrap each drawing in `save()` / `restore()`.
5. **Hit priority.** `DrawingsPrimitive.hitTestAt` runs two passes: every drawing's handles first, then bodies, top-most first. An endpoint must stay grabbable where another drawing crosses it.
6. **Drag math.** A body drag always shifts from the anchors as they were at drag start: `shiftAnchors(drag.original, ...)`. Shifting an already-shifted copy compounds the move on every pointer event. Commit once, on pointer up.
7. **Gesture lock.** The controller sets `handleScroll: false, handleScale: false` for the length of a placement or drag and restores both afterwards.
8. **Attach/detach symmetry.** React StrictMode mounts, unmounts, and remounts in dev, so `detached()` must fully undo `attached()`.
9. **Opening range.** Use `setVisibleLogicalRange`. There is no `scrollToRealPosition` on this version.
10. **Zoom ownership.** Ordinary wheel/horizontal zoom uses the chart's one shared time scale, so every pane always has the same time range. `VerticalZoomController` handles Shift+wheel (including the right price axis), disables autoscale only on the hovered pane, and calls that pane's `priceScale.setVisibleRange` around the cursor. **The price-scale API is asymmetric on logarithmic scales (verified in 5.3.0 source): `getVisibleRange()` converts the stored log-domain range into real prices, but `setVisibleRange()` stores its argument raw — passing real prices displays 10^price and collapses the chart.** `verticalZoom.ts` therefore calibrates the stored↔displayed mapping per scale (`setDisplayedRange`) and `ChartCanvas.runSwap` calls `resetZoomCalibration` on data swaps. Never call `priceScale.setVisibleRange` with real prices on a log scale. Never add a second time scale or couple vertical zoom across panes.
11. **Theme retint never rebuilds.** `IndicatorManager.setTheme(palette)` retints live series and RSI guide price lines in place (`series.applyOptions` / `histogram.setData` / `priceLine.applyOptions`). `ChartCanvas` theme tween calls `setTheme` only; never call `indicators.update()` inside `applyTheme` because `update()` removes and recreates every series and triggers pane relayouts on every frame.
12. **Primitive hot-path discipline.** `DrawingsPrimitive.draw` builds `snapshot()` once per draw (returns `this.drawings` directly with zero allocation when no drag override or pending preview exists) and draws the candle highlight once in `useBitmapCoordinateSpace` (it is pure geometry, never draw it again in the labels pass where alpha would double-composite).

## Not Used
`@tradingview/lwc-toolkit` (the official helper package) and the `lwc-plugin` scaffolding are not installed. The primitive is small enough to hand-roll. Revisit if a second primitive or a custom series is added.
