"use client";

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { num } from "@/components/trackers/ui";
import { periodLabel, Reading } from "./shared";

// The palette and axis styling of components/charts/Charts.tsx.
const tick = { fill: "#6b7484", fontSize: 11 };

export function TrendChart({ readings, frequency, small }: { readings: Reading[]; frequency: string; small?: boolean }) {
  if (readings.length < 2) return <p className="text-xs text-[var(--ink-3)]">A trend appears after two figures.</p>;
  const data = readings.slice(small ? -12 : -36).map((r) => ({ period: periodLabel(r.period, frequency), value: r.value, target: r.target }));
  return (
    <div className={small ? "h-16" : "h-56"} role="img" aria-label={`Trend from ${data[0].period} to ${data[data.length - 1].period}: ${num(data[0].value)} to ${num(data[data.length - 1].value)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          {small ? null : <CartesianGrid stroke="#e7e7e7" vertical={false} />}
          <XAxis dataKey="period" tick={tick} axisLine={false} tickLine={false} hide={small} />
          <YAxis tick={tick} width={44} axisLine={false} tickLine={false} hide={small} domain={["auto", "auto"]} />
          {small ? null : <Tooltip formatter={(v) => (typeof v === "number" ? num(v) : String(v ?? ""))} contentStyle={{ borderRadius: 10, fontSize: 12 }} />}
          {small ? null : <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />}
          <Line isAnimationActive={false} name="Figure" dataKey="value" stroke="#257de0" strokeWidth={2} dot={small ? false : { r: 3, strokeWidth: 0, fill: "#257de0" }} />
          <Line isAnimationActive={false} name="Target" dataKey="target" stroke="#9aa3b2" strokeWidth={2} strokeDasharray="5 4" dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
