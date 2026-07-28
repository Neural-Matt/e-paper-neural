export function parseDate(value?: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function daysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime();
  return Math.floor(ms / (1000 * 60 * 60 * 24));
}

export function isStale(dateValue: string | undefined, thresholdHours: number): boolean {
  const date = parseDate(dateValue);
  if (!date) return true;
  const elapsedHours = (Date.now() - date.getTime()) / (1000 * 60 * 60);
  return elapsedHours > thresholdHours;
}

export function withinDays(dateValue: string | undefined, days: number): boolean {
  const date = parseDate(dateValue);
  if (!date) return false;
  const today = new Date();
  const delta = daysBetween(today, date);
  return delta >= 0 && delta <= days;
}

export function isPastDate(dateValue: string | undefined): boolean {
  const date = parseDate(dateValue);
  if (!date) return false;
  return date.getTime() < new Date().setHours(0, 0, 0, 0);
}
