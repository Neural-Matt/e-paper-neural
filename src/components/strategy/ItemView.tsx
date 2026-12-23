"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { formatWhen, TextArea } from "@/components/issues/shared";
import { figure } from "@/components/kpis/shared";
import { money, num } from "@/components/trackers/ui";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Bars } from "./Bars";
import { Item, itemLink, kindLabels, perspectiveLabels, Status, statusChip, statusLabels } from "./model";

export function ItemView({ item, items, shared, reload, onEdit, onAdd }: { item: Item; items: Item[]; shared: WorkspacePayload; reload: () => Promise<void>; onEdit: () => void; onAdd: () => void }) {
  const router = useRouter();
  const { busy, error, run } = useSubmit();
  const { pushToast } = useToast();
  const [reviewing, setReviewing] = useState(false);
  const [review, setReview] = useState({ status: item.status, note: "", nextReview: "" });
  const f = item.facts;
  const by = (id: string) => items.find((i) => i.id === id);
  const parent = item.parent_id ? by(item.parent_id) : undefined;
  const children = items.filter((i) => i.parent_id === item.id);
  const mayReview = item.can.edit || item.owner_id === shared.member.id;
  const amount = (n: number | null | undefined) => (n === null || n === undefined ? "Not given" : f.currency ? money(n, f.currency) : num(n));
  const workLink = (id: string) => (item.project_ids.includes(id) ? `/projects?project=${encodeURIComponent(id)}` : `/commitments?id=${encodeURIComponent(id)}`);

  const send = (body: Record<string, unknown>, done: string, after: () => void) => {
    if (busy) return;
    void run(async () => {
      await api("/api/v1/strategy", "PATCH", { id: item.id, ...body });
      pushToast(done);
      after();
      await reload();
    });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send({ action: "review", status: review.status, note: review.note, nextReview: review.nextReview || null }, "Review recorded", () => { setReviewing(false); setReview((r) => ({ ...r, note: "", nextReview: "" })); });
  };
  const facts: Array<[string, string]> = [
    ["Owner", item.owner ?? "No owner"], ["Department", item.department || "None"], ["Perspective", item.perspective ? perspectiveLabels[item.perspective] : "None"],
    ["Starts", formatDay(item.starts_on)], ["Ends", formatDay(item.ends_on)], ["Next review", formatDay(item.review_on)],
    ["Budget", amount(f.budget)], ["Spent", amount(f.spent)],
    ["Start, target, actual", [f.start, f.target, f.actual].map((v) => (v === null || v === undefined ? "—" : `${num(v)}${f.unit ? ` ${f.unit}` : ""}`)).join(" / ")],
  ];
  if (f.likelihood || f.impact || item.kind === "risk") facts.push(["Risk (likelihood × impact)", f.likelihood && f.impact ? `${f.likelihood} × ${f.impact} = ${f.likelihood * f.impact} of 25` : "Not fully assessed"]);
  const texts: Array<[string, string | undefined]> = [["Description", item.description], ["Intended result", f.expected], ["Mitigation", f.mitigation], ["Evidence", f.evidence]];

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <Link href="/strategy" className="btn btn-sm">All strategy</Link>
      <PageHeader title={item.title} actions={<>
        {item.can.edit ? <button type="button" className="btn" onClick={onEdit}>Change</button> : null}
        {item.can.edit ? <button type="button" className="btn" onClick={onAdd}>Add below</button> : null}
        {mayReview ? <button type="button" className="btn btn-primary" aria-expanded={reviewing} onClick={() => setReviewing(!reviewing)}>Review</button> : null}
        {item.can.edit ? <button type="button" className="btn" disabled={busy} onClick={() => { if (window.confirm("Archive this item? It will no longer be shown.")) send({ action: "archive" }, "Archived", () => router.push("/strategy")); }}>Archive</button> : null}
      </>} />
      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="chip">{kindLabels[item.kind]}</span>
        <span className={statusChip(item.status)}>{statusLabels[item.status]}</span>
        {parent ? <span>Below <Link href={itemLink(parent.id)} className="underline">{parent.title}</Link></span> : null}
      </div>
      <FormError message={error} />
      {reviewing ? (
        <form onSubmit={submit} className="card card-pad space-y-3">
          <SelectField label="Status now" value={review.status} onChange={(e) => setReview({ ...review, status: e.target.value as Status })}>
            {Object.entries(statusLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
          <TextArea label="What the review found" autoFocus required minLength={3} maxLength={4000} value={review.note} onChange={(e) => setReview({ ...review, note: e.target.value })} />
          <Field label="Next review (optional)" type="date" value={review.nextReview} onChange={(e) => setReview({ ...review, nextReview: e.target.value })} />
          <SubmitButton busy={busy} className="btn btn-primary">Record review</SubmitButton>
        </form>
      ) : null}
      <section className="card card-pad space-y-4">
        <Bars item={item} />
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          {facts.map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--ink-3)]">{label}</dt><dd className="font-medium">{value}</dd></div>)}
        </dl>
        {texts.filter(([, v]) => v).map(([label, value]) => <div key={label} className="text-sm"><h3 className="text-xs text-[var(--ink-3)]">{label}</h3><p className="whitespace-pre-wrap">{value}</p></div>)}
      </section>
      <section className="card card-pad space-y-2 text-sm">
        <h3 className="font-semibold">Linked</h3>
        <ul className="space-y-1">
          {item.kpis.map((k, i) => <li key={`k${i}`}>KPI: <Link href="/kpis" className="underline">{k.name}</Link>, {k.value === null || k.value === undefined ? "no figure" : figure(k.value, k.unit)}{k.achievement === null ? "" : ` (${Math.round(k.achievement)}% of target)`}</li>)}
          {item.work.map((w) => <li key={w.id}>{item.project_ids.includes(w.id) ? "Project" : "Commitment"}: <Link href={workLink(w.id)} className="underline">{w.title}</Link>, {w.progress === null ? "no progress given" : `${w.progress}%`}</li>)}
        </ul>
        {!item.kpis.length && !item.work.length ? <p className="text-[var(--ink-3)]">Nothing linked that you can see.</p> : null}
        {item.hiddenLinks ? <p className="text-[var(--warn-ink)]">{item.hiddenLinks} linked {item.hiddenLinks === 1 ? "item is" : "items are"} not visible to you.</p> : null}
        {item.depends_on.length ? <p>Depends on: {item.depends_on.map((d, i) => <span key={d}>{i ? ", " : ""}<Link href={itemLink(d)} className="underline">{by(d)?.title ?? "another item"}</Link></span>)}</p> : null}
        {children.length ? <p>Below this: {children.map((c, i) => <span key={c.id}>{i ? ", " : ""}<Link href={itemLink(c.id)} className="underline">{c.title}</Link></span>)}</p> : null}
      </section>
      <section className="card card-pad space-y-2 text-sm">
        <h3 className="font-semibold">Reviews</h3>
        <ol className="space-y-2">
          {item.reviews.map((r, i) => (
            <li key={i} className="border-l-2 border-[var(--line)] pl-3">
              <p>{r.by ?? "Titan"}: {statusLabels[r.detail.from!] ?? ""} → {statusLabels[r.detail.to!] ?? ""}</p>
              <p className="whitespace-pre-wrap text-[var(--ink-2)]">{r.detail.note}</p>
              <p className="text-xs text-[var(--ink-3)]">{formatWhen(r.at, shared.tenant.timezone)}</p>
            </li>
          ))}
        </ol>
        {!item.reviews.length ? <p className="text-[var(--ink-3)]">No reviews yet.</p> : null}
      </section>
    </div>
  );
}
