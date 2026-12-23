"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Result, summarise, TrackerField, Widget } from "@/lib/tracker";
import { Links, show, Tracker, TrackerRow } from "./shared";
import { money, num, plural } from "./ui";

// The palette and axis styling of components/charts/Charts.tsx.
const series = ["#257de0", "#f47230", "#00b894", "#f2a600", "#9aa3b2"];
const tick = { fill: "#6b7484", fontSize: 11 };
const tooltip = { contentStyle: { borderRadius: 10, border: "1px solid #e6e8ec", fontSize: 12, padding: "8px 10px" } };
const compact = (v: number) => new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(v);

function format(value: number | null, field: TrackerField | undefined, measure: Widget["measure"], currency: string) {
  if (value === null) return "—";
  if (measure === "count" || !field) return num(value);
  return field.type === "currency" ? money(value, currency) : field.type === "percent" ? `${num(value)}%` : num(value);
}

/** Pie slices beyond the palette are folded into one, so no two share a colour. */
function slices(results: Result[]) {
  const known = results.filter((r) => r.value !== null && r.value > 0).sort((a, b) => b.value! - a.value!);
  if (known.length <= 5) return known;
  return [...known.slice(0, 4), { label: "Other", value: known.slice(4).reduce((s, r) => s + r.value!, 0), used: 0, missing: 0 }];
}

function WidgetCard({ tracker, rows, widget, currency, links }: { tracker: Tracker; rows: TrackerRow[]; widget: Widget; currency: string; links: Links }) {
  const field = tracker.fields.find((f) => f.key === widget.field);
  const group = tracker.fields.find((f) => f.key === widget.groupBy);
  const data = rows.map((r) => r.data);
  const results = summarise(data, widget.type === "number" ? { ...widget, groupBy: undefined } : widget, group?.type === "date").map((r) =>
    group?.linkTo && r.label !== "(blank)" ? { ...r, label: show(group, r.label, currency, links) } : r,
  );
  const missing = results.reduce((s, r) => s + r.missing, 0);
  const known = widget.type === "pie" ? slices(results) : results.filter((r) => r.value !== null);
  const text = (v: unknown) => (typeof v === "number" ? format(v, field, widget.measure, currency) : String(v ?? ""));
  const name = widget.measure === "count" ? "Rows" : (field?.label ?? "Value");
  return (
    <article className={widget.type === "number" ? "card card-pad min-w-0" : "card card-pad min-w-0 sm:col-span-2"}>
      <h3 className="text-sm font-semibold">{widget.title}</h3>
      {widget.type === "number" ? (
        <p className="mt-2 break-words text-3xl font-semibold">{format(results[0]?.value ?? null, field, widget.measure, currency)}</p>
      ) : !known.length ? (
        <p className="mt-4 text-sm text-[var(--ink-3)]">Nothing to chart yet.</p>
      ) : (
        <>
          <div className="mt-3 h-60">
            <ResponsiveContainer width="100%" height="100%">
              {widget.type === "bar" ? (
                <BarChart data={known} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#e7e7e7" vertical={false} />
                  <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} />
                  <YAxis tick={tick} width={44} axisLine={false} tickLine={false} tickFormatter={compact} />
                  <Tooltip formatter={text} {...tooltip} />
                  <Bar isAnimationActive={false} name={name} dataKey="value" fill={series[0]} radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              ) : widget.type === "line" ? (
                <LineChart data={known} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#e7e7e7" vertical={false} />
                  <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} />
                  <YAxis tick={tick} width={44} axisLine={false} tickLine={false} tickFormatter={compact} />
                  <Tooltip formatter={text} {...tooltip} />
                  <Line isAnimationActive={false} name={name} dataKey="value" stroke={series[0]} strokeWidth={2} dot={{ r: 3, fill: series[0], strokeWidth: 0 }} />
                </LineChart>
              ) : (
                <PieChart>
                  <Pie isAnimationActive={false} data={known} dataKey="value" nameKey="label" outerRadius="80%">
                    {known.map((r, i) => <Cell key={r.label} fill={series[i]} />)}
                  </Pie>
                  <Tooltip formatter={text} {...tooltip} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              )}
            </ResponsiveContainer>
          </div>
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer">Show the figures</summary>
            <table className="mt-1 w-full text-left">
              <thead><tr><th scope="col">{group?.label ?? "Group"}</th><th scope="col">{name}</th></tr></thead>
              <tbody>{results.map((r) => <tr key={r.label}><td>{r.label}</td><td>{format(r.value, field, widget.measure, currency)}</td></tr>)}</tbody>
            </table>
          </details>
        </>
      )}
      {widget.type === "pie" && results.some((r) => r.value !== null && r.value <= 0) ? <p className="mt-2 text-xs text-[var(--ink-3)]">Zero and negative figures are not drawn. They are listed with the figures.</p> : null}
      {missing ? <p className="mt-2 text-xs text-[var(--warn-ink)]">{plural(missing, "row")} had no value and {missing === 1 ? "was" : "were"} left out.</p> : null}
    </article>
  );
}

export function Dashboard({ tracker, rows, currency, links }: { tracker: Tracker; rows: TrackerRow[]; currency: string; links: Links }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tracker.widgets.map((w) => <WidgetCard key={w.id} tracker={tracker} rows={rows} widget={w} currency={currency} links={links} />)}
    </div>
  );
}
