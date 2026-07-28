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
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const palette = {
  navy: "#1e2a44",
  emerald: "#0f766e",
  amber: "#b45309",
  red: "#b91c1c",
  slate: "#475569",
};

const pieColors = ["#0f766e", "#b45309", "#b91c1c", "#64748b", "#1e3a8a", "#334155"];

const valueFormatter = (value: number) =>
  new Intl.NumberFormat("en-ZM", {
    style: "currency",
    currency: "ZMW",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);

const compactTick = { fill: "#475569", fontSize: 11 };

export function RevenueTargetChart({ data }: { data: Array<{ month: string; target: number; actual: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="month" tick={compactTick} />
        <YAxis tickFormatter={(v) => `${Math.round(v / 1000000)}M`} tick={compactTick} width={42} />
        <Tooltip formatter={(v) => (typeof v === "number" ? valueFormatter(v) : String(v ?? ""))} />
        <Legend />
        <Line dataKey="target" stroke={palette.navy} strokeWidth={2} dot={false} />
        <Line dataKey="actual" stroke={palette.emerald} strokeWidth={2} dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function ProjectsStatusChart({ data }: { data: Array<{ name: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>
          {data.map((entry, index) => (
            <Cell key={entry.name} fill={pieColors[index % pieColors.length]} />
          ))}
        </Pie>
        <Tooltip />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function ActionsDepartmentChart({ data }: { data: Array<{ name: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="name" tick={compactTick} />
        <YAxis tick={compactTick} width={32} />
        <Tooltip />
        <Bar dataKey="value" fill={palette.amber} radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function PipelineStageChart({ data }: { data: Array<{ stage: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="stage" tick={compactTick} interval={0} angle={-18} textAnchor="end" height={62} />
        <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} tick={compactTick} width={42} />
        <Tooltip formatter={(v) => (typeof v === "number" ? valueFormatter(v) : String(v ?? ""))} />
        <Bar dataKey="value" fill={palette.navy} radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function KpiTrendChart({
  data,
}: {
  data: Array<{ month: string; financial: number; commercial: number; operations: number; projects: number }>;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="month" tick={compactTick} />
        <YAxis tick={compactTick} domain={[50, 90]} width={36} />
        <Tooltip />
        <Legend />
        <Line type="monotone" dataKey="financial" stroke={palette.red} strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="commercial" stroke={palette.emerald} strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="operations" stroke={palette.navy} strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="projects" stroke={palette.amber} strokeWidth={2} dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function BudgetActualChart({ data }: { data: Array<{ month: string; budget: number; actual: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="month" tick={compactTick} />
        <YAxis tickFormatter={(v) => `${Math.round(v / 1000000)}M`} tick={compactTick} width={42} />
        <Tooltip formatter={(v) => (typeof v === "number" ? valueFormatter(v) : String(v ?? ""))} />
        <Legend />
        <Bar dataKey="budget" fill={palette.slate} radius={[5, 5, 0, 0]} />
        <Bar dataKey="actual" fill={palette.red} radius={[5, 5, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RevenueTrendChart({ data }: { data: Array<{ month: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data}>
        <defs>
          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={palette.navy} stopOpacity={0.5} />
            <stop offset="95%" stopColor={palette.navy} stopOpacity={0.05} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="month" tick={compactTick} />
        <YAxis tickFormatter={(v) => `${Math.round(v / 1000000)}M`} tick={compactTick} width={42} />
        <Tooltip formatter={(v) => (typeof v === "number" ? valueFormatter(v) : String(v ?? ""))} />
        <Area type="monotone" dataKey="value" stroke={palette.navy} fill="url(#rev)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function CostCategoryChart({ data }: { data: Array<{ name: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>
          {data.map((entry, index) => (
            <Cell key={entry.name} fill={pieColors[index % pieColors.length]} />
          ))}
        </Pie>
        <Tooltip formatter={(v) => (typeof v === "number" ? valueFormatter(v) : String(v ?? ""))} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function ReceivablesChart({ data }: { data: Array<{ bucket: string; value: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="bucket" tick={compactTick} />
        <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} tick={compactTick} width={42} />
        <Tooltip formatter={(v) => (typeof v === "number" ? valueFormatter(v) : String(v ?? ""))} />
        <Bar dataKey="value" fill={palette.emerald} radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
