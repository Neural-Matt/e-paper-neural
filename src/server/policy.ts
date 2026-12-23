import { z } from "zod";
import type { Tx } from "./db";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 08:00.");
const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Use dates such as 2027-10-24.");
const who = z.enum(["owner", "manager", "department_head", "executive"]);
/** Minutes. `clock` counts every hour, `business` counts only working hours. */
const sla = z.object({ ack: z.number().int().min(5).max(100_000), resolve: z.number().int().min(5).max(500_000), clock: z.boolean() });

export const policySchema = z.object({
  workdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).default([1, 2, 3, 4, 5]),
  workStart: time.default("08:00"),
  workEnd: time.default("17:00"),
  holidays: z.array(date).max(400).default([]),
  /** Nothing that can wait is sent earlier than this in the morning. */
  sendFrom: time.default("06:00"),
  digest: z.boolean().default(true),
  digestTime: time.default("07:00"),
  ackHours: z.number().int().min(1).max(720).default(24),
  remindDaysBefore: z.array(z.number().int().min(1).max(60)).max(5).default([3, 1]),
  overdue: z.array(z.object({ days: z.number().int().min(1).max(60), notify: z.array(who).min(1) })).max(6).default([
    { days: 1, notify: ["owner", "manager"] }, { days: 3, notify: ["owner", "department_head"] }, { days: 5, notify: ["owner", "executive"] },
  ]),
  executiveId: z.string().max(100).nullable().default(null),
  issueOwnerId: z.string().max(100).nullable().default(null),
  confidentialOwnerId: z.string().max(100).nullable().default(null),
  sla: z.object({ P1: sla, P2: sla, P3: sla, P4: sla }).default({
    P1: { ack: 60, resolve: 1440, clock: true }, P2: { ack: 240, resolve: 1620, clock: false },
    P3: { ack: 540, resolve: 5400, clock: false }, P4: { ack: 1080, resolve: 10800, clock: false },
  }),
}).refine((p) => p.workStart < p.workEnd, "The working day must end after it starts.");
export type Policy = z.infer<typeof policySchema>;
export type Severity = keyof Policy["sla"];

export const DAY = 86_400_000;
export const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => new Date(utc(day) + n * DAY).toISOString().slice(0, 10);
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(utc(v)) && new Date(utc(v)).toISOString().slice(0, 10) === v;

/** The calendar date in the organisation's own time zone. */
export function dateIn(timezone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export const timeIn = (timezone: string, now: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);

/** The moment a local date and time occurs in a time zone. */
export function instant(day: string, clock: string, timezone: string): Date {
  const local = Date.parse(`${day}T${clock}:00Z`);
  const offset = (t: number) => Date.parse(`${dateIn(timezone, new Date(t))}T${timeIn(timezone, new Date(t))}:00Z`) - Math.floor(t / 60_000) * 60_000;
  // The second pass corrects for a clock change between the first guess and the real moment.
  return new Date(local - offset(local - offset(local)));
}

type Calendar = Pick<Policy, "workdays" | "holidays">;
export const isWorkday = (day: string, c: Calendar) => c.workdays.includes(new Date(utc(day)).getUTCDay()) && !c.holidays.includes(day);

/** Working days elapsed after `from`, up to and including `to`. */
export function businessDaysBetween(from: string, to: string, c: Calendar): number {
  let count = 0;
  for (let t = utc(from) + DAY; t <= utc(to); t += DAY) if (isWorkday(new Date(t).toISOString().slice(0, 10), c)) count++;
  return count;
}

export function addWorkMinutes(start: Date, minutes: number, p: Policy, timezone: string): Date {
  let left = minutes;
  let day = dateIn(timezone, start);
  for (let i = 0; i < 1500; i++, day = addDays(day, 1)) {
    if (!isWorkday(day, p)) continue;
    const from = Math.max(start.getTime(), instant(day, p.workStart, timezone).getTime());
    const room = (instant(day, p.workEnd, timezone).getTime() - from) / 60_000;
    if (room <= 0) continue;
    if (left <= room) return new Date(from + left * 60_000);
    left -= room;
  }
  return new Date(start.getTime() + minutes * 60_000);
}

export function slaDates(severity: Severity, raised: Date, p: Policy, timezone: string) {
  const s = p.sla[severity];
  const add = (m: number) => (s.clock ? new Date(raised.getTime() + m * 60_000) : addWorkMinutes(raised, m, p, timezone));
  return { ack: add(s.ack), resolve: add(s.resolve) };
}

export async function getPolicy(tx: Tx, tenantId: string): Promise<{ policy: Policy; timezone: string }> {
  const [row] = await tx.query<{ timezone: string; policy: unknown }>("select timezone, settings->'policy' as policy from tenant where id = $1", [tenantId]);
  const parsed = policySchema.safeParse(row.policy ?? {});
  return { policy: parsed.success ? parsed.data : policySchema.parse({}), timezone: row.timezone };
}
