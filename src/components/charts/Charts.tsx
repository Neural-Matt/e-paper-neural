"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/** Validated categorical slots (see dataviz reference palette); text never wears series colour. */
const series = ["#257de0", "#f47230", "#00b894", "#f2a600"];
const reference = "#9aa3b2";
const ordinal = ["#84b9f3", "#519ced", "#2370cd", "#0f4a96"];
const grid = "#e7e7e7";
const tick = { fill: "#6b7484", fontSize: 11 };

const money = (value: number) => `K${new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(value).toUpperCase()}`;
const axisMoney = (v: number) => (Math.abs(v) >= 1000000 ? `${(v / 1000000).toFixed(v % 1000000 ? 1 : 0)}M` : `${Math.round(v / 1000)}k`);

const tooltipStyle = {
  contentStyle: { borderRadius: 10, border: "1px solid #e6e8ec", boxShadow: "0 8px 24px rgba(15,23,41,0.12)", fontSize: 12, padding: "8px 10px" },
  labelStyle: { color: "#0f1729", fontWeight: 600, marginBottom: 4 },
  itemStyle: { color: "#3d4757", padding: 0 },
  cursor: { stroke: "#c4c9d2", strokeWidth: 1, fill: "rgba(15,23,41,0.04)" },
};

const legendProps = { iconType: "plainline" as const, iconSize: 14, wrapperStyle: { fontSize: 12, color: "#3d4757", paddingTop: 4 } };

const moneyFormatter = (v: unknown) => (typeof v === "number" ? money(v) : String(v ?? ""));

function NoHistory() {
  return <p className="flex h-full items-center justify-center text-center text-sm text-[var(--ink-3)]">No history recorded yet.</p>;
}

export function RevenueTargetChart({ data }: { data: Array<{ month: string; target: number; actual: number }> }) {
  if (!data.length) return <NoHistory />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis dataKey="month" tick={tick} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={axisMoney} tick={tick} width={40} axisLine={false} tickLine={false} />
        <Tooltip formatter={moneyFormatter} {...tooltipStyle} />
        <Legend {...legendProps} />
        <Line isAnimationActive={false} name="Actual revenue" dataKey="actual" stroke={series[0]} strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: series[0] }} activeDot={{ r: 5 }} />
        <Line isAnimationActive={false} name="Target" dataKey="target" stroke={reference} strokeWidth={2} strokeDasharray="5 4" dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function HorizontalBarChart({
  data,
  valueFormat = "count",
  color = series[0],
}: {
  data: Array<{ name: string; value: number }>;
  valueFormat?: "count" | "money";
  color?: string;
}) {
  const sorted = [...data].sort((a, b) => b.value - a.value);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={sorted} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={6}>
        <CartesianGrid stroke={grid} horizontal={false} />
        <XAxis type="number" tick={tick} axisLine={false} tickLine={false} tickFormatter={valueFormat === "money" ? axisMoney : undefined} allowDecimals={false} />
        <YAxis type="category" dataKey="name" tick={tick} width={118} axisLine={false} tickLine={false} />
        <Tooltip formatter={valueFormat === "money" ? moneyFormatter : undefined} {...tooltipStyle} />
        <Bar isAnimationActive={false} name="Value" dataKey="value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function PipelineStageChart({ data }: { data: Array<{ stage: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis dataKey="stage" tick={tick} interval={0} axisLine={false} tickLine={false} tickFormatter={(v: string) => (v === "Commercial Review" ? "Comm. Review" : v)} />
        <YAxis tickFormatter={axisMoney} tick={tick} width={40} axisLine={false} tickLine={false} />
        <Tooltip formatter={moneyFormatter} {...tooltipStyle} />
        <Bar isAnimationActive={false} name="Pipeline value" dataKey="value" fill={series[0]} radius={[4, 4, 0, 0]} maxBarSize={44} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function KpiTrendChart({
  data,
}: {
  data: Array<{ month: string; financial: number; commercial: number; operations: number; projects: number }>;
}) {
  const lines: Array<[keyof (typeof data)[number], string]> = [
    ["financial", "Finance"],
    ["commercial", "Commercial"],
    ["operations", "Operations"],
    ["projects", "Projects"],
  ];
  if (!data.length) return <NoHistory />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis dataKey="month" tick={tick} axisLine={false} tickLine={false} />
        <YAxis tick={tick} domain={[50, 90]} width={32} axisLine={false} tickLine={false} />
        <Tooltip {...tooltipStyle} />
        <Legend {...legendProps} />
        {lines.map(([key, name], i) => (
          <Line isAnimationActive={false} key={key} name={name} type="monotone" dataKey={key} stroke={series[i]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function BudgetActualChart({ data }: { data: Array<{ month: string; budget: number; actual: number }> }) {
  if (!data.length) return <NoHistory />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis dataKey="month" tick={tick} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={axisMoney} tick={tick} width={40} axisLine={false} tickLine={false} />
        <Tooltip formatter={moneyFormatter} {...tooltipStyle} />
        <Legend {...legendProps} iconType="square" />
        <Bar isAnimationActive={false} name="Budget" dataKey="budget" fill={reference} radius={[4, 4, 0, 0]} maxBarSize={22} />
        <Bar isAnimationActive={false} name="Actual spend" dataKey="actual" fill={series[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RevenueTrendChart({ data }: { data: Array<{ month: string; value: number }> }) {
  if (!data.length) return <NoHistory />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={series[0]} stopOpacity={0.25} />
            <stop offset="100%" stopColor={series[0]} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis dataKey="month" tick={tick} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={axisMoney} tick={tick} width={40} axisLine={false} tickLine={false} domain={["dataMin - 500000", "auto"]} />
        <Tooltip formatter={moneyFormatter} {...tooltipStyle} />
        <Area isAnimationActive={false} name="Revenue" type="monotone" dataKey="value" stroke={series[0]} strokeWidth={2} fill="url(#rev)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function ReceivablesChart({ data }: { data: Array<{ bucket: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis dataKey="bucket" tick={tick} axisLine={false} tickLine={false} tickFormatter={(v: string) => (/\d/.test(v) ? `${v} days` : v)} />
        <YAxis tickFormatter={axisMoney} tick={tick} width={40} axisLine={false} tickLine={false} />
        <Tooltip formatter={moneyFormatter} {...tooltipStyle} />
        <Bar isAnimationActive={false} name="Outstanding" dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={56}>
          {data.map((entry, i) => (
            <Cell key={entry.bucket} fill={ordinal[Math.min(i, ordinal.length - 1)]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
