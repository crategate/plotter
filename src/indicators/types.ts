export type IndicatorSeries = (number | null)[];

export function nullSeries(length: number): IndicatorSeries {
  return Array<number | null>(length).fill(null);
}
