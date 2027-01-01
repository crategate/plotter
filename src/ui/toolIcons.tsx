import type { ToolId } from '../types/drawing';

const STROKE = {
  viewBox: '0 0 16 16',
  width: 13,
  height: 13,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  focusable: 'false' as const,
};

/** Compact 13px instrument glyphs for the nine drawing tools (inherit phosphor currentColor). */
export function ToolIcon({ id }: { id: ToolId }) {
  switch (id) {
    case 'select':
      return <svg {...STROKE}><path d="M3.2 2.2 12.8 8l-4.1.9-2.2 3.8z" fill="currentColor" fillOpacity="0.16" /></svg>;
    case 'horizontal_line':
      return <svg {...STROKE}><path d="M1.5 8h13M3.2 5.2v5.6M12.8 5.2v5.6" /></svg>;
    case 'vertical_line':
      return <svg {...STROKE}><path d="M8 1.5v13M5.2 3.2h5.6M5.2 12.8h5.6" /></svg>;
    case 'trendline':
      return <svg {...STROKE}><path d="M4.3 11.3 11.4 4.4" /><circle cx="3.5" cy="12" r="1.7" /><circle cx="12.4" cy="3.7" r="1.7" /></svg>;
    case 'fib_retracement':
      return <svg {...STROKE}><path d="M2.5 3h11M2.5 6.2h8.5M2.5 9.4h6M2.5 12.8h10" /><path d="M2.5 12.8 13.5 3" strokeOpacity="0.45" /></svg>;
    case 'fib_timezone':
      return <svg {...STROKE}><path d="M2.5 2.8v10.2M4.6 2.8v10.2M8 2.8v10.2M13.5 2.8v10.2M1.4 13.4h13.2" /></svg>;
    case 'fib_channel':
      return <svg {...STROKE}><path d="M2 12.8 14 7.2M2 9.4 14 3.8M2 6 14 .4" /></svg>;
    case 'fib_speed_fan':
      return <svg {...STROKE}><path d="M2.2 13 13.8 13M2.2 13 13.8 8.6M2.2 13 13.8 3.4M2.2 13 8.4 1.8" /><circle cx="2.2" cy="13" r="1.4" fill="currentColor" stroke="none" /></svg>;
    case 'measure':
      return <svg {...STROKE}><path d="M1.8 8h12.4M1.8 8l2.4-2.4M1.8 8l2.4 2.4M14.2 8l-2.4-2.4M14.2 8l-2.4 2.4" /><path d="M5.4 3.8v8.4M10.6 3.8v8.4" strokeOpacity="0.5" /></svg>;
    case 'harmonic_w':
      return <svg {...STROKE}><path d="M1.8 4.5 4.8 11.5 8 5.2 11.2 11.5 14.2 4.5" /></svg>;
    case 'harmonic_m':
      return <svg {...STROKE}><path d="M1.8 11.5 4.8 4.5 8 10.8 11.2 4.5 14.2 11.5" /></svg>;
  }
}
