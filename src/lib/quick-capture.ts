import { ActionItem, DemoDataBundle } from "@/data/types";

export type CaptureKind = "action" | "decision" | "metric" | "question";

export interface CaptureResult {
  kind: CaptureKind;
  title: string;
  owner?: string;
  department?: string;
  dueDate?: string;
  priority: ActionItem["priority"];
  metric?: { collection: "kpis" | "operationMetrics"; id: string; label: string; value: number };
  /** Human-readable chips describing what was understood. */
  understood: string[];
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function plusDays(days: number, from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return d;
}

export function people(data: DemoDataBundle, currentUser: string) {
  const names = new Map<string, string>(); // full name -> department
  data.users.forEach((u) => names.set(u.name, u.department));
  data.departments.forEach((d) => !d.owner || names.has(d.owner) || names.set(d.owner, d.name));
  if (currentUser && !names.has(currentUser)) names.set(currentUser, "Executive Office");
  return names;
}

/** Finds a date phrase, returns the date and the phrase so it can be removed from the title. */
function parseDue(text: string): { date: string; phrase: string } | null {
  const t = text.toLowerCase();
  const patterns: Array<[RegExp, (m: RegExpMatchArray) => Date | null]> = [
    [/\b(?:by |on |due )?(\d{4}-\d{2}-\d{2})\b/, (m) => new Date(`${m[1]}T00:00:00`)],
    [/\b(?:by |due )?(?:today|tonight|eod|end of day)\b/, () => new Date()],
    [/\b(?:by |due )?tomorrow\b/, () => plusDays(1)],
    [/\b(?:by |due )?(?:end of (?:the )?week|this week|eow)\b/, () => plusDays((5 - new Date().getDay() + 7) % 7 || 7)],
    [/\b(?:by |due )?next week\b/, () => plusDays(7)],
    [/\b(?:by |due )?(?:end of (?:the )?month|eom)\b/, () => new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)],
    [/\bin (\d{1,2}) days?\b/, (m) => plusDays(Number(m[1]))],
    [/\bin (\d{1,2}) weeks?\b/, (m) => plusDays(Number(m[1]) * 7)],
    [
      /\b(?:by |on |due |next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/,
      (m) => {
        const idx = WEEKDAYS.findIndex((day) => day.startsWith(m[1].slice(0, 3)));
        const delta = (idx - new Date().getDay() + 7) % 7 || 7;
        return plusDays(delta);
      },
    ],
    [
      /\b(?:by |on |due )?(\d{1,2})(?:st|nd|rd|th)? (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/,
      (m) => nextDate(Number(m[1]), MONTHS.indexOf(m[2])),
    ],
    [
      /\b(?:by |on |due )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b/,
      (m) => nextDate(Number(m[2]), MONTHS.indexOf(m[1])),
    ],
  ];
  for (const [regex, toDate] of patterns) {
    const match = t.match(regex);
    if (match) {
      const date = toDate(match);
      if (date && !Number.isNaN(date.getTime())) return { date: iso(date), phrase: match[0] };
    }
  }
  return null;
}

function nextDate(day: number, month: number) {
  const now = new Date();
  const candidate = new Date(now.getFullYear(), month, day);
  if (candidate.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
    candidate.setFullYear(now.getFullYear() + 1);
  }
  return candidate;
}

function parsePriority(text: string): { priority: ActionItem["priority"]; phrase: string } | null {
  const t = text.toLowerCase();
  const table: Array<[RegExp, ActionItem["priority"]]> = [
    [/,?\s*\b(urgent(?:ly)?|asap|critical(?: priority)?|p0|top priority)\b/, "Critical"],
    [/,?\s*\b(high priority|important|high|p1)\b/, "High"],
    [/,?\s*\b(low priority|low|whenever|p3)\b/, "Low"],
    [/,?\s*\b(medium priority|normal priority|p2)\b/, "Medium"],
  ];
  for (const [regex, priority] of table) {
    const match = t.match(regex);
    if (match) return { priority, phrase: match[0] };
  }
  return null;
}

function removePhrase(text: string, phrase?: string) {
  if (!phrase) return text;
  const idx = text.toLowerCase().indexOf(phrase.toLowerCase());
  return idx < 0 ? text : `${text.slice(0, idx)} ${text.slice(idx + phrase.length)}`;
}

function tidy(text: string) {
  const cleaned = text
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;!])/g, "$1")
    .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "")
    .trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function parseNumber(raw: string, suffix?: string) {
  let value = Number(raw.replace(/,/g, ""));
  const s = (suffix ?? "").toLowerCase();
  if (s === "k") value *= 1000;
  if (s === "m") value *= 1000000;
  return value;
}

/** Match a metric by the words of its label, e.g. "sla" -> "SLA Attainment", "escalations" -> "Open Escalations". */
function findMetric(text: string, data: DemoDataBundle) {
  const t = text.toLowerCase();
  const candidates = [
    ...data.operationMetrics.map((m) => ({ collection: "operationMetrics" as const, id: m.id, label: m.label })),
    ...data.kpis.map((k) => ({ collection: "kpis" as const, id: k.id, label: k.label })),
  ];
  let best: (typeof candidates)[number] | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const words = candidate.label.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const score = words.filter((w) => t.includes(w.replace(/s$/, ""))).length / Math.max(words.length, 1);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return bestScore >= 0.5 ? best : null;
}

export function parseCapture(input: string, data: DemoDataBundle, currentUser: string): CaptureResult {
  const text = input.trim();
  const lower = text.toLowerCase();
  const understood: string[] = [];

  if (/\?$/.test(text) || /^(what|which|who|why|how|when|where|show|list|is|are|do|does|can|summari[sz]e|explain)\b/i.test(text)) {
    return { kind: "question", title: text, priority: "Medium", understood: ["Question for Titan"] };
  }

  const metricMatch = lower.match(/\b(?:is now|now at|now|is|=|to|at|hit|reached)\s*k?([\d][\d,]*(?:\.\d+)?)\s*(%|k|m)?\b/);
  if (metricMatch) {
    const metric = findMetric(lower, data);
    if (metric) {
      const value = parseNumber(metricMatch[1], metricMatch[2]);
      return {
        kind: "metric",
        title: `${metric.label} -> ${metricMatch[1]}${metricMatch[2] ?? ""}`,
        priority: "Medium",
        metric: { ...metric, value },
        understood: [`Update ${metric.label}`, `New value ${metricMatch[1]}${metricMatch[2] ?? ""}`],
      };
    }
  }

  let working = text;
  let kind: CaptureKind = "action";
  const decisionMatch = working.match(/^(?:decision|decide(?: on| whether)?|need (?:a )?decision(?: on)?|approve|approval(?: for| needed for)?)[:\s-]+/i);
  if (decisionMatch) {
    kind = "decision";
    if (!/^approve/i.test(decisionMatch[0])) working = working.slice(decisionMatch[0].length);
  }

  // Owner: "Peter to ...", "ask Ruth to ...", "@mwaka", "for Tendai", "me"
  const directory = people(data, currentUser);
  let owner: string | undefined;
  for (const name of directory.keys()) {
    const first = name.split(" ")[0];
    const alternatives = [name, first].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const lead = new RegExp(`^(?:ask |get |have |tell )?@?(${alternatives})\\b\\s*(?:to|will|should|must|needs to|:|-)?\\s*`, "i");
    const anywhere = new RegExp(`\\s*(?:\\b(?:for|owner|assign(?:ed)? to|with)\\s+)?@?\\b(${alternatives})\\b`, "i");
    const leadMatch = working.match(lead);
    if (leadMatch) {
      owner = name;
      working = working.slice(leadMatch[0].length);
      break;
    }
    const anyMatch = working.match(anywhere);
    if (anyMatch) {
      owner = name;
      working = working.replace(anyMatch[0], " ");
      break;
    }
  }
  if (!owner && /\b(me|myself|i'll|i will)\b/i.test(working)) {
    owner = currentUser;
    working = working.replace(/\b(for me|me to|i'll|i will)\b/i, " ");
  }

  const due = parseDue(working);
  if (due) working = removePhrase(working, due.phrase);
  const pri = parsePriority(working);
  if (pri) working = removePhrase(working, pri.phrase);

  const department =
    data.departments.find((d) => new RegExp(`\\b${d.name}\\b`, "i").test(text))?.name ??
    (owner ? directory.get(owner) : undefined);

  let priority: ActionItem["priority"] = pri?.priority ?? "Medium";
  if (!pri && due) {
    const days = (new Date(`${due.date}T00:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000;
    if (days <= 1) priority = "High";
  }

  const title = tidy(working) || text;
  understood.push(kind === "decision" ? "New decision" : "New action");
  if (owner) understood.push(`Owner: ${owner}`);
  if (due) understood.push(`Due: ${new Date(`${due.date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`);
  understood.push(`Priority: ${priority}`);
  if (department) understood.push(department);

  return { kind, title, owner, department, dueDate: due?.date, priority, understood };
}
