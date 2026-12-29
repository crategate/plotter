import type { DevPanelSpec } from './devPanelStore';
import { BLEED_BUTTON_SPEC } from './bleedButtonTuning';

/**
 * The single active developer tuning panel. Per Kev's rule this is ONLY non-null
 * when he explicitly asked for live sliders/pickers on what we're building.
 * For a new request: define a fresh DevPanelSpec (and wire its values into the
 * target rAF/WAAPI/CSS reader), point this export at it, and register any action
 * handlers via `registerDevAction`. Set back to `null` when no panel is requested.
 */
export const ACTIVE_DEV_PANEL: DevPanelSpec | null = BLEED_BUTTON_SPEC;
