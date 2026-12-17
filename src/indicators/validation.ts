export function validatePeriod(period: number, name = 'period'): void {
  if (!Number.isInteger(period) || period <= 0) {
    throw new RangeError(`${name} must be a positive integer`);
  }
}

export function validateDeviations(deviations: number): void {
  if (!Number.isFinite(deviations)) {
    throw new RangeError('deviations must be finite');
  }
}
