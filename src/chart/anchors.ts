import type { UTCTimestamp } from 'lightweight-charts';
import { type AnchorPair, type FibChannelAnchors } from '../types/drawing';

/** A position in chart coordinates. */
export interface ChartPosition {
  time: UTCTimestamp;
  price: number;
}

/**
 * Moves both anchors by the distance between two chart positions. Always apply
 * it to the anchors as they were when the drag started. Applying it to an
 * already-shifted copy compounds the move on every pointer event.
 */
export function shiftAnchors(anchors: AnchorPair, from: ChartPosition, to: ChartPosition): AnchorPair {
  const timeDelta = Number(to.time) - Number(from.time);
  const priceDelta = to.price - from.price;
  return [
    { time: (Number(anchors[0].time) + timeDelta) as UTCTimestamp, price: anchors[0].price + priceDelta },
    { time: (Number(anchors[1].time) + timeDelta) as UTCTimestamp, price: anchors[1].price + priceDelta },
  ];
}

export function shiftFibChannelAnchors(anchors: FibChannelAnchors, from: ChartPosition, to: ChartPosition): FibChannelAnchors {
  const timeDelta = Number(to.time) - Number(from.time);
  const priceDelta = to.price - from.price;
  return anchors.map((anchor) => ({
    time: (Number(anchor.time) + timeDelta) as UTCTimestamp,
    price: anchor.price + priceDelta,
  })) as FibChannelAnchors;
}
