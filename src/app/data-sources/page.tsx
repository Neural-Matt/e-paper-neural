"use client";

import { useState } from "react";
import { CloudUpload, FileCheck2, FileSearch, Link2 } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";

export default function DataSourcesPage() {
  const { pushToast } = useToast();
  const { data, dataQuality } = useDemoStore();
  const [selectedFile, setSelectedFile] = useState<string>("");
  const [mapped, setMapped] = useState(false);
  const [validated, setValidated] = useState(false);
  const [imported, setImported] = useState(false);

  return (
    <div className="space-y-6">
      <PageHeader title="Data Sources" description="Source-health visibility and mock ingestion workflow for CSV and Excel uploads." />

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.dataSources.map((source) => (
          <article key={source.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">{source.name}</h3>
              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${source.status === "Healthy" ? "bg-emerald-100 text-emerald-900" : source.status === "Delayed" ? "bg-amber-100 text-amber-900" : "bg-red-100 text-red-900"}`}>
                {source.status}
              </span>
            </div>
            <dl className="mt-3 space-y-1 text-sm text-slate-600">
              <div className="flex justify-between"><dt>Last refreshed</dt><dd>{new Date(source.lastRefreshed).toLocaleString("en-ZM")}</dd></div>
              <div className="flex justify-between"><dt>Record count</dt><dd>{source.records.toLocaleString()}</dd></div>
              <div className="flex justify-between"><dt>Data owner</dt><dd>{source.owner}</dd></div>
              <div className="flex justify-between"><dt>Frequency</dt><dd>{source.frequency}</dd></div>
            </dl>
            <div className="mt-3 h-2 rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-[#1e2a44]" style={{ width: `${source.health}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-500">Health indicator: {source.health}%</p>
          </article>
        ))}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-serif text-2xl text-slate-900">Data Quality Panel</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Last Refresh</p><p className="mt-1 font-semibold">{new Date(dataQuality.lastRefreshTime).toLocaleString("en-ZM")}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Records Processed</p><p className="mt-1 font-semibold">{dataQuality.recordsProcessed}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Failed Sources</p><p className="mt-1 font-semibold text-red-700">{dataQuality.failedSources}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Data Quality Score</p><p className="mt-1 font-semibold">{dataQuality.overallScore}/100</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Missing Owners</p><p className="mt-1 font-semibold">{dataQuality.missingOwners}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Missing Due Dates</p><p className="mt-1 font-semibold">{dataQuality.missingDueDates}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Stale Records</p><p className="mt-1 font-semibold text-amber-700">{dataQuality.staleRecords}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Duplicate Warnings</p><p className="mt-1 font-semibold">{dataQuality.duplicateWarnings}</p></div>
        </div>
        {dataQuality.warnings.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {dataQuality.warnings.map((warning) => (
              <li key={warning} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{warning}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-serif text-2xl text-slate-900">Upload and Import</h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <article className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center">
            <CloudUpload className="mx-auto h-8 w-8 text-slate-500" />
            <p className="mt-2 text-sm text-slate-700">Drag and drop CSV/XLSX files here</p>
            <label className="mt-3 inline-block cursor-pointer rounded-xl bg-[#1e2a44] px-4 py-2 text-sm font-semibold text-white">
              Select file
              <input
                className="hidden"
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setSelectedFile(file.name);
                  setMapped(false);
                  setValidated(false);
                  setImported(false);
                  pushToast(`File selected: ${file.name}`);
                }}
              />
            </label>
            {selectedFile ? <p className="mt-2 text-xs text-slate-600">Selected: {selectedFile}</p> : null}
          </article>

          <article className="space-y-3">
            <button
              disabled={!selectedFile}
              onClick={() => {
                setMapped(true);
                pushToast("Column mapping generated (demo)");
              }}
              className="flex w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-left text-sm disabled:opacity-50"
            >
              <Link2 className="h-4 w-4" /> Column mapping
            </button>
            <button
              disabled={!mapped}
              onClick={() => {
                setValidated(true);
                pushToast("Data validation passed");
              }}
              className="flex w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-left text-sm disabled:opacity-50"
            >
              <FileSearch className="h-4 w-4" /> Data validation
            </button>
            <button
              disabled={!validated}
              onClick={() => {
                setImported(true);
                pushToast("Import preview ready");
              }}
              className="flex w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-left text-sm disabled:opacity-50"
            >
              <FileCheck2 className="h-4 w-4" /> Import preview
            </button>
            {imported ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                Successful import status: 1,240 records prepared for ingestion. No schema conflicts detected.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
                Complete mapping and validation to generate import preview and success status.
              </div>
            )}
          </article>
        </div>
      </section>
    </div>
  );
}
