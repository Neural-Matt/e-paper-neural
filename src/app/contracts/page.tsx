"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { EmptyRow, LoadState, TableCard } from "@/components/admin/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { formatDay } from "@/components/commitments/shared";
import { ContractDetail } from "@/components/contracts/ContractDetail";
import { ContractForm } from "@/components/contracts/ContractForm";
import { Contract, mayWriteContracts, statusLabels } from "@/components/contracts/shared";
import { useLoad } from "@/components/issues/shared";
import { money } from "@/components/trackers/ui";
import { PageHeader } from "@/components/ui/PageHeader";
import type { WorkspacePayload } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

const cell = "px-4 py-2.5 text-[var(--ink-2)]";

function Contracts({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const { data, error, reload } = useLoad<{ contracts: Contract[] }>("/api/v1/contracts");
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");

  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  if (id) {
    const opened = data.contracts.find((c) => c.id === id);
    return opened ? (
      <><FormError message={error} /><ContractDetail key={opened.id} contract={opened} shared={shared} reload={reload} /></>
    ) : (
      <div className="card card-pad space-y-3 text-sm">
        <p>This contract is not available. You may no longer have access to it.</p>
        <Link href="/contracts" className="btn">All contracts</Link>
      </div>
    );
  }
  const words = search.trim().toLowerCase();
  const rows = data.contracts.filter((c) => !words || `${c.ref} ${c.title} ${c.client}`.toLowerCase().includes(words));
  return (
    <div className="space-y-5">
      <PageHeader title="Contracts" description="What was agreed, what was delivered and what has been paid." actions={mayWriteContracts(shared) ? <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New contract</button> : null} />
      <FormError message={error} />
      <input type="search" className="input max-w-md" aria-label="Search contracts" placeholder="Search by client, title or reference" value={search} onChange={(e) => setSearch(e.target.value)} />
      <TableCard title="Contracts" head={["Contract", "Client", "End date", "Give notice by", "Value", "Outstanding", "Renewal"]}>
        {rows.map((c) => (
          <tr key={c.id} className="border-t border-[var(--line)] align-top row-hover">
            <th scope="row" className="min-w-48 px-4 py-2.5 font-medium">
              <Link href={`/contracts?id=${encodeURIComponent(c.id)}`} className="hover:underline">{c.title}</Link>
              <span className="block text-xs font-normal text-[var(--ink-3)]">{c.ref} · {statusLabels[c.status]}</span>
            </th>
            <td className={cell}>{c.client}</td>
            <td className={`${cell} whitespace-nowrap`}>{formatDay(c.end_date)}</td>
            <td className={`${cell} whitespace-nowrap`}>{formatDay(c.noticeBy)}</td>
            <td className={`${cell} whitespace-nowrap`}>{c.value === null ? "—" : money(c.value, c.currency)}</td>
            <td className={`${cell} whitespace-nowrap`}>{c.outstanding === null ? "—" : money(c.outstanding, c.currency)}</td>
            <td className="min-w-56 px-4 py-2.5">
              {c.renewalRisk.length ? <ul className="space-y-1 text-xs text-[var(--warn-ink)]">{c.renewalRisk.map((r) => <li key={r}>{r}</li>)}</ul> : <span className="text-[var(--ink-3)]">Nothing to flag</span>}
            </td>
          </tr>
        ))}
        {!rows.length ? <EmptyRow columns={7}>{words ? "Nothing matches your search." : "No contracts yet, or none that you can see."}</EmptyRow> : null}
      </TableCard>
      {creating ? <ContractForm contract={null} shared={shared} onClose={() => setCreating(false)} onSaved={async (made) => { await reload(); setCreating(false); router.push(`/contracts?id=${encodeURIComponent(made)}`); }} /> : null}
    </div>
  );
}

export default function ContractsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Contracts">Contracts are for shared workspaces, where delivery, checking and finance are done by different people.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Contracts shared={shared} />
    </Suspense>
  );
}
