import "server-only";
import { z } from "zod";
import { FileRow, sheetNames, type KpiFile } from "@/lib/kpi-file";
import { cleanValue } from "@/lib/tracker";
import { linkDepartmentIn, saveUnitIn } from "./admin";
import type { Database, Tx } from "./db";
import { Kpi, kpiSchema, periodOf, saveKpiIn, storeReading, writes } from "./kpis";
import { can } from "./permissions";
import { inScope } from "./records";
import { Actor, AppError, requireCapability, withTenant } from "./tenancy";
import { today } from "./trackers";

const cell = z.union([z.string().max(5000, "One cell is too long."), z.number(), z.boolean()]).nullable().optional();
const rows = (max: number, keys: string[]) => z.array(z.object({ row: z.number().int().positive(), ...Object.fromEntries(keys.map((k) => [k, cell])) })).max(max, `This sheet can hold at most ${max.toLocaleString("en-GB")} rows.`).default([]).transform((list) => list as unknown as FileRow[]);
export const kpiImportSchema = z.object({
  preview: z.boolean(),
  departments: rows(500, ["name", "others", "parent", "head", "headEmail"]),
  kpis: rows(1000, ["name", "department", "unit", "direction", "frequency", "target", "amber", "owner", "ownerEmail", "definition", "formula", "source"]),
  figures: rows(5000, ["name", "department", "date", "value", "note"]),
});

type Change = "added" | "changed" | "same";
type Kind = keyof KpiFile;
export interface KpiImport { counts: Record<Kind, Record<Change, number>>; kpis: Array<{ name: string; department: string; change: Change }>; problems: Array<{ sheet: string; row: number; text: string }>; notes: Array<{ sheet: string; row: number; text: string }> }
interface Unit { id: string; name: string; type: string; parent_id: string | null; head_id: string | null }

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const plain = (v: string) => v.toLowerCase().replace(/\s+/g, " ").trim();
function read<T>(label: string, type: "number" | "date", v: unknown) {
  const { value, error } = cleanValue({ key: "v", label, type, required: true }, v);
  if (error) throw new AppError(400, error);
  return value as T;
}
const readNumber = (label: string, v: unknown) => read<number>(label, "number", v);
class Preview extends Error {}

/** Adds departments, KPIs and past figures from one file. Rows with problems are left out and listed. With `preview`, everything is worked out and then undone. */
export async function importKpis(db: Database, actor: Actor, input: z.infer<typeof kpiImportSchema>): Promise<KpiImport> {
  requireCapability(actor, "data.import");
  if (writes(actor) === "none") throw new AppError(403, "You cannot manage KPIs.", "forbidden");
  const none = () => ({ added: 0, changed: 0, same: 0 }), out: KpiImport = { counts: { departments: none(), kpis: none(), figures: none() }, kpis: [], problems: [], notes: [] };
  const note = (kind: Kind, row: number, message: string) => void out.notes.push({ sheet: sheetNames[kind], row, text: message });
  try {
    await withTenant(db, actor, async (tx) => {
      /** One bad row must not spoil the rest, so each is undone on its own. */
      const each = async (kind: Kind, row: number, work: () => Promise<Change>) => {
        await tx.query("savepoint one_row");
        try {
          out.counts[kind][await work()]++;
          await tx.query("release savepoint one_row");
          return true;
        } catch (error) {
          if (!(error instanceof AppError) && !(error instanceof z.ZodError)) throw error;
          await tx.query("rollback to savepoint one_row");
          out.problems.push({ sheet: sheetNames[kind], row, text: error instanceof AppError ? error.message : error.issues[0].message });
          return false;
        }
      };
      const members = await tx.query<{ id: string; name: string; email: string }>("select id, display_name as name, email from membership where status = 'active'");
      const person = (name: unknown, email: unknown) => (text(email) ? members.find((m) => plain(m.email) === plain(text(email))) : members.find((m) => plain(m.name) === plain(text(name))))?.id;
      const unitOf = async (name: string) => (await tx.query<Unit>("select id, name, type, parent_id, head_id from org_unit where name = official_department($1, $2)", [actor.tenantId, name]))[0] as Unit | undefined;

      await importDepartments(tx, actor, input.departments, { each, note, person, unitOf });

      const known = new Map<string, Promise<string | undefined>>();
      const department = async (value: unknown) => {
        const key = plain(text(value));
        if (!key) throw new AppError(400, "Choose a department.");
        if (!known.has(key)) known.set(key, unitOf(text(value)).then((u) => u?.name));
        const name = await known.get(key);
        if (!name) throw new AppError(400, `There is no department called "${text(value).slice(0, 80)}". Add it to the Departments sheet first.`);
        return name;
      };
      const keyOf = (name: string, dept: string | null) => `${name.toLowerCase()}|${dept ?? ""}`, seen = new Map<string, number>();
      const current = async () => tx.query<Kpi>("select * from kpi where active");
      const before = new Map((await current()).map((k) => [keyOf(k.name, k.department), k]));

      for (const r of input.kpis) {
        await each("kpis", r.row, async () => {
          const name = text(r.name);
          if (!name) throw new AppError(400, "Add the KPI name.");
          const dept = await department(r.department), key = keyOf(name, dept), first = seen.get(key);
          if (first) throw new AppError(400, `Already listed on row ${first}.`);
          seen.set(key, r.row);
          const old = before.get(key), direction = { higher: "higher", lower: "lower" }[plain(text(r.direction))], frequency = { daily: "daily", weekly: "weekly", monthly: "monthly", quarterly: "quarterly", annual: "annual", annually: "annual", yearly: "annual" }[plain(text(r.frequency))];
          if (!direction) throw new AppError(400, "Better when: choose Higher or Lower.");
          if (!frequency) throw new AppError(400, "How often: choose Daily, Weekly, Monthly, Quarterly or Annual.");
          const target = readNumber("Target", r.target), amber = readNumber("Amber limit", r.amber), unit = text(r.unit) || old?.unit || "";
          const given = text(r.ownerEmail) || text(r.owner), owner = given ? person(r.owner, r.ownerEmail) : undefined;
          if (given && !owner) note("kpis", r.row, `"${given.slice(0, 80)}" has no active Titan account, so ${old?.owner_id ? "the owner stays as it is" : "this KPI has no owner yet"}.`);
          if (unit === "%" && target !== 0 && Math.abs(target) <= 1) note("kpis", r.row, `The target is ${target}%. For ${target * 100}%, type ${target * 100}.`);
          const next = kpiSchema.parse({
            name: old?.name ?? name, department: dept, unit, direction, frequency, target, amber, ownerId: owner ?? old?.owner_id ?? null, definition: text(r.definition) || old?.definition, formula: text(r.formula) || old?.formula, source: text(r.source) || old?.source,
            ...(old ? { id: old.id, version: old.version, validatorId: old.validator_id, weight: old.weight, trackerId: old.tracker_id, trackerMeasure: old.tracker_measure } : {}),
          });
          const same = old && old.unit === next.unit && old.direction === direction && old.frequency === frequency && old.target === target && old.amber === amber && old.owner_id === next.ownerId && old.definition === next.definition && old.formula === next.formula && old.source === next.source;
          // Stored figures belong to periods of the old length and would no longer line up.
          if (old && old.frequency !== frequency && (await tx.query("select 1 from kpi_reading where kpi_id = $1 limit 1", [old.id])).length) throw new AppError(400, `This KPI already has ${old.frequency} figures. Retire it and add a new one to measure it differently.`);
          if (!same) await saveKpiIn(tx, actor, next);
          const change: Change = !old ? "added" : same ? "same" : "changed";
          out.kpis.push({ name: next.name, department: dept, change });
          return change;
        });
      }

      const all = await current(), day = await today(tx), taken = new Map<string, number>();
      const stored = new Map((await tx.query<{ kpi_id: string; period: string; value: number; note: string; evidence: string }>("select kpi_id, period, value, note, evidence from kpi_reading")).map((s) => [`${s.kpi_id}|${s.period}`, s]));
      for (const r of input.figures) {
        await each("figures", r.row, async () => {
          const name = plain(text(r.name));
          if (!name) throw new AppError(400, "Choose the KPI.");
          const dept = text(r.department) ? await department(r.department) : null, matches = all.filter((k) => plain(k.name) === name && (!dept || k.department === dept));
          if (matches.length > 1) throw new AppError(400, "More than one department has this KPI. Choose the department.");
          const [k] = matches;
          if (!k || (k.owner_id !== actor.membershipId && !inScope(actor, writes(actor), k))) throw new AppError(400, "This KPI is not in Titan or in the rows that can be added from the KPIs sheet.");
          if (k.tracker_id) throw new AppError(400, "This KPI follows a tracker, so its figures come from there.");
          const date = read<string>("Date", "date", r.date), value = readNumber("Figure", r.value);
          if (date > day) throw new AppError(400, "The date is in the future.");
          const period = periodOf(date, k.frequency), key = `${k.id}|${period}`, first = taken.get(key);
          if (first) throw new AppError(400, `Row ${first} already has a figure for the same period.`);
          taken.set(key, r.row);
          const old = stored.get(key), words = text(r.note).slice(0, 2000) || old?.note || "";
          if (old && old.value === value && old.note === words) return "same";
          // Old results are history, so nobody is alerted about them.
          await storeReading(tx, actor.tenantId, k, period, value, "manual", actor.membershipId, words, old?.value === value ? old.evidence : "", false);
          return old ? "changed" : "added";
        });
      }
      if (input.preview) throw new Preview();
    });
  } catch (error) {
    if (!(error instanceof Preview)) throw error;
  }
  return out;
}

interface Tools { each: (kind: Kind, row: number, work: () => Promise<Change>) => Promise<boolean>; note: (kind: Kind, row: number, message: string) => void; person: (name: unknown, email: unknown) => string | undefined; unitOf: (name: string) => Promise<Unit | undefined> }
async function importDepartments(tx: Tx, actor: Actor, list: FileRow[], { each, note, person, unitOf }: Tools) {
  const manage = can(actor.permissions, "tenant.manage"), seen = new Map<string, number>();
  const [root] = await tx.query<Unit>("select id, name, type, parent_id, head_id from org_unit where type = 'group' and parent_id is null");
  // A department goes in after the one it sits inside, whatever the order in the file.
  const waiting = [...list], ordered: typeof waiting = [];
  while (waiting.length) {
    const next = waiting.findIndex((r) => !text(r.parent) || !waiting.some((o) => o !== r && plain(text(o.name)) === plain(text(r.parent))));
    ordered.push(...waiting.splice(Math.max(0, next), 1));
  }
  for (const r of ordered) {
    await each("departments", r.row, async () => {
      const name = text(r.name).replace(/\s+/g, " ");
      if (!name) throw new AppError(400, "Add the department name.");
      if (name.length > 100) throw new AppError(400, "The department name is longer than 100 characters.");
      const first = seen.get(plain(name));
      if (first) throw new AppError(400, `Already listed on row ${first}.`);
      seen.set(plain(name), r.row);
      const old = await unitOf(name);
      if (!manage) {
        if (!old) throw new AppError(403, "Only an administrator can add a department.");
        return "same";
      }
      if (old?.type === "group") throw new AppError(400, "This is the organisation's own name. Use a department name.");
      const parent = text(r.parent) ? await unitOf(text(r.parent)) : undefined;
      if (text(r.parent) && !parent) throw new AppError(400, `"${text(r.parent).slice(0, 80)}" is not a department in Titan or in this file.`);
      const given = text(r.headEmail) || text(r.head), head = given ? person(r.head, r.headEmail) : undefined;
      if (given && !head) note("departments", r.row, `"${given.slice(0, 80)}" has no active Titan account, so ${old?.head_id ? "the head stays as it is" : "there is no head yet"}.`);
      const next = { parentId: parent?.id ?? old?.parent_id ?? root.id, headId: head ?? old?.head_id ?? null };
      let changed = !old || next.parentId !== old.parent_id || next.headId !== old.head_id;
      const id = changed ? (await saveUnitIn(tx, actor, { id: old?.id, name: old?.name ?? name, type: (old?.type as "department") ?? "department", ...next })).id : old!.id;
      for (const other of new Set(text(r.others).split(/[,;\n]/).map((o) => o.replace(/\s+/g, " ").trim()).filter(Boolean))) {
        const holder = await unitOf(other);
        if (holder?.id === id) continue;
        if (holder || list.some((o) => plain(text(o.name)) === plain(other))) {
          note("departments", r.row, `"${other.slice(0, 80)}" already belongs to ${holder?.name ?? "another department in this file"}, so it was not added here.`);
          continue;
        }
        await linkDepartmentIn(tx, actor, { name: other.slice(0, 200), unitId: id });
        changed = true;
      }
      return !old ? "added" : changed ? "changed" : "same";
    });
  }
}
