"use client";

import Link from "next/link";
import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { useLoad } from "@/components/issues/shared";
import type { TrackerData, TrackerSummary } from "@/components/trackers/shared";
import { Drawer } from "@/components/ui/Drawer";
import { api } from "@/state/shared-sync";
import type { Connector } from "./shared";

export function ConnectionForm({ connector, trackers, onClose, onSaved }: { connector: Connector | null; trackers: TrackerSummary[] | null; onClose: () => void; onSaved: (id: string, token: string | null) => Promise<void> }) {
  const [v, setValues] = useState(() => ({
    name: connector?.name ?? "", kind: connector?.kind ?? ("pull" as Connector["kind"]), url: connector?.url ?? "", format: connector?.format ?? ("json" as Connector["format"]), rowsPath: connector?.rowsPath ?? "",
    authHeader: connector?.authHeader ?? "", secret: "", trackerId: connector?.trackerId ?? "", everyMinutes: String(connector?.everyMinutes ?? 1440), active: connector?.active ?? true,
    columns: Object.fromEntries((connector?.mapping ?? []).map((m) => [m.to, m.from])) as Record<string, string>,
  }));
  const set = (patch: Partial<typeof v>) => setValues((now) => ({ ...now, ...patch }));
  const { busy, error, run } = useSubmit();
  const loaded = useLoad<TrackerData>(v.trackerId ? `/api/v1/trackers?id=${encodeURIComponent(v.trackerId)}` : null);
  const tracker = loaded.data?.tracker.id === v.trackerId ? loaded.data.tracker : null;
  const fields = tracker?.fields.filter((f) => f.type !== "formula") ?? [];
  const usable = (trackers ?? []).filter((t) => (t.level === "manage" && !t.archivedAt) || t.id === v.trackerId);
  const pull = v.kind === "pull";
  const save = () =>
    run(async () => {
      const mapping = fields.map((f) => ({ from: (v.columns[f.key] ?? "").trim(), to: f.key })).filter((m) => m.from);
      const reply = await api<{ id: string; token?: string | null }>("/api/v1/connectors", "POST", {
        id: connector?.id, name: v.name, kind: v.kind, url: pull ? v.url : "", format: v.format, rowsPath: v.format === "json" ? v.rowsPath : "", authHeader: pull ? v.authHeader : "",
        secret: pull && v.secret ? v.secret : undefined, trackerId: v.trackerId, mapping, everyMinutes: Number(v.everyMinutes), active: v.active,
      });
      await onSaved(reply.id, reply.token ?? null);
    });
  return (
    <Drawer open onClose={onClose} title={connector ? "Edit connection" : "New connection"}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {connector ? <p className="text-sm text-[var(--ink-2)]">Saving makes you the owner. Future runs use your access.</p> : null}
        <Field label="Name" required maxLength={120} value={v.name} onChange={(e) => set({ name: e.target.value })} />
        <SelectField label="Type" disabled={Boolean(connector)} hint={pull ? "Titan asks the other system for data on a timetable." : "The other system sends data to Titan."} value={v.kind} onChange={(e) => set({ kind: e.target.value as Connector["kind"] })}>
          <option value="pull">Titan fetches from an address</option>
          <option value="webhook">Webhook</option>
        </SelectField>
        {pull ? (
          <>
            <Field label="Source address" type="url" required maxLength={2000} hint="Must start with https://." value={v.url} onChange={(e) => set({ url: e.target.value })} />
            <Field label="Access key (optional)" type="password" autoComplete="new-password" maxLength={4000} value={v.secret} onChange={(e) => set({ secret: e.target.value })}
              hint={connector?.hasSecret ? "A key is stored. Leave blank to keep it. Enter it again if the address changes." : "Sent exactly as typed. Include a word such as Bearer if the other system needs it."} />
            <Field label="Key header name (optional)" maxLength={60} pattern="[A-Za-z0-9\-]*" hint="Authorization is used if blank." value={v.authHeader} onChange={(e) => set({ authHeader: e.target.value })} />
          </>
        ) : null}
        <SelectField label="Data format" value={v.format} onChange={(e) => set({ format: e.target.value as Connector["format"] })}>
          <option value="json">JSON</option>
          <option value="csv">CSV</option>
        </SelectField>
        {v.format === "json" ? <Field label="Where the list is (optional)" maxLength={200} hint="For example data.items. Leave blank if the data is itself the list." value={v.rowsPath} onChange={(e) => set({ rowsPath: e.target.value })} /> : null}
        {pull ? <Field label="Fetch every (minutes)" type="number" required min={15} max={44640} hint="At least 15. 1440 is once a day." value={v.everyMinutes} onChange={(e) => set({ everyMinutes: e.target.value })} /> : null}
        <SelectField label="Tracker" required hint="You can choose trackers you manage. The tracker needs a key column." value={v.trackerId} onChange={(e) => set({ trackerId: e.target.value, columns: {} })}>
          <option value="">{trackers ? "Choose" : "Loading..."}</option>
          {usable.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
        <FormError message={loaded.error} />
        {tracker && !tracker.keyField ? (
          <p role="status" className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">
            This tracker has no key column. <Link href={`/trackers?id=${encodeURIComponent(tracker.id)}`} className="underline">Set one in the tracker</Link> first. Without it, each run would add the same rows again.
          </p>
        ) : null}
        {tracker ? (
          <fieldset className="min-w-0 space-y-3 rounded-xl border border-[var(--line)] p-3">
            <legend className="px-1 text-sm font-medium">Match the columns</legend>
            <p className="text-xs text-[var(--ink-3)]">Type the name used in the source data beside each tracker column. Leave blank to skip it. The key column matches rows already there, so it is required.</p>
            {fields.map((f) => (
              <Field key={f.key} label={`Source column for ${f.label}${f.key === tracker.keyField ? " (key column)" : ""}`} maxLength={200} required={f.key === tracker.keyField} value={v.columns[f.key] ?? ""} onChange={(e) => set({ columns: { ...v.columns, [f.key]: e.target.value } })} />
            ))}
          </fieldset>
        ) : null}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!v.active} onChange={(e) => set({ active: !e.target.checked })} />
          Pause this connection
        </label>
        <FormError message={error} />
        <SubmitButton busy={busy || Boolean(v.trackerId && !tracker)} className="btn btn-primary">{connector ? "Save connection" : "Create connection"}</SubmitButton>
      </form>
    </Drawer>
  );
}
