"use client";

import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { CheckList } from "@/components/commitments/fields";
import { formatDay } from "@/components/commitments/shared";
import { useExport } from "@/components/data/use-export";
import { Issue, TextArea, useLoad } from "@/components/issues/shared";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { PackReport } from "./PackReport";
import { Contract, Pack } from "./shared";

export const packState = (p: Pack) => (p.withdrawnAt ? "Withdrawn" : p.publishedAt ? `Shared ${formatDay(p.publishedAt)}` : "Not shared");

function Prepare({ contract, today, onDone }: { contract: Contract; today: string; onDone: (id: string) => Promise<void> }) {
  const first = contract.start_date.slice(0, 7), last = contract.end_date.slice(0, 7);
  const clamp = (m: string) => (m < first ? first : m > last ? last : m);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [from, setFrom] = useState(clamp(today.slice(0, 7)));
  const [to, setTo] = useState(clamp(today.slice(0, 7)));
  const [kpiIds, setKpis] = useState<string[]>([]);
  const [issueIds, setIssues] = useState<string[]>([]);
  const [includeMoney, setMoney] = useState(false);
  const { data, error: issueError } = useLoad<{ issues: Issue[] }>("/api/v1/issues");
  const { busy, error, run } = useSubmit();
  return (
    <form
      className="card card-pad space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const { id } = await api<{ id: string }>("/api/v1/contracts/packs", "POST", { action: "prepare", contractId: contract.id, title, summary, from, to, kpiIds, issueIds, includeMoney });
          await onDone(id);
        });
      }}
    >
      <h4 className="text-sm font-semibold">Prepare a client pack</h4>
      <Field label="Title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From month" type="month" required min={first} max={last} value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field label="To month" type="month" required min={from} max={last} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <TextArea label="Summary for the client" maxLength={8000} value={summary} onChange={(e) => setSummary(e.target.value)} />
      <CheckList legend="KPIs to include" options={contract.kpis.map((k) => ({ id: k.id, label: k.name }))} value={kpiIds} onChange={setKpis} />
      <CheckList legend="Issues to include" hint="Confidential reports are never offered." options={(data?.issues ?? []).filter((i) => !i.confidential).map((i) => ({ id: i.id, label: `${i.ref}: ${i.title}` }))} value={issueIds} onChange={setIssues} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeMoney} onChange={(e) => setMoney(e.target.checked)} /> Include amounts invoiced and paid</label>
      <FormError message={error ?? issueError} />
      <SubmitButton busy={busy} className="btn btn-primary">Prepare and preview</SubmitButton>
    </form>
  );
}

export function PackPreview({ contract, pack, shared, reload, onClose }: { contract: Contract; pack: Pack; shared: WorkspacePayload; reload: () => Promise<void>; onClose: () => void }) {
  const { busy, error, run } = useSubmit();
  const exporter = useExport();
  const names = contract.portal_members.map((id) => shared.members.find((m) => m.id === id)?.name ?? "a client user not listed to you");
  const change = (action: "publish" | "withdraw", question: string) => {
    if (window.confirm(question)) void run(async () => { await api("/api/v1/contracts/packs", "POST", { action, packId: pack.id }); await reload(); });
  };
  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-sm" onClick={onClose}>Back to the contract</button>
        <span className="chip">{packState(pack)}</span>
        {exporter.allowed ? <button type="button" className="btn btn-sm" onClick={() => void exporter.print(pack.title)}>Print or save as PDF</button> : null}
        {contract.can.edit && !pack.publishedAt && !pack.withdrawnAt ? (
          <button type="button" className="btn btn-sm btn-primary" disabled={busy || !names.length} onClick={() => change("publish", `Share "${pack.title}" with ${names.join(", ")}? They will see exactly what is on this page.`)}>Publish</button>
        ) : null}
        {contract.can.edit && !pack.withdrawnAt ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => change("withdraw", `Withdraw "${pack.title}"? The client will no longer see it, and it cannot be shared again.`)}>Withdraw</button> : null}
      </div>
      <p className="no-print text-sm text-[var(--ink-2)]">
        {names.length ? `Client users on this contract: ${names.join(", ")}.` : "No client users are named on this contract, so there is nobody to share with. Add them by editing the contract."}
      </p>
      <FormError message={error} />
      <PackReport title={pack.title} content={pack.content} />
    </div>
  );
}

export function PackList({ contract, today, reload, onOpen }: { contract: Contract; today: string; reload: () => Promise<void>; onOpen: (id: string) => void }) {
  const [preparing, setPreparing] = useState(false);
  return (
    <section className="space-y-3">
      <div className="card card-pad space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-sm font-semibold">Client packs</h3>
          {contract.can.edit ? <button type="button" className="btn btn-sm" aria-expanded={preparing} onClick={() => setPreparing(!preparing)}>{preparing ? "Cancel" : "Prepare a pack"}</button> : null}
        </div>
        {contract.packs.map((p) => (
          <p key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className="text-left font-medium underline" onClick={() => onOpen(p.id)}>{p.title}</button>
            <span className="chip">{packState(p)}</span>
          </p>
        ))}
        {!contract.packs.length ? <p className="text-sm text-[var(--ink-3)]">No packs yet.</p> : null}
      </div>
      {preparing ? <Prepare contract={contract} today={today} onDone={async (id) => { await reload(); setPreparing(false); onOpen(id); }} /> : null}
    </section>
  );
}
