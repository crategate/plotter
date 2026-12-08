import type { FibRetracementDrawing, FibTimezoneDrawing, MeasureDrawing, TrendlineDrawing } from '../../types/drawing';
import { FIB_TIMEZONE_STEPS, type Drawing } from '../../types/drawing';
import { lineEndpoints, toPoint, type Projected } from './geometry';
import { timezoneXs } from './hitTest';
import type { Projector } from './projector';

export const COLORS = {
  line: '#38bdf8',
  selected: '#fbbf24',
  label: '#e4e4e7',
  labelBackground: '#18181b',
  up: '#22c55e',
  down: '#ef4444',
  handleFill: '#09090b',
};

const HANDLE_RADIUS = 5;
const LABEL_FONT = 'ui-sans-serif, system-ui, sans-serif';

/** Geometry pass uses bitmap (device pixel) coordinates, the label pass uses media (CSS pixel) coordinates. */
export type Phase = 'geometry' | 'labels';

export interface Frame {
  ctx: CanvasRenderingContext2D;
  /** Projector already expressed in this frame's units. */
  project: Projector;
  width: number;
  height: number;
  /** Multiplier turning CSS pixels into this frame's units (device pixel ratio in bitmap space, 1 in media space). */
  scale: number;
  phase: Phase;
  selected: boolean;
}

export function formatPrice(price: number): string {
  const abs = Math.abs(price);
  const digits = abs >= 1000 ? 1 : abs >= 1 ? 2 : 5;
  return price.toFixed(digits);
}

export function formatDuration(seconds: number): string {
  const units: [number, string][] = [
    [86400, 'd'],
    [3600, 'h'],
    [60, 'm'],
    [1, 's'],
  ];
  let rest = Math.max(0, Math.round(seconds));
  const parts: string[] = [];
  for (const [size, suffix] of units) {
    const count = Math.floor(rest / size);
    if (count > 0) parts.push(`${count}${suffix}`);
    rest -= count * size;
  }
  return parts.join(' ') || '0s';
}

function stroke(frame: Frame, color: string, width: number): void {
  const { ctx } = frame;
  ctx.strokeStyle = color;
  ctx.lineWidth = width * frame.scale;
  ctx.lineCap = 'round';
}

function drawLabel(frame: Frame, text: string, x: number, y: number, align: CanvasTextAlign = 'left'): void {
  const { ctx, scale } = frame;
  ctx.font = `${11 * scale}px ${LABEL_FONT}`;
  const padX = 3 * scale;
  const height = 14 * scale;
  const width = ctx.measureText(text).width + padX * 2;
  const left = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = COLORS.labelBackground;
  ctx.fillRect(left, y - height / 2, width, height);
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.label;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, y);
}

function drawTrendline(drawing: TrendlineDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  const from = toPoint(pa);
  const to = toPoint(pb);
  if (frame.phase !== 'geometry' || from === null || to === null) return;
  const [start, end] = lineEndpoints(from, to, drawing.extendLeft, drawing.extendRight, frame.width, frame.height);
  stroke(frame, frame.selected ? COLORS.selected : COLORS.line, frame.selected ? 2 : 1.5);
  frame.ctx.beginPath();
  frame.ctx.moveTo(start.x, start.y);
  frame.ctx.lineTo(end.x, end.y);
  frame.ctx.stroke();
}

function drawFibRetracement(drawing: FibRetracementDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  if (pa.y === null || pb.y === null) return;
  const left = Math.max(0, Math.min(pa.x ?? 0, pb.x ?? 0));
  const color = frame.selected ? COLORS.selected : COLORS.line;
  for (const level of drawing.levels) {
    const y = pa.y + level * (pb.y - pa.y);
    if (frame.phase === 'geometry') {
      stroke(frame, color, level === 0 || level === 1 ? 1.5 : 1);
      frame.ctx.setLineDash(level === 0.5 ? [] : [4 * frame.scale, 4 * frame.scale]);
      frame.ctx.beginPath();
      frame.ctx.moveTo(left, y);
      frame.ctx.lineTo(frame.width, y);
      frame.ctx.stroke();
      frame.ctx.setLineDash([]);
      continue;
    }
    if (y < -frame.height || y > frame.height * 2) continue;
    const price = drawing.anchors[0].price + level * (drawing.anchors[1].price - drawing.anchors[0].price);
    drawLabel(frame, `${level}  ${formatPrice(price)}`, frame.width - 6 * frame.scale, y, 'right');
  }
}

function drawFibTimezone(drawing: FibTimezoneDrawing, frame: Frame): void {
  const color = frame.selected ? COLORS.selected : COLORS.line;
  timezoneXs(drawing.anchors, frame.project).forEach((x, index) => {
    if (x < -20 * frame.scale || x > frame.width + 20 * frame.scale) return;
    if (frame.phase === 'geometry') {
      frame.ctx.globalAlpha = 0.8;
      stroke(frame, color, 1);
      frame.ctx.beginPath();
      frame.ctx.moveTo(x, 0);
      frame.ctx.lineTo(x, frame.height);
      frame.ctx.stroke();
      frame.ctx.globalAlpha = 1;
      return;
    }
    drawLabel(frame, String(FIB_TIMEZONE_STEPS[index]), x + 3 * frame.scale, 10 * frame.scale);
  });
}

function drawMeasure(drawing: MeasureDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  if (pa.x === null || pa.y === null || pb.x === null || pb.y === null) return;
  const x = Math.min(pa.x, pb.x);
  const y = Math.min(pa.y, pb.y);
  const width = Math.abs(pb.x - pa.x);
  const height = Math.abs(pb.y - pa.y);
  const rising = drawing.anchors[1].price >= drawing.anchors[0].price;
  const color = rising ? COLORS.up : COLORS.down;

  if (frame.phase === 'geometry') {
    frame.ctx.globalAlpha = 0.18;
    frame.ctx.fillStyle = color;
    frame.ctx.fillRect(x, y, width, height);
    frame.ctx.globalAlpha = 1;
    stroke(frame, color, 1);
    frame.ctx.strokeRect(x, y, width, height);
    return;
  }

  const [a, b] = drawing.anchors;
  const delta = b.price - a.price;
  const percent = a.price !== 0 ? (delta / a.price) * 100 : 0;
  const barSeconds = frame.project.barSeconds();
  const bars = barSeconds > 0 ? Math.round(Math.abs(Number(b.time) - Number(a.time)) / barSeconds) : null;
  const lines = [`${delta >= 0 ? '+' : ''}${formatPrice(delta)}  (${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%)`];
  if (bars !== null) lines.push(`${bars} bars  ${formatDuration(bars * barSeconds)}`);
  lines.forEach((text, index) =>
    drawLabel(frame, text, x + width / 2, y + height / 2 + (index - (lines.length - 1) / 2) * 16 * frame.scale, 'center'),
  );
}

function drawHandles(points: Projected[], frame: Frame): void {
  for (const point of points) {
    if (point.x === null || point.y === null) continue;
    frame.ctx.beginPath();
    frame.ctx.arc(point.x, point.y, HANDLE_RADIUS * frame.scale, 0, Math.PI * 2);
    frame.ctx.fillStyle = COLORS.handleFill;
    frame.ctx.fill();
    stroke(frame, COLORS.selected, 2);
    frame.ctx.stroke();
  }
}

/** Draws one drawing. Geometry and labels are separate passes so text stays crisp on HiDPI screens. */
export function drawDrawing(drawing: Drawing, frame: Frame): void {
  // The harmonic renderer is not built yet. Its math lives in src/drawings/harmonics.ts.
  if (drawing.kind === 'harmonic_xabcd') return;
  const pa = frame.project.anchor(drawing.anchors[0]);
  const pb = frame.project.anchor(drawing.anchors[1]);
  switch (drawing.kind) {
    case 'trendline':
      drawTrendline(drawing, pa, pb, frame);
      break;
    case 'fib_retracement':
      drawFibRetracement(drawing, pa, pb, frame);
      break;
    case 'fib_timezone':
      drawFibTimezone(drawing, frame);
      break;
    case 'measure':
      drawMeasure(drawing, pa, pb, frame);
      break;
  }
  if (frame.phase === 'geometry' && frame.selected) drawHandles([pa, pb], frame);
}
