"use client";

import { Suspense, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { ChartCard } from "@/components/ui/ChartCard";
import { Drawer } from "@/components/ui/Drawer";
import { ProjectsStatusChart } from "@/components/charts/Charts";
import { ResponsiveTable, TableColumn } from "@/components/ui/ResponsiveTable";
import { formatFullKwacha } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

export default function ProjectsPage() {
  return (
    <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading project context...</div>}>
      <ProjectsContent />
    </Suspense>
  );
}

function ProjectsContent() {
  const { data } = useDemoStore();
  const projects = data.projects;
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedId = searchParams.get("project");
  const selected = projects.find((project) => project.id === selectedId) ?? null;

  const updateProjectParam = (projectId?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (!projectId) {
      params.delete("project");
    } else {
      params.set("project", projectId);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const distribution = useMemo(() => {
    return ["On Track", "At Risk", "Delayed", "Completed"].map((status) => ({
      name: status,
      value: projects.filter((project) => project.status === status).length,
    }));
  }, [projects]);

  const columns: TableColumn<(typeof projects)[number]>[] = [
    { key: "name", label: "Project" },
    { key: "progress", label: "Progress", render: (value, row) => `${value}% (expected ${row.expectedProgress}%)` },
    { key: "status", label: "Status" },
    { key: "owner", label: "Owner" },
    { key: "department", label: "Department" },
    { key: "budget", label: "Budget", render: (value) => formatFullKwacha(Number(value)) },
    { key: "dueDate", label: "Due date" },
    { key: "blockers", label: "Blockers" },
    { key: "milestone", label: "Upcoming milestone" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Project Portfolio" description="Track execution health, expected pace and executive blockers." />

      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Progress vs Expected Progress" subtitle="Portfolio execution posture">
          <div className="h-full overflow-auto">
            <div className="space-y-3">
              {projects.map((project) => (
                <div key={project.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between text-sm">
                    <p className="font-semibold text-slate-900">{project.name}</p>
                    <button className="text-slate-700 underline" onClick={() => updateProjectParam(project.id)}>View details</button>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-slate-200">
                    <div className="h-full rounded-full bg-[#1e2a44]" style={{ width: `${project.progress}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{project.progress}% actual vs {project.expectedProgress}% expected</p>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
        <ChartCard title="Status Distribution" subtitle="Project health by status">
          <ProjectsStatusChart data={distribution} />
        </ChartCard>
      </section>

      <ResponsiveTable columns={columns} data={projects} />

      <Drawer open={Boolean(selected)} onClose={() => updateProjectParam()} title={selected?.name ?? "Project detail"}>
        {selected ? (
          <div className="space-y-3 text-sm text-slate-700">
            <p><span className="font-semibold text-slate-900">Owner:</span> {selected.owner}</p>
            <p><span className="font-semibold text-slate-900">Department:</span> {selected.department}</p>
            <p><span className="font-semibold text-slate-900">Status:</span> {selected.status}</p>
            <p><span className="font-semibold text-slate-900">Budget:</span> {formatFullKwacha(selected.budget)}</p>
            <p><span className="font-semibold text-slate-900">Due date:</span> {selected.dueDate}</p>
            <div className="rounded-xl bg-slate-100 p-3">
              <p className="font-semibold text-slate-900">Current blockers</p>
              <p className="mt-1">{selected.blockers}</p>
            </div>
            <div className="rounded-xl bg-slate-100 p-3">
              <p className="font-semibold text-slate-900">Upcoming milestone</p>
              <p className="mt-1">{selected.milestone}</p>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
