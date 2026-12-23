"use client";

import Link from "next/link";
import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { matches, Filter } from "@/lib/tracker";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Dashboard } from "./Dashboard";
import { Design } from "./Design";
import { useExport } from "@/components/data/use-export";
import { exportCsv, exportExcel } from "./export";
import { ImportRows } from "./ImportPanel";
import { RowDrawer } from "./RowDrawer";
import { choiceFields, dateFields, levelLabels, show, TrackerData, TrackerRow } from "./shared";
import { TableView } from "./TableView";
import { FilterList, Notice, plural, readyFilters, todayIn } from "./ui";
import { BoardView, CalendarView, TimelineView } from "./Views";

type View = "table" | "board" | "calendar" | "timeline" | "dashboard";

export function TrackerScreen({ id, shared, startInDesign }: { id: string; shared: WorkspacePayload; startInDesign: boolean }) {
  const exporter = useExport();
  const { data, error, reload } = useLoad<TrackerData>(`/api/v1/trackers?id=${encodeURIComponent(id)}`);
  const [view, setView] = useState<View>("table");
  const [panel, setPanel] = useState<"design" | "import" | null>(startInDesign ? "design" : null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filter[]>([]);
  const [open, setOpen] = useState<{ row: TrackerRow | null; initial?: Record<string, string> } | null>(null);
  const [deleted, setDeleted] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [printing, setPrinting] = useState(false);
  const action = useSubmit();

  const back = <Link href="/trackers" className="btn btn-sm no-print">All trackers</Link>;
  if (!data) return <div className="space-y-4">{back}<LoadState error={error} retry={() => void reload()} /></div>;

  const { tracker, rows, links } = data;
  const currency = shared.tenant.currency;
  const canEdit = tracker.level !== "view" && !tracker.archived;
  const manages = tracker.level === "manage";
  const mayExport = manages || shared.member.permissions.capabilities.includes("data.export");
  const mayImport = canEdit && shared.member.permissions.capabilities.includes("data.import");
  const people = shared.members.map((m) => m.name);
  const fields = tracker.fields;

  const words = search.trim().toLowerCase();
  const active = readyFilters(filters).filter((f) => fields.some((x) => x.key === f.field));
  const filtered = rows.filter((r) => matches(r.data, active) && (!words || fields.some((f) => show(f, r.data[f.key], currency, links).toLowerCase().includes(words))));

  const views: Array<[View, string]> = [["table", "Table"]];
  if (choiceFields(fields).length) views.push(["board", "Board"]);
  if (dateFields(fields).length) views.push(["calendar", "Calendar"], ["timeline", "Timeline"]);
  if (tracker.widgets.length) views.push(["dashboard", "Dashboard"]);
  const current = views.some(([v]) => v === view) ? view : "table";

  const remove = async (ids: string[]) => {
    await api("/api/v1/trackers/rows", "DELETE", { trackerId: tracker.id, ids });
    setDeleted(ids);
    await reload();
  };
  const openRow = (row: TrackerRow) => setOpen({ row });
  const print = () => {
    setPrinting(true);
    window.addEventListener("afterprint", () => setPrinting(false), { once: true });
    // Gives the full table a moment to be drawn before the print dialog reads the page.
    window.setTimeout(() => window.print(), 100);
  };
  const viewProps = { tracker, rows: filtered, links, currency, onOpen: openRow };

  return (
    <div className="space-y-4">
      <div className="no-print">{back}</div>
      <PageHeader
        title={tracker.name}
        description={tracker.description || undefined}
        actions={
          panel ? null : (
            <>
              <span className="chip">{levelLabels[tracker.level]}</span>
              {canEdit ? <button type="button" className="btn btn-primary" onClick={() => setOpen({ row: null })}>Add row</button> : null}
              {mayImport ? <button type="button" className="btn" onClick={() => setPanel("import")}>Import into this tracker</button> : null}
              {manages ? <button type="button" className="btn" onClick={() => setPanel("design")}>Design</button> : null}
              {mayExport ? (
                <>
                  <button type="button" className="btn" disabled={action.busy} onClick={() => void action.run(() => exporter.run({ name: tracker.name, rows: filtered.length, trackerId: tracker.id }, () => exportExcel(tracker.name, fields, filtered, links)))}>Export to Excel</button>
                  <button type="button" className="btn" onClick={() => void exporter.run({ name: tracker.name, rows: filtered.length, trackerId: tracker.id }, () => exportCsv(tracker.name, fields, filtered, links))}>Export CSV</button>
                  <button type="button" className="btn" onClick={print}>Print or save as PDF</button>
                </>
              ) : null}
            </>
          )
        }
      />
      {tracker.archived ? <Notice>This tracker is archived, so its rows cannot be changed.</Notice> : null}
      <FormError message={error ?? action.error} />
      {message ? <p role="status" className="rounded-lg bg-[var(--good-soft)] px-3 py-2 text-sm">{message}</p> : null}
      {deleted.length ? (
        <div role="status" className="no-print flex flex-wrap items-center gap-3 rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm">
          {plural(deleted.length, "row")} deleted.
          <button
            type="button" className="btn btn-sm" disabled={action.busy}
            onClick={() => void action.run(async () => {
              await api("/api/v1/trackers/rows", "DELETE", { trackerId: tracker.id, ids: deleted, restore: true });
              setDeleted([]);
              await reload();
            })}
          >Undo</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDeleted([])}>Dismiss</button>
        </div>
      ) : null}

      {panel === "design" && manages ? (
        <Design key={tracker.version} data={data} shared={shared} reload={reload} onClose={() => setPanel(null)} />
      ) : panel === "import" ? (
        <section className="card card-pad space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Import into this tracker</h3>
            <button type="button" className="btn btn-sm" onClick={() => setPanel(null)}>Close</button>
          </div>
          <ImportRows tracker={tracker} links={links} onDone={(text) => { setMessage(text); setPanel(null); void reload(); }} />
        </section>
      ) : (
        <>
          <div className="no-print space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="seg flex-wrap" role="group" aria-label="View">
                {views.map(([v, label]) => <button key={v} type="button" aria-pressed={current === v} data-active={current === v} onClick={() => setView(v)}>{label}</button>)}
              </div>
              <input type="search" className="input min-w-0 max-w-xs flex-1" aria-label="Search rows" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
              <span className="text-sm text-[var(--ink-3)]" role="status">{filtered.length === rows.length ? plural(rows.length, "row") : `${filtered.length.toLocaleString("en-GB")} of ${plural(rows.length, "row")}`}</span>
            </div>
            <FilterList fields={fields} filters={filters} onChange={setFilters} />
          </div>
          <div className={printing ? "no-print" : undefined}>
            {current === "table" ? <TableView tracker={tracker} rows={filtered} links={links} people={people} currency={currency} canEdit={canEdit} onOpen={openRow} onNew={(initial) => setOpen({ row: null, initial })} onChanged={reload} onDelete={remove} /> : null}
            {current === "board" ? <BoardView {...viewProps} canEdit={canEdit} onChanged={reload} /> : null}
            {current === "calendar" ? <CalendarView {...viewProps} today={todayIn(shared.tenant.timezone)} /> : null}
            {current === "timeline" ? <TimelineView {...viewProps} /> : null}
            {current === "dashboard" ? <Dashboard tracker={tracker} rows={filtered} currency={currency} links={links} /> : null}
          </div>
          {printing ? (
            <div className="print-only">
              <p>{plural(filtered.length, "row")}{filtered.length === rows.length ? "" : " (filtered)"}</p>
              <table className="print-table">
                <thead><tr>{fields.map((f) => <th key={f.key} scope="col">{f.label}</th>)}</tr></thead>
                <tbody>{filtered.map((r) => <tr key={r.id}>{fields.map((f) => <td key={f.key}>{show(f, r.data[f.key], currency, links)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          ) : null}
        </>
      )}

      {open ? (
        <RowDrawer
          key={open.row?.id ?? "new"} tracker={tracker} row={open.row} initial={open.initial} links={links} people={people} currency={currency} canEdit={canEdit}
          onClose={() => setOpen(null)} onSaved={reload} onDelete={(rowId) => remove([rowId])}
        />
      ) : null}
    </div>
  );
}
