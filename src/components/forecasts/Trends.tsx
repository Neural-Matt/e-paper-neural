"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { LoadState, SelectField, TableCard } from "@/components/admin/shared";
import { FormError } from "@/components/account/AccountShell";
import { useLoad } from "@/components/issues/shared";
import { figure, KpiItem, periodLabel } from "@/components/kpis/shared";
import { num } from "@/components/trackers/ui";
import { anomalies, forecast } from "@/lib/forecast";

const tick = { fill: "#6b7484", fontSize: 11 };
const cell = "whitespace-nowrap px-4 py-2.5 text-[var(--ink-2)]";

function Trend({ kpi }: { kpi: KpiItem }) {
  const points = kpi.readings.map((r) => ({ period: r.period, value: r.value })).sort((a, b) => a.period.localeCompare(b.period));
  const result = forecast(points, kpi.frequency);
  const next = typeof result === "string" ? [] : result.next;
  const unusual = anomalies(points);
  const odd = new Set(unusual.map((p) => p.period));
  // The same figures the forecast uses, so the chart and table agree with the method.
  const history = points.slice(-24);
  const label = (p: string) => periodLabel(p, kpi.frequency);
  const data: Array<{ label: string; actual?: number; unusual?: number; forecast?: number; range?: [number, number] }> = [
    ...history.map((p, i) => ({
      label: label(p.period), actual: p.value, unusual: odd.has(p.period) ? p.value : undefined,
      // The forecast line and range start from the last recorded figure.
      ...(next.length && i === history.length - 1 ? { forecast: p.value, range: [p.value, p.value] as [number, number] } : {}),
    })),
    ...next.map((n) => ({ label: label(n.period), forecast: n.value, range: [n.low, n.high] as [number, number] })),
  ];
  return (
    <div className="space-y-4">
      {typeof result === "string" ? <p role="status" className="card card-pad text-sm"><strong>No forecast.</strong> {result}</p> : null}
      {history.length ? (
        <section className="card card-pad min-w-0 space-y-2">
          <h3 className="text-sm font-semibold">{next.length ? "Recorded figures and forecast" : "Recorded figures"}</h3>
          <p className="text-xs text-[var(--ink-3)]">{next.length ? "Solid line: recorded. Dashed line: forecast. Shaded area: 95% prediction range." : "Solid line: recorded."}</p>
          <div className="h-64" role="img" aria-label={`${kpi.name}: recorded figures${next.length ? " and forecast" : ""}. The table below has the same figures.`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#e7e7e7" vertical={false} />
                <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} />
                <YAxis tick={tick} width={48} axisLine={false} tickLine={false} domain={["auto", "auto"]} tickFormatter={(v: number) => new Intl.NumberFormat("en-GB", { notation: "compact" }).format(v)} />
                <Tooltip formatter={(v) => (Array.isArray(v) ? v.map((x) => num(Number(x))).join(" to ") : num(Number(v)))} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {next.length ? <Area isAnimationActive={false} name="Forecast range" dataKey="range" stroke="none" fill="#257de0" fillOpacity={0.15} legendType="rect" /> : null}
                <Line isAnimationActive={false} name="Recorded" dataKey="actual" stroke="#257de0" strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: "#257de0" }} legendType="plainline" />
                {next.length ? <Line isAnimationActive={false} name="Forecast" dataKey="forecast" stroke="#257de0" strokeWidth={2} strokeDasharray="6 4" dot={false} legendType="plainline" /> : null}
                {unusual.length ? <Line isAnimationActive={false} name="Unusual figure" dataKey="unusual" stroke="#dc3c3d" strokeWidth={0} dot={{ r: 6, strokeWidth: 2, stroke: "#dc3c3d", fill: "#fff" }} legendType="circle" /> : null}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      ) : null}
      {history.length ? (
        <TableCard title="The same figures" description={points.length > history.length ? "The latest 24 recorded figures are shown." : undefined} head={["Period", "Type", "Figure", "Low", "High"]}>
          {history.map((p) => (
            <tr key={p.period} className="border-t border-[var(--line)]">
              <th scope="row" className="whitespace-nowrap px-4 py-2.5 font-medium">{label(p.period)}</th>
              <td className={cell}>Recorded{odd.has(p.period) ? " (unusual)" : ""}</td>
              <td className={cell}>{figure(p.value, kpi.unit)}</td>
              <td className={cell}></td>
              <td className={cell}></td>
            </tr>
          ))}
          {next.map((n) => (
            <tr key={n.period} className="border-t border-dashed border-[var(--line-strong)] bg-[var(--surface-2)]">
              <th scope="row" className="whitespace-nowrap px-4 py-2.5 font-medium">{label(n.period)}</th>
              <td className={cell}><span className="chip chip-ai">Forecast</span></td>
              <td className={cell}>{figure(n.value, kpi.unit)}</td>
              <td className={cell}>{figure(n.low, kpi.unit)}</td>
              <td className={cell}>{figure(n.high, kpi.unit)}</td>
            </tr>
          ))}
        </TableCard>
      ) : null}
      {typeof result !== "string" ? (
        <section className="card card-pad space-y-1 text-sm">
          <h3 className="font-semibold">How the forecast was made</h3>
          <p><strong>Method:</strong> {result.method}.</p>
          <p><strong>Typical error:</strong> {result.typicalError === null ? "not known" : `about ${figure(result.typicalError, kpi.unit)}, when tested on recent figures the method had not seen`}.</p>
          <p><strong>Gaps:</strong> {result.gaps === 0 ? "no periods are missing" : `${result.gaps} ${result.gaps === 1 ? "period has" : "periods have"} no figure between the first and last used`}.</p>
          <p><strong>Assumption:</strong> the recent straight-line trend carries on. It knows nothing about plans or events.</p>
        </section>
      ) : null}
      <section className="card card-pad space-y-1 text-sm">
        <h3 className="font-semibold">Unusual figures</h3>
        {points.length < 6 ? (
          <p className="text-[var(--ink-3)]">Not checked. This needs at least 6 figures.</p>
        ) : unusual.length ? (
          <ul className="list-disc pl-5">{unusual.map((p) => <li key={p.period}>{label(p.period)}: {figure(p.value, kpi.unit)} is far from the usual level.</li>)}</ul>
        ) : (
          <p className="text-[var(--ink-3)]">None found by this check.</p>
        )}
      </section>
    </div>
  );
}

export function Trends() {
  const router = useRouter();
  const id = useSearchParams().get("kpi") ?? "";
  const { data, error, reload } = useLoad<{ kpis: KpiItem[] }>("/api/v1/kpis");
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  if (!data.kpis.length) return <p className="card card-pad text-sm text-[var(--ink-3)]">No KPIs yet, or none that you can see. <Link href="/kpis" className="underline">Open KPIs</Link></p>;
  const kpi = data.kpis.find((k) => k.id === id);
  return (
    <div className="max-w-4xl space-y-4">
      <FormError message={error} />
      <div className="max-w-md">
        <SelectField label="KPI" value={kpi?.id ?? ""} onChange={(e) => router.replace(e.target.value ? `/forecasts?kpi=${encodeURIComponent(e.target.value)}` : "/forecasts")}>
          <option value="">Choose a KPI</option>
          {data.kpis.map((k) => <option key={k.id} value={k.id}>{k.name}{k.department ? ` (${k.department})` : ""}</option>)}
        </SelectField>
      </div>
      {kpi ? <Trend key={kpi.id} kpi={kpi} /> : <p className="text-sm text-[var(--ink-3)]">Choose a KPI to see its history and forecast.</p>}
    </div>
  );
}
