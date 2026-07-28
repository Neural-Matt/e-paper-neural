"use client";

import { PageHeader } from "@/components/ui/PageHeader";
import { useDemoStore } from "@/state/demo-store";
import { useToast } from "@/components/ui/Toast";

const settingsSections = [
  "Organisation profile",
  "Executive users",
  "Departments",
  "Alert thresholds",
  "Briefing schedule",
  "Story preferences",
  "Data visibility",
  "Security",
  "Appearance",
];

export default function SettingsPage() {
  const { resetDemoData } = useDemoStore();
  const { pushToast } = useToast();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Configure governance, visibility and briefing behavior for Titan Brief."
        actions={
          <button
            className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900"
            onClick={() => {
              const confirmed = window.confirm("Reset all demo changes and restore seed actions?");
              if (!confirmed) return;
              resetDemoData();
              pushToast("Demo data reset completed");
            }}
          >
            Reset demo data
          </button>
        }
      />

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {settingsSections.map((section) => (
          <article key={section} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">{section}</h2>
            <p className="mt-2 text-sm text-slate-600">
              Configure {section.toLowerCase()} preferences for executive reporting and access control in this demo workspace.
            </p>
            <button className="mt-4 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800">Open {section}</button>
          </article>
        ))}
      </section>
    </div>
  );
}
