# Drawings, Harmonic Validator & Hotkeys

## Status (2026-12-01)
- **Built and covered by tests**: `trendline`, `fib_retracement`, `fib_timezone`, `measure`. Two-click placement, select, endpoint drag, whole-drawing drag, magnet snap, delete, local persistence.
- **Math only, no renderer or placement yet**: `harmonic_xabcd`. Its toolbar button is disabled and it has no hotkey.
- **Not started**: extend left/right controls, editing fib levels, undo/redo, pattern labels on the chart.

## Serializable Drawing Contract (`src/types/drawing.ts`)
Every drawing is plain JSON anchored in chart coordinates, never pixels:
```ts
interface ChartAnchor {
  time: UTCTimestamp; // Unix seconds, snapped to a bar
  price: number;
}
```
- `trendline`: 2 anchors, plus `extendLeft` and `extendRight` (stored and rendered, no UI to toggle them yet)
- `fib_retracement`: 2 anchors, `levels` (defaults `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]`)
- `fib_timezone`: 2 anchors. The bar distance between them is multiplied by the Fibonacci sequence (`FIB_TIMEZONE_STEPS`) to place vertical lines, including into future space
- `measure`: 2 anchors, shows price delta, percent, bars, and duration
- `harmonic_xabcd`: up to 5 anchors as a partial record `{ X?, A?, B?, C?, D? }`

A new drawing kind needs: a type in the union, a `case` in `drawDrawing`, a `case` in `hitTestDrawing`, and, if it is two-anchor, a branch in `createTwoAnchorDrawing`.

## Harmonic Plotter & Validator (`src/drawings/harmonics.ts`, pure)
- `computeLegRatios(anchors)` returns `AB/XA`, `BC/AB`, `CD/BC`, `AD/XA`, each `null` when not computable. Zero-height legs never divide.
- `matchPatterns(anchors, { tolerance })` returns the patterns whose computable ratios all sit inside their band, widened by `tolerance` (default `0.05`). Nothing is checked before X, A, and B are placed. `complete` is true once D exists.
- `projectDZone(anchors, pattern)` returns the price range where D completes the pattern. It needs only X and A.
- `assistHarmonic(anchors)` returns live ratios plus candidates with their zones. Before B exists every pattern is still possible, so all zones come back. Each new point narrows the list.
- `PATTERN_DEFINITIONS`: Gartley, Bat, Butterfly, Crab, Deep Crab, Cypher, Shark. The bands are the commonly cited textbook ratios and have not been checked against the group's own convention.

To build the plotter: call `assistHarmonic` on every pointer move, draw the candidate zones with the primitive, and store the confirmed pattern name on the drawing.

## Hotkeys (`src/hotkeys/keymap.ts`)
| Chord | Action |
| :--- | :--- |
| `Esc` | Cancel the placement or drag, back to select |
| `V` | Select tool |
| `T` | Trendline |
| `F` | Fib retracement |
| `Shift+F` | Fib time zone |
| `M` | Measure |
| `G` | Toggle magnet |
| `Delete` / `Backspace` | Delete the selected drawing |

- One window-level listener (`useHotkeys.ts`). Bindings are a plain record, so they can be remapped and stored in a profile later.
- Unbound chords are never intercepted, so browser shortcuts keep working.
- Keys typed into inputs, textareas, selects, and contenteditable elements are ignored.
- `Z` is left free for undo/redo. Avoid browser-reserved chords (`Ctrl+W`, `Ctrl+T`, `Ctrl+N`, `Ctrl+R`).
- Sizes: magnet snap radius 8px (`SNAP_RADIUS_PX`), handle grab radius 12px, line tolerance 6px (`HIT_TOLERANCE_PX`).
