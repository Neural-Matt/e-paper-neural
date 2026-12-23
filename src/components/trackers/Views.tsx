"use client";

import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { api } from "@/state/shared-sync";
import { choiceFields, dateFields, isBlank, Links, show, titleOf, Tracker, TrackerRow } from "./shared";
import { plural } from "./ui";

interface Props { tracker: Tracker; rows: TrackerRow[]; links: Links; currency: string; onOpen: (row: TrackerRow) => void }
const CARDS = 100;

export function BoardView({ tracker, rows, links, currency, onOpen, canEdit, onChanged }: Props & { canEdit: boolean; onChanged: () => Promise<void> }) {
  const choices = choiceFields(tracker.fields);
  const [key, setKey] = useState(choices[0].key);
  const [dragged, setDragged] = useState<string | null>(null);
  const { busy, error, run } = useSubmit();
  const field = choices.find((f) => f.key === key) ?? choices[0];
  const columns = [...(field.options ?? []), ""];
  const details = tracker.fields.filter((f) => f.key !== tracker.fields[0].key && f.key !== field.key).slice(0, 2);
  const move = (row: TrackerRow, value: string) => {
    if (busy || (row.data[field.key] ?? "") === value) return;
    void run(async () => {
      await api("/api/v1/trackers/rows", "POST", { trackerId: tracker.id, rows: [{ id: row.id, version: row.version, data: { [field.key]: value } }] });
      await onChanged();
    });
  };
  return (
    <div className="space-y-3">
      {choices.length > 1 ? <div className="max-w-xs"><SelectField label="Group by" value={field.key} onChange={(e) => setKey(e.target.value)}>{choices.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField></div> : null}
      <FormError message={error} />
      <div className="flex gap-3 overflow-x-auto pb-2">
        {columns.map((column) => {
          const cards = rows.filter((r) => String(r.data[field.key] ?? "") === column);
          if (!column && !cards.length) return null;
          return (
            <section
              key={column} className="w-64 shrink-0 space-y-2 rounded-2xl bg-[#eceef2] p-2"
              onDragOver={canEdit ? (e) => e.preventDefault() : undefined}
              onDrop={canEdit ? () => { const row = rows.find((r) => r.id === dragged); if (row) move(row, column); } : undefined}
            >
              <h3 className="px-1 text-sm font-semibold">{column || "No value"} ({cards.length})</h3>
              {cards.slice(0, CARDS).map((r) => (
                <article key={r.id} className="card space-y-1 p-3 text-sm" draggable={canEdit && !busy} onDragStart={() => setDragged(r.id)}>
                  <button type="button" className="break-words text-left font-medium hover:underline" onClick={() => onOpen(r)}>{titleOf(tracker.fields, r.data, currency, links)}</button>
                  {details.map((f) => <p key={f.key} className="truncate text-xs text-[var(--ink-3)]">{f.label}: {show(f, r.data[f.key], currency, links)}</p>)}
                  {canEdit ? (
                    <select className="input !py-1 text-xs" aria-label={`Move ${titleOf(tracker.fields, r.data, currency, links)}`} value={column} disabled={busy} onChange={(e) => move(r, e.target.value)}>
                      {columns.map((c) => <option key={c} value={c}>{c || "No value"}</option>)}
                    </select>
                  ) : null}
                </article>
              ))}
              {cards.length > CARDS ? <p className="px-1 text-xs text-[var(--ink-3)]">{cards.length - CARDS} more. Filter to see them.</p> : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export function CalendarView({ tracker, rows, links, currency, onOpen, today }: Props & { today: string }) {
  const dates = dateFields(tracker.fields);
  const [key, setKey] = useState(dates[0].key);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState<string | null>(null);
  const field = dates.find((f) => f.key === key) ?? dates[0];
  const [y, m] = month.split("-").map(Number);
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDay = new Map<string, TrackerRow[]>();
  let undated = 0;
  for (const r of rows) {
    const v = r.data[field.key];
    if (isBlank(v)) undated++;
    else byDay.set(String(v), [...(byDay.get(String(v)) ?? []), r]);
  }
  const title = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const item = (r: TrackerRow) => <button key={r.id} type="button" className="block w-full truncate rounded bg-[var(--accent-soft)] px-1 text-left text-xs hover:underline" onClick={() => onOpen(r)}>{titleOf(tracker.fields, r.data, currency, links)}</button>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        {dates.length > 1 ? <SelectField label="Date column" value={field.key} onChange={(e) => setKey(e.target.value)}>{dates.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField> : null}
        <button type="button" className="btn" onClick={() => { setMonth(shiftMonth(month, -1)); setDay(null); }}>Previous</button>
        <h3 className="min-w-36 self-center text-center font-semibold" aria-live="polite">{title}</h3>
        <button type="button" className="btn" onClick={() => { setMonth(shiftMonth(month, 1)); setDay(null); }}>Next</button>
      </div>
      {undated ? <p className="text-sm text-[var(--ink-3)]">{plural(undated, "row")} with no {field.label.toLowerCase()} not shown.</p> : null}
      <div className="card overflow-x-auto">
        <div className="grid min-w-[640px] grid-cols-7 text-xs">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="border-b border-[var(--line)] px-2 py-1 font-semibold">{d}</div>)}
          {Array.from({ length: offset }, (_, i) => <div key={`blank${i}`} />)}
          {Array.from({ length }, (_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, "0")}`;
            const list = byDay.get(date) ?? [];
            return (
              <div key={date} className="min-h-24 min-w-0 space-y-1 border-b border-r border-[var(--line)] p-1">
                <p className={date === today ? "font-bold text-[var(--accent)]" : "text-[var(--ink-3)]"}>{i + 1}{date === today ? " (today)" : ""}</p>
                {list.slice(0, 3).map(item)}
                {list.length > 3 ? <button type="button" className="underline" onClick={() => setDay(date)}>{list.length - 3} more</button> : null}
              </div>
            );
          })}
        </div>
      </div>
      {day ? (
        <div className="card card-pad space-y-1">
          <h4 className="text-sm font-semibold">{formatDay(day)}</h4>
          {(byDay.get(day) ?? []).slice(0, 200).map(item)}
        </div>
      ) : null}
    </div>
  );
}

const stamp = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : null);

export function TimelineView({ tracker, rows, links, currency, onOpen }: Props) {
  const dates = dateFields(tracker.fields);
  const [startKey, setStart] = useState(dates[0].key);
  const [endKey, setEnd] = useState(dates[1]?.key ?? "");
  const items = rows
    .map((r) => {
      const a = stamp(r.data[startKey]), b = stamp(r.data[endKey]) ?? a;
      return a === null || b === null ? null : { r, a: Math.min(a, b), b: Math.max(a, b) };
    })
    .filter((x): x is { r: TrackerRow; a: number; b: number } => x !== null)
    .sort((x, y) => x.a - y.a);
  const shown = items.slice(0, 200);
  const from = Math.min(...shown.map((i) => i.a)), to = Math.max(...shown.map((i) => i.b)) + 86_400_000;
  const day = (t: number) => formatDay(new Date(t).toISOString());
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <SelectField label="Starts" value={startKey} onChange={(e) => setStart(e.target.value)}>{dates.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField>
        <SelectField label="Ends" value={endKey} onChange={(e) => setEnd(e.target.value)}><option value="">Same day</option>{dates.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField>
      </div>
      {rows.length > items.length ? <p className="text-sm text-[var(--ink-3)]">{plural(rows.length - items.length, "row")} with no start date not shown.</p> : null}
      {items.length > shown.length ? <p className="text-sm text-[var(--ink-3)]">Showing the earliest 200. Filter to see others.</p> : null}
      {shown.length ? (
        <div className="card overflow-x-auto p-3">
          <div className="min-w-[640px] space-y-1">
            <p className="flex justify-between pl-48 text-xs text-[var(--ink-3)]"><span>{day(from)}</span><span>{day(to - 86_400_000)}</span></p>
            {shown.map(({ r, a, b }) => (
              <div key={r.id} className="flex items-center text-xs">
                <button type="button" className="w-48 shrink-0 truncate pr-2 text-left hover:underline" onClick={() => onOpen(r)}>{titleOf(tracker.fields, r.data, currency, links)}</button>
                <div className="relative h-4 flex-1 rounded bg-[var(--surface-2)]">
                  <div role="img" aria-label={`${day(a)} to ${day(b)}`} title={`${day(a)} to ${day(b)}`} className="absolute h-4 rounded bg-[var(--series-1)]" style={{ left: `${((a - from) / (to - from)) * 100}%`, width: `${Math.max(0.6, ((b + 86_400_000 - a) / (to - from)) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="card card-pad text-sm text-[var(--ink-3)]">No rows have a start date.</p>
      )}
    </div>
  );
}
