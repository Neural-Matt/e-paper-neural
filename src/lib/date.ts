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

const pad = (n: number) => String(n).padStart(2, "0");

/** Local calendar date as YYYY-MM-DD (toISOString would use UTC and can be off by a day). */
export function localDate(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local timestamp as YYYY-MM-DDTHH:mm:ss, matching how source-system timestamps are stored. */
export function localStamp(date: Date = new Date()): string {
  return `${localDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Local date (YYYY-MM-DD) for `days` from today. */
export function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDate(d);
}
