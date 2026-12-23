"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { EmptyRow, LoadState, TableCard } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { useLoad } from "@/components/issues/shared";
import { money } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { RequestItem, statusChip, statusLabels, Workflow } from "./model";
import { RequestDrawer } from "./RequestDrawer";
import { RequestForm } from "./RequestForm";

export type ListTab = "for-me" | "mine" | "all";
const cell = "px-4 py-2.5 text-[var(--ink-2)]";

export function RequestList({ tab, openId, shared }: { tab: ListTab; openId: string | null; shared: WorkspacePayload }) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { data, error, reload } = useLoad<{ requests: RequestItem[] }>("/api/v1/requests");
  const forms = useLoad<{ workflows: Workflow[] }>(tab === "mine" ? "/api/v1/workflows" : null);
  const [starting, setStarting] = useState<Workflow | null>(null);
  const me = shared.member.id;
  const href = (id?: string) => `/approvals?tab=${tab}${id ? `&id=${encodeURIComponent(id)}` : ""}`;
  const all = data?.requests ?? [];
  const rows =
    tab === "for-me" ? all.filter((r) => r.myTurn && r.requester_id !== me && r.status === "open")
    : tab === "mine" ? all.filter((r) => r.requester_id === me)
    : [...all].sort((a, b) => Number(b.status === "needs_attention") - Number(a.status === "needs_attention"));
  const available = (forms.data?.workflows ?? []).filter((w) => w.kind === "request" && w.active);

  return (
    <div className="space-y-4">
      {tab === "mine" ? (
        <section className="card card-pad space-y-2">
          <h3 className="text-sm font-semibold">Start a request</h3>
          {!forms.data ? (
            <LoadState error={forms.error} retry={() => void forms.reload()} />
          ) : available.length ? (
            <div className="flex flex-wrap gap-2">
              {available.map((w) => <button key={w.id} type="button" className="btn max-w-full whitespace-normal text-left" title={w.description || undefined} onClick={() => setStarting(w)}>{w.name}</button>)}
            </div>
          ) : (
            <p className="text-sm text-[var(--ink-3)]">There are no request forms yet. Someone who manages workflows can add them.</p>
          )}
        </section>
      ) : null}
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <>
          <FormError message={error} />
          <TableCard title={tab === "for-me" ? "Waiting for you" : tab === "mine" ? "My requests" : "All requests"} head={["Reference", "Request", "Asked by", "Amount", "Started", "State"]}>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-[var(--line)] row-hover">
                <td className={`${cell} whitespace-nowrap`}>{r.ref}</td>
                <th scope="row" className="min-w-52 px-4 py-2.5 font-medium">
                  <Link href={href(r.id)} scroll={false} className="hover:underline">{r.name}</Link>
                  {tab === "for-me" && r.onBehalfOf ? <span className="block text-xs font-normal text-[var(--ink-3)]">On behalf of {r.onBehalfOf}</span> : null}
                  {r.problem ? <span className="block text-xs font-normal text-[var(--critical-ink)]">{r.problem}</span> : null}
                </th>
                <td className={cell}>{r.requester ?? "Automatic"}</td>
                <td className={`${cell} whitespace-nowrap`}>{r.amount === null ? "—" : money(r.amount, r.currency)}</td>
                <td className={`${cell} whitespace-nowrap`}>{formatDay(r.createdAt)}</td>
                <td className={cell}>
                  <span className={statusChip(r.status)}>{statusLabels[r.status]}</span>
                  {r.status === "open" ? <span className="block text-xs text-[var(--ink-3)]">Step {r.step + 1} of {r.steps.length}: {r.steps[r.step]?.name}</span> : null}
                </td>
              </tr>
            ))}
            {!rows.length ? <EmptyRow columns={6}>{tab === "for-me" ? "Nothing is waiting for you." : "No requests yet."}</EmptyRow> : null}
          </TableCard>
        </>
      )}
      {starting ? (
        <Drawer open onClose={() => setStarting(null)} title={starting.name} subtitle={starting.description || undefined}>
          <RequestForm
            key={starting.id} fields={starting.fields} currency={starting.currency} shared={shared} submitLabel="Send request" onCancel={() => setStarting(null)}
            onSubmit={async (values) => {
              const made = await api<{ id: string; ref: string }>("/api/v1/requests", "POST", { action: "start", workflowId: starting.id, data: values });
              pushToast(`Sent ${made.ref}`);
              setStarting(null);
              await reload();
              router.replace(href(made.id), { scroll: false });
            }}
          />
        </Drawer>
      ) : null}
      {openId && !starting ? <RequestDrawer key={openId} id={openId} shared={shared} onChanged={reload} onClose={() => router.replace(href(), { scroll: false })} /> : null}
    </div>
  );
}
