"use client";

import Link from "next/link";
import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState, SelectField } from "@/components/admin/shared";
import { useLoad } from "@/components/issues/shared";
import { num } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { departmentsOf, figure, KpiItem, mayWriteKpis, myDepartment, ratingChip, ratingLabels, Scorecard } from "./shared";

const subjects = ["company", "department", "team", "individual", "project", "client"];
const subjectLabel = (s: string) => s[0].toUpperCase() + s.slice(1);

function CardForm({ card, kpis, shared, onClose, onSaved }: { card: Scorecard | null; kpis: KpiItem[]; shared: WorkspacePayload; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(card?.name ?? "");
  const [subject, setSubject] = useState(card?.subject ?? "department");
  const [department, setDepartment] = useState(card ? (card.department ?? "") : myDepartment(shared));
  const [memberId, setMember] = useState(card?.memberId ?? "");
  const [health, setHealth] = useState(card?.isHealth ?? false);
  const [weights, setWeights] = useState<Record<string, string>>(() => Object.fromEntries((card?.items ?? []).map((i) => [i.kpiId, String(i.weight)])));
  const [search, setSearch] = useState("");
  const { busy, error, setError, run } = useSubmit();
  const all = shared.member.permissions.resources.performance?.write === "all";
  // A card may hold KPIs this person cannot see; they are listed so that saving does not silently drop them.
  const options = [...kpis.map((k) => ({ id: k.id, name: k.name, weight: k.weight })), ...(card?.items ?? []).filter((i) => !kpis.some((k) => k.id === i.kpiId)).map((i) => ({ id: i.kpiId, name: i.name, weight: i.weight }))];
  const shown = options.filter((o) => o.id in weights || o.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <Drawer open onClose={onClose} title={card ? "Edit scorecard" : "New scorecard"}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const items = Object.entries(weights).map(([kpiId, weight]) => ({ kpiId, weight: Number(weight) }));
          if (!items.length) return setError("Add at least one KPI.");
          void run(async () => {
            await api("/api/v1/scorecards", "POST", { id: card?.id, version: card?.version, name, subject, department, memberId: memberId || null, items, isHealth: subject === "company" && health });
            await onSaved();
          });
        }}
      >
        <Field label="Name" required maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Scorecard for" value={subject} onChange={(e) => setSubject(e.target.value)}>{subjects.map((s) => <option key={s} value={s}>{subjectLabel(s)}</option>)}</SelectField>
        <SelectField label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">Company-wide</option>
          {departmentsOf(shared).map((d) => <option key={d}>{d}</option>)}
        </SelectField>
        {subject === "individual" ? (
          <SelectField label="Person" required value={memberId} onChange={(e) => setMember(e.target.value)}>
            <option value="">Choose</option>
            {shared.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </SelectField>
        ) : null}
        {subject === "company" && all ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={health} onChange={(e) => setHealth(e.target.checked)} /> Use this as company health</label> : null}
        <fieldset className="space-y-1">
          <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">KPIs and their weights</legend>
          {options.length > 8 ? <input className="input" aria-label="Search KPIs" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} /> : null}
          {shown.map((o) => (
            <div key={o.id} className="flex items-center gap-2 text-sm">
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="checkbox" checked={o.id in weights}
                  onChange={(e) => {
                    const next = { ...weights };
                    if (e.target.checked) next[o.id] = String(o.weight);
                    else delete next[o.id];
                    setWeights(next);
                  }}
                />
                <span className="min-w-0 break-words">{o.name}</span>
              </label>
              {o.id in weights ? <input className="input !w-24" type="number" min={0.01} max={1000} step="any" required aria-label={`Weight of ${o.name}`} value={weights[o.id]} onChange={(e) => setWeights({ ...weights, [o.id]: e.target.value })} /> : null}
            </div>
          ))}
          {!options.length ? <p className="text-xs text-[var(--ink-3)]">Create a KPI first.</p> : null}
        </fieldset>
        <FormError message={error} />
        <SubmitButton busy={busy} className="btn btn-primary">{card ? "Save" : "Create scorecard"}</SubmitButton>
      </form>
    </Drawer>
  );
}

function Card({ card, onEdit, onDelete, busy }: { card: Scorecard; onEdit: () => void; onDelete: () => void; busy: boolean }) {
  const total = card.items.reduce((s, i) => s + i.weight, 0);
  const missing = card.items.filter((i) => card.missing.includes(i.kpiId));
  return (
    <article className="card overflow-hidden">
      <div className="space-y-1 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto font-semibold">{card.name}</h3>
          {card.isHealth ? <span className="chip chip-ai">Company health</span> : null}
          <span className="chip">{subjectLabel(card.subject)}{card.member ? `: ${card.member}` : card.department ? `: ${card.department}` : ""}</span>
          {card.can ? <><button type="button" className="btn btn-sm" onClick={onEdit}>Edit</button><button type="button" className="btn btn-sm" disabled={busy} onClick={onDelete}>Delete</button></> : null}
        </div>
        <p className="text-3xl font-semibold">{card.score === null ? "—" : `${num(card.score)}%`}</p>
        <p className="text-sm text-[var(--ink-2)]">{card.score === null ? "No score yet: no KPI has a current figure." : `Based on ${card.coverage}% of the weighting.`}</p>
        {missing.length ? <p className="text-sm text-[var(--warn-ink)]">Left out, with no current figure or no percentage of target: {missing.map((i) => i.name).join(", ")}.</p> : null}
        <p className="text-xs text-[var(--ink-3)]">The score is the average percentage of target reached by the KPIs that can be counted, each in proportion to its weight.</p>
      </div>
      <div className="overflow-x-auto border-t border-[var(--line)]">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--ink-3)]">
            <tr>{["KPI", "Weight", "Latest", "Target", "Of target", "Rating"].map((h) => <th key={h} scope="col" className="px-4 py-2 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {card.items.map((i) => (
              <tr key={i.kpiId} className="border-t border-[var(--line)]">
                <th scope="row" className="min-w-40 px-4 py-2 font-medium"><Link href={`/kpis?id=${encodeURIComponent(i.kpiId)}`} className="hover:underline">{i.name}</Link></th>
                <td className="whitespace-nowrap px-4 py-2">{num(i.weight)} ({Math.round((i.weight / total) * 100)}%)</td>
                <td className="whitespace-nowrap px-4 py-2">{i.missing ? "No figure for this period" : figure(i.value, i.unit)}</td>
                <td className="whitespace-nowrap px-4 py-2">{figure(i.target, i.unit)}</td>
                <td className="px-4 py-2">{i.achievement === null ? "—" : `${num(i.achievement)}%`}</td>
                <td className="px-4 py-2">{i.rating ? <span className={ratingChip[i.rating]}>{ratingLabels[i.rating]}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

export function Scorecards({ kpis, shared }: { kpis: KpiItem[]; shared: WorkspacePayload }) {
  const { data, error, reload } = useLoad<{ scorecards: Scorecard[] }>("/api/v1/scorecards");
  const [editing, setEditing] = useState<{ card: Scorecard | null } | null>(null);
  const removal = useSubmit();
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  return (
    <div className="space-y-4">
      {mayWriteKpis(shared) ? <button type="button" className="btn btn-primary" onClick={() => setEditing({ card: null })}>New scorecard</button> : null}
      <FormError message={error ?? removal.error} />
      {data.scorecards.map((c) => (
        <Card
          key={c.id} card={c} busy={removal.busy} onEdit={() => setEditing({ card: c })}
          onDelete={() => {
            if (window.confirm(`Delete the scorecard "${c.name}"? The KPIs stay.`)) void removal.run(async () => { await api("/api/v1/scorecards", "DELETE", { id: c.id }); await reload(); });
          }}
        />
      ))}
      {!data.scorecards.length ? <p className="card card-pad text-sm text-[var(--ink-3)]">No scorecards yet.</p> : null}
      {editing ? <CardForm card={editing.card} kpis={kpis} shared={shared} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} /> : null}
    </div>
  );
}
