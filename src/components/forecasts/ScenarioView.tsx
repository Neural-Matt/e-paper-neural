"use client";

import { useId, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { TableCard } from "@/components/admin/shared";
import { money, num } from "@/components/trackers/ui";
import { Case, runScenario, ScenarioModel, sensitivity } from "@/lib/forecast";

const cases: Array<{ key: Case; label: string; colour: string; dash: string }> = [
  { key: "best", label: "Best case", colour: "#00b894", dash: "2 3" },
  { key: "base", label: "Base case", colour: "#257de0", dash: "7 4" },
  { key: "worst", label: "Worst case", colour: "#f47230", dash: "12 4 2 4" },
];
const tick = { fill: "#6b7484", fontSize: 11 };
const cell = "whitespace-nowrap px-4 py-2.5 text-[var(--ink-2)]";

function WhatIf({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block break-words text-xs font-medium text-[var(--ink-2)]">What-if change for {name} (%)</label>
      <input id={id} type="number" step="any" className="input" placeholder="No change" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function ScenarioView({ model }: { model: ScenarioModel }) {
  const [changes, setChanges] = useState<Record<string, string>>({});
  const adjust = Object.fromEntries(Object.entries(changes).map(([id, v]) => [id, Number(v) || 0]));
  const tried = Object.values(adjust).some(Boolean);
  const results = cases.map((c) => ({ ...c, run: runScenario(model, c.key, adjust) }));
  const cash = (n: number) => money(n, model.currency);
  const data = [{ month: 0, best: model.cash, base: model.cash, worst: model.cash }, ...results[0].run.path.map((p, i) => ({ month: p.month, best: p.cash, base: results[1].run.path[i].cash, worst: results[2].run.path[i].cash }))];
  return (
    <div className="space-y-4">
      <section className="card card-pad min-w-0 space-y-2">
        <h4 className="kicker">Assumptions</h4>
        <p className="text-sm">Starting cash {cash(model.cash)}, over {model.months} months.</p>
        <ul className="space-y-1 text-sm">
          {model.lines.map((l) => (
            <li key={l.id} className="break-words">
              <strong>{l.name}</strong> ({l.type === "income" ? "income" : "cost"}): {cash(l.monthly)} a month, growth {num(l.growth)}% a month, best case {num(l.best)}%, worst case {num(l.worst)}%.
            </li>
          ))}
        </ul>
      </section>

      <section className="card card-pad no-print space-y-2">
        <h4 className="text-sm font-semibold">What if?</h4>
        <p className="text-xs text-[var(--ink-3)]">Changes a line&apos;s amount in all three cases. It is not saved.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {model.lines.map((l) => <WhatIf key={l.id} name={l.name} value={changes[l.id] ?? ""} onChange={(v) => setChanges((now) => ({ ...now, [l.id]: v }))} />)}
        </div>
        {tried ? <button type="button" className="btn btn-sm" onClick={() => setChanges({})}>Clear what-if changes</button> : null}
      </section>

      <h4 className="kicker">Forecast{tried ? " with your what-if changes (not saved)" : ""}</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        {results.map((r) => (
          <article key={r.key} className="card card-pad min-w-0 space-y-2">
            <h5 className="text-sm font-semibold">{r.label}</h5>
            <dl className="space-y-1 text-sm">
              {([["Income", cash(r.run.income)], ["Costs", cash(r.run.cost)], ["Result", cash(r.run.result)], ["Cash at the end", cash(r.run.cash)], ["Lowest cash", cash(r.run.lowest)],
                ["First month short of cash", r.run.shortfall === null ? `None in ${model.months} months` : r.run.shortfall === 0 ? "Short at the start" : `Month ${r.run.shortfall}`]] as const).map(([term, value]) => (
                <div key={term}>
                  <dt className="text-xs text-[var(--ink-3)]">{term}</dt>
                  <dd className="break-words font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>

      <section className="card card-pad min-w-0 space-y-2">
        <h4 className="text-sm font-semibold">Forecast cash path</h4>
        <div className="h-64" role="img" aria-label={`Forecast cash over ${model.months} months for the best, base and worst cases. The table below has the same figures.`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#e7e7e7" vertical={false} />
              <XAxis dataKey="month" tick={tick} axisLine={false} tickLine={false} />
              <YAxis tick={tick} width={52} axisLine={false} tickLine={false} tickFormatter={(v: number) => new Intl.NumberFormat("en-GB", { notation: "compact" }).format(v)} />
              <Tooltip formatter={(v) => cash(Number(v))} labelFormatter={(m) => (m === 0 ? "Start" : `Month ${m}`)} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
              <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
              <ReferenceLine y={0} stroke="#9aa3b2" />
              {cases.map((c) => <Line key={c.key} isAnimationActive={false} name={c.label} dataKey={c.key} stroke={c.colour} strokeWidth={2} strokeDasharray={c.dash} dot={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <TableCard title="Forecast cash at the end of each month" head={["Month", ...cases.map((c) => c.label)]}>
        {data.slice(1).map((d) => (
          <tr key={d.month} className="border-t border-[var(--line)]">
            <th scope="row" className="whitespace-nowrap px-4 py-2 font-medium">Month {d.month}</th>
            {cases.map((c) => <td key={c.key} className={cell}>{cash(d[c.key])}</td>)}
          </tr>
        ))}
      </TableCard>

      <TableCard title="Which lines matter most" description="What a 10% rise in one line, on its own, does to the base result. What-if changes are not included." head={["Line", "Change to the result"]}>
        {sensitivity(model).map((s) => (
          <tr key={s.id} className="border-t border-[var(--line)]">
            <th scope="row" className="px-4 py-2.5 font-medium">{s.name}</th>
            <td className={cell}>{s.effect > 0 ? "+" : ""}{cash(s.effect)}</td>
          </tr>
        ))}
      </TableCard>
    </div>
  );
}
