"use client";

import { Suspense, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { RecordEditor } from "@/components/data/RecordEditor";
import { RecordTable } from "@/components/data/RecordTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusChip } from "@/components/ui/SignalBits";
import { StatTile } from "@/components/ui/StatTile";
import { ProjectItem } from "@/data/types";
import { isPastDate } from "@/lib/date";
import { formatMoney } from "@/lib/metrics";
import { normalizeRecord } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

export default function ProjectsPage() {
  return (
    <Suspense fallback={null}>
      <ProjectsContent />
    </Suspense>
  );
}

const statusColor: Record<ProjectItem["status"], string> = {
  "On Track": "var(--good)",
  "At Risk": "var(--warn)",
  Delayed: "var(--critical)",
  Completed: "#9aa3b2",
};

function ProjectsContent() {
  const { data, upsertRecord } = useDemoStore();
  const projects = data.projects;
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedId = searchParams.get("project");
  const selected = selectedId === "new" ? null : projects.find((p) => p.id === selectedId) ?? null;

  const setParam = (id?: string) => router.replace(id ? `${pathname}?project=${id}` : pathname, { scroll: false });

  const summary = useMemo(() => {
    const active = projects.filter((p) => p.status !== "Completed");
    const behind = active.filter((p) => p.progress < p.expectedProgress);
    const budget = projects.reduce((s, p) => s + p.budget, 0);
    const spent = projects.reduce((s, p) => s + (p.budgetSpent ?? 0), 0);
    const blocked = active.filter((p) => p.blockerSeverity === "Critical" || p.blockerSeverity === "High").length;
    return { active: active.length, behind: behind.length, budget, spent, blocked };
  }, [projects]);

  const byStatus = (["On Track", "At Risk", "Delayed", "Completed"] as const).map((status) => ({
    status,
    count: projects.filter((p) => p.status === status).length,
  }));

  const sorted = [...projects].sort((a, b) => a.progress - a.expectedProgress - (b.progress - b.expectedProgress));

  const setProgress = (project: ProjectItem, progress: number) =>
    upsertRecord("projects", normalizeRecord("projects", { ...project, progress }, project as never) as never);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Project portfolio"
        description="Where delivery stands against plan. Drag a bar to update progress, or click a project to edit everything."
        actions={
          <button className="btn btn-primary" onClick={() => setParam("new")}>
            <Plus className="h-4 w-4" /> New project
          </button>
        }
      />

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Active projects" value={summary.active} context={`${projects.length - summary.active} completed`} />
        <StatTile label="Behind plan" value={summary.behind} tone={summary.behind ? "critical" : "positive"} delta={summary.behind ? "review" : "none"} context="Progress below expected for today" />
        <StatTile label="Serious blockers" value={summary.blocked} tone={summary.blocked ? "warning" : "positive"} delta={summary.blocked ? "escalate" : "clear"} context="High or critical severity" />
        <StatTile label="Budget used" value={`${Math.round((summary.spent / Math.max(summary.budget, 1)) * 100)}%`} context={`${formatMoney(summary.spent)} of ${formatMoney(summary.budget)}`} />
      </section>

      <section className="card card-pad">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Schedule position</h3>
            <p className="text-xs text-[var(--ink-3)]">Bar = actual progress · tick = where the plan says it should be today · worst variance first</p>
          </div>
          <div className="flex w-full max-w-sm flex-col gap-1.5">
            <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full">
              {byStatus
                .filter((s) => s.count)
                .map((s) => (
                  <div key={s.status} style={{ flex: s.count, background: statusColor[s.status] }} title={`${s.status}: ${s.count}`} />
                ))}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--ink-2)]">
              {byStatus.map((s) => (
                <span key={s.status} className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ background: statusColor[s.status] }} />
                  {s.status} {s.count}
                </span>
              ))}
            </div>
          </div>
        </div>

        <ul className="mt-5 space-y-4">
          {sorted.map((p) => {
            const variance = p.progress - p.expectedProgress;
            const late = isPastDate(p.dueDate) && p.status !== "Completed";
            return (
              <li key={p.id} className="grid items-center gap-x-4 gap-y-1 md:grid-cols-[minmax(0,15rem)_1fr_7rem]">
                <button className="min-w-0 text-left" onClick={() => setParam(p.id)}>
                  <p className="truncate text-sm font-medium text-[var(--ink-1)] hover:underline">{p.name}</p>
                  <p className="truncate text-xs text-[var(--ink-3)]">
                    {p.owner} · due {new Date(`${p.dueDate}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                    {late ? <span className="font-medium text-[var(--critical-ink)]"> · late</span> : null}
                  </p>
                </button>
                <div className="relative">
                  <div className="h-3 w-full overflow-hidden rounded-full bg-[#eceef2]">
                    <div className="h-full rounded-full" style={{ width: `${p.progress}%`, background: statusColor[p.status] }} />
                  </div>
                  <div className="pointer-events-none absolute -top-1 h-5 w-[2px] rounded bg-[var(--ink-1)]" style={{ left: `calc(${p.expectedProgress}% - 1px)` }} title={`Expected ${p.expectedProgress}%`} />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    aria-label={`Progress for ${p.name}`}
                    defaultValue={p.progress}
                    key={p.progress}
                    onMouseUp={(e) => setProgress(p, Number((e.target as HTMLInputElement).value))}
                    onKeyUp={(e) => setProgress(p, Number((e.target as HTMLInputElement).value))}
                    onTouchEnd={(e) => setProgress(p, Number((e.target as HTMLInputElement).value))}
                    className="absolute inset-0 h-3 w-full cursor-ew-resize opacity-0"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 text-right">
                  <span className="text-sm tabular-nums text-[var(--ink-1)]">{p.progress}%</span>
                  <span className={cn("text-xs tabular-nums", variance < 0 ? "text-[var(--critical-ink)]" : "text-[var(--good-ink)]")}>
                    {variance >= 0 ? "+" : ""}
                    {variance}
                  </span>
                </div>
                {p.blockerSeverity && p.blockerSeverity !== "None" ? (
                  <p className="text-xs text-[var(--ink-2)] md:col-start-2">
                    <StatusChip status={p.blockerSeverity === "Critical" ? "Blocked" : "At Risk"} /> <span className="ml-1">{p.blockers}</span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <RecordTable collection="projects" description="Every field is editable. Click a row." />

      <RecordEditor target={selectedId ? { collection: "projects", record: (selected as never) ?? null } : null} onClose={() => setParam()} />
    </div>
  );
}
