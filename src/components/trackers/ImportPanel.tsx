"use client";

import { ReactNode, useId, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { normalizeHeader } from "@/lib/csv";
import { fieldTypes, guessType, TrackerField } from "@/lib/tracker";
import { api, RequestError } from "@/state/shared-sync";
import { Cell, guessHeader, MAX_ROWS, readFile, Sheet, Table, tableFrom } from "./import-file";
import { emptyDef, Links, newKey, Tracker } from "./shared";
import { plural, RowProblems } from "./ui";

export const typeLabels: Record<string, string> = { text: "Text", long: "Long text", number: "Number", currency: "Money", percent: "Percentage", date: "Date", choice: "Choice", yesno: "Yes or no", person: "Person", link: "Link to another tracker", formula: "Formula" };
const importTypes = fieldTypes.filter((t) => t !== "formula" && t !== "link");

type Problems = Array<{ row: number; errors: string[] }>;
type Plan = { include: boolean; name: string; type: TrackerField["type"] };

const valuesOf = (table: Table, at: number) => table.rows.map((r) => r[at] ?? null);
const choicesOf = (values: Cell[]) => [...new Map(values.map((v) => String(v ?? "").trim()).filter(Boolean).map((v) => [v.toLowerCase(), v])).values()];

function Preview({ table }: { table: Table }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
      <table className="min-w-full text-left text-xs">
        <caption className="sr-only">First rows of the file</caption>
        <thead className="bg-[var(--surface-2)]">
          <tr><th scope="col" className="px-2 py-1">Row</th>{table.columns.map((c) => <th key={c.at} scope="col" className="whitespace-nowrap px-2 py-1">{c.name}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.slice(0, 5).map((r, i) => (
            <tr key={table.numbers[i]} className="border-t border-[var(--line)]">
              <td className="px-2 py-1 text-[var(--ink-3)]">{table.numbers[i]}</td>
              {table.columns.map((c) => <td key={c.at} className="max-w-48 truncate px-2 py-1">{String(r[c.at] ?? "—")}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Choose a file, worksheet and header row. The rest of the import is drawn by `children`. */
function FilePicker({ children }: { children: (table: Table, sheet: Sheet, key: string, sheets: number) => ReactNode }) {
  const id = useId();
  const { busy, error, setError, run } = useSubmit();
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [file, setFile] = useState(0);
  const [at, setAt] = useState(0);
  const [header, setHeader] = useState(0);
  const pick = (list: Sheet[], index: number) => {
    setAt(index);
    setHeader(guessHeader(list[index].rows));
  };
  const sheet = sheets?.[at];
  const table = sheet ? tableFrom(sheet, header) : null;
  const tooMany = table && table.rows.length > MAX_ROWS;
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--ink-2)]">Excel (.xlsx) or CSV file, up to 10 MB and {MAX_ROWS.toLocaleString("en-GB")} rows</label>
        <input
          id={id} type="file" accept=".xlsx,.csv" className="input" disabled={busy}
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            setSheets(null);
            setError(null);
            if (chosen) void run(async () => {
              const list = await readFile(chosen);
              setSheets(list);
              setFile((n) => n + 1);
              pick(list, 0);
            });
          }}
        />
      </div>
      {busy ? <p role="status" className="text-sm text-[var(--ink-3)]">Reading the file...</p> : null}
      <FormError message={error} />
      {sheets && sheet && table ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {sheets.length > 1 ? (
              <SelectField label="Worksheet" value={at} onChange={(e) => pick(sheets, Number(e.target.value))} hint="Each worksheet is imported on its own.">
                {sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
              </SelectField>
            ) : null}
            <SelectField label="Header row" value={header} onChange={(e) => setHeader(Number(e.target.value))}>
              {sheet.rows.slice(0, 20).map((r, i) => <option key={i} value={i}>{`Row ${i + 1}: ${r.filter((c) => c !== null).join(", ").slice(0, 60) || "(empty)"}`}</option>)}
            </SelectField>
          </div>
          <p className="text-sm text-[var(--ink-2)]">
            {plural(table.rows.length, "row")} found.{table.empty ? ` ${plural(table.empty, "empty row")} left out.` : ""}
          </p>
          {tooMany ? <FormError message={`This has more than ${MAX_ROWS.toLocaleString("en-GB")} rows. Split the file and import it in parts.`} /> : null}
          {table.rows.length && !tooMany ? <><Preview table={table} />{children(table, sheet, `${file}-${at}-${header}`, sheets.length)}</> : null}
          {!table.rows.length ? <p className="text-sm text-[var(--ink-3)]">There is nothing under this header row.</p> : null}
        </>
      ) : null}
    </div>
  );
}

function NewColumns({ table, sheetName, onDone }: { table: Table; sheetName: string; onDone: (id: string, name: string) => void }) {
  const { busy, error, setError, run } = useSubmit();
  const [name, setName] = useState(sheetName.slice(0, 120));
  const [plan, setPlan] = useState<Plan[]>(() => table.columns.map((c, i) => ({ include: i < 100, name: c.name, type: guessType(valuesOf(table, c.at)).type })));
  const [keyAt, setKey] = useState(-1);
  const [problems, setProblems] = useState<Problems>([]);
  const [done, setDone] = useState(false);
  const set = (i: number, patch: Partial<Plan>) => setPlan(plan.map((p, n) => (n === i ? { ...p, ...patch } : p)));

  const submit = () =>
    run(async () => {
      setProblems([]);
      const keys: string[] = [];
      const chosen = plan.map((p, i) => ({ ...p, at: table.columns[i].at, i })).filter((p) => p.include);
      const fields: TrackerField[] = chosen.map((p) => {
        const key = newKey(p.name, keys);
        keys.push(key);
        const options = p.type === "choice" ? choicesOf(valuesOf(table, p.at)) : undefined;
        if (options && (options.length > 200 || options.some((o) => o.length > 100))) throw new Error(`"${p.name}" has too many or too long values for a choice column. Make it Text.`);
        return { key, label: p.name.trim(), type: p.type, ...(options ? { options } : {}) };
      });
      const keyField = keys[chosen.findIndex((p) => p.i === keyAt)] ?? null;
      const rows = table.rows.map((r) => Object.fromEntries(chosen.map((p, n) => [keys[n], r[p.at] ?? null])));
      try {
        const made = await api<{ id: string; created: number }>("/api/v1/trackers", "POST", { tracker: { ...emptyDef, name, fields, keyField }, rows });
        setDone(true);
        onDone(made.id, name);
      } catch (caught) {
        if (caught instanceof RequestError) setProblems(caught.problems ?? []);
        throw caught;
      }
    });

  if (done) return <p role="status" className="chip chip-good">Imported. Choose another worksheet to import it too.</p>;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setError(null); void submit(); }}>
      <Field label="Tracker name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">Columns: check each name and type</legend>
        {plan.map((p, i) => (
          <div key={table.columns[i].at} className="flex flex-wrap items-center gap-2">
            <input type="checkbox" aria-label={`Include ${p.name}`} checked={p.include} onChange={(e) => set(i, { include: e.target.checked })} />
            <input className="input min-w-0 flex-1 basis-40" aria-label={`Name of column ${i + 1}`} required={p.include} maxLength={100} pattern="[^\[\]]*" title="No square brackets" value={p.name} disabled={!p.include} onChange={(e) => set(i, { name: e.target.value })} />
            <select className="input basis-32 sm:!w-40" aria-label={`Type of ${p.name}`} value={p.type} disabled={!p.include} onChange={(e) => set(i, { type: e.target.value as Plan["type"] })}>
              {importTypes.map((t) => <option key={t} value={t}>{typeLabels[t]}</option>)}
            </select>
          </div>
        ))}
      </fieldset>
      <SelectField label="Column that identifies each row (optional)" hint="Later imports update the row with the same value instead of adding it again." value={keyAt} onChange={(e) => setKey(Number(e.target.value))}>
        <option value={-1}>None</option>
        {plan.map((p, i) => (p.include ? <option key={table.columns[i].at} value={i}>{p.name}</option> : null))}
      </SelectField>
      <RowProblems problems={problems} label={(n) => `File row ${table.numbers[n - 1]}`} />
      <FormError message={error} />
      <SubmitButton busy={busy} className="btn btn-primary">Import {plural(table.rows.length, "row")}</SubmitButton>
      <p className="text-xs text-[var(--ink-3)]">The tracker starts private to you. If any row has a problem, nothing is saved.</p>
    </form>
  );
}

export function ImportNewTracker({ onDone }: { onDone: (id: string) => void }) {
  const [made, setMade] = useState<Array<{ id: string; name: string }>>([]);
  return (
    <div className="space-y-4">
      {made.length ? (
        <div role="status" className="space-y-2 rounded-lg bg-[var(--good-soft)] px-3 py-2 text-sm">
          {made.map((m) => <p key={m.id}>Created &quot;{m.name}&quot;. <button type="button" className="underline" onClick={() => onDone(m.id)}>Open it</button></p>)}
        </div>
      ) : null}
      <FilePicker>
        {(table, sheet, key, sheets) => (
          <NewColumns
            key={key} table={table} sheetName={sheet.name}
            onDone={(id, name) => {
              // With one worksheet there is nothing else to offer, so open the tracker straight away.
              if (sheets === 1) onDone(id);
              else setMade((m) => [...m, { id, name }]);
            }}
          />
        )}
      </FilePicker>
    </div>
  );
}

function Mapping({ table, tracker, links, onDone }: { table: Table; tracker: Tracker; links: Links; onDone: (message: string) => void }) {
  const { busy, error, run } = useSubmit();
  const targets = tracker.fields.filter((f) => f.type !== "formula");
  const [map, setMap] = useState<string[]>(() => table.columns.map((c) => targets.find((f) => normalizeHeader(f.label) === normalizeHeader(c.name))?.key ?? ""));
  const [clearBlanks, setClear] = useState(false);
  const [problems, setProblems] = useState<Problems>([]);
  const used = map.filter(Boolean);
  const doubled = new Set(used).size !== used.length;
  const keyLabel = targets.find((f) => f.key === tracker.keyField)?.label;

  const submit = () =>
    run(async () => {
      setProblems([]);
      const rows = table.rows.map((r) => ({
        data: Object.fromEntries(
          table.columns.flatMap((c, i) => {
            const field = targets.find((f) => f.key === map[i]);
            const value = r[c.at] ?? null;
            if (!field || (!clearBlanks && String(value ?? "").trim() === "")) return [];
            const linked = field.linkTo ? links[field.key]?.find((l) => l.label.toLowerCase() === String(value).toLowerCase())?.id : undefined;
            return [[field.key, linked ?? value]];
          }),
        ),
      }));
      try {
        const result = await api<{ created: number; updated: number }>("/api/v1/trackers/rows", "POST", { trackerId: tracker.id, imported: true, rows });
        onDone(`${plural(result.created, "row")} added, ${result.updated.toLocaleString("en-GB")} updated.`);
      } catch (caught) {
        if (caught instanceof RequestError) setProblems(caught.problems ?? []);
        throw caught;
      }
    });

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <p className="text-sm text-[var(--ink-2)]">
        {keyLabel ? `Rows are matched by "${keyLabel}": a matching row is updated, any other is added.` : "No key column is set, so every row is added as a new one."} Columns missing from the file are left alone.
      </p>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Match file columns to tracker columns</legend>
        {table.columns.map((c, i) => (
          <SelectField key={c.at} label={`File column: ${c.name}`} value={map[i]} onChange={(e) => setMap(map.map((m, n) => (n === i ? e.target.value : m)))}>
            <option value="">Do not import</option>
            {targets.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </SelectField>
        ))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={clearBlanks} onChange={(e) => setClear(e.target.checked)} /> Blank cells clear the value already there
      </label>
      {doubled ? <FormError message="Two file columns point to the same tracker column." /> : null}
      <RowProblems problems={problems} label={(n) => `File row ${table.numbers[n - 1]}`} />
      <FormError message={error} />
      <SubmitButton busy={busy || doubled || !used.length} className="btn btn-primary">Import {plural(table.rows.length, "row")}</SubmitButton>
    </form>
  );
}

export function ImportRows({ tracker, links, onDone }: { tracker: Tracker; links: Links; onDone: (message: string) => void }) {
  return <FilePicker>{(table, _sheet, key) => <Mapping key={key} table={table} tracker={tracker} links={links} onDone={onDone} />}</FilePicker>;
}
