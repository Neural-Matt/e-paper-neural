"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { EmptyRow, LoadState, TableCard } from "@/components/admin/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { useLoad } from "@/components/issues/shared";
import { MeetingForm } from "@/components/meetings/MeetingForm";
import { MeetingView } from "@/components/meetings/MeetingView";
import { attendanceLabels, minutesLabels, MeetingSummary, whenIn } from "@/components/meetings/model";
import { PageHeader } from "@/components/ui/PageHeader";
import { scopeFor } from "@/server/permissions";
import { useDemoStore } from "@/state/demo-store";
import type { WorkspacePayload } from "@/state/shared-sync";

const cell = "px-4 py-2.5 text-[var(--ink-2)]";

function MeetingList({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const { data, at, error, reload } = useLoad<{ meetings: MeetingSummary[] }>("/api/v1/meetings");
  const [arranging, setArranging] = useState(false);
  const zone = shared.tenant.timezone;
  const all = data?.meetings ?? [];
  const isUpcoming = (m: MeetingSummary) => m.status === "scheduled" && new Date(m.startsAt).getTime() + m.minutes * 60_000 >= at;
  const toApprove = all.filter((m) => m.toApprove);
  const tables: Array<[string, MeetingSummary[], string]> = [
    ["Upcoming", all.filter(isUpcoming).reverse(), "No meetings coming up."],
    ["Past", all.filter((m) => !isUpcoming(m)), "No past meetings."],
  ];
  // Arranging needs sight of colleagues, which outside people do not have.
  const mayArrange = scopeFor(shared.member.permissions, "users", "read") === "all";

  return (
    <div className="space-y-5">
      <PageHeader title="Meetings" description="Agendas, decisions, actions and minutes. Only the people in a meeting can see it." actions={mayArrange ? <button type="button" className="btn btn-primary" onClick={() => setArranging(true)}>Arrange a meeting</button> : null} />
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <>
          <FormError message={error} />
          {toApprove.length ? (
            <section className="card card-pad space-y-1 text-sm">
              <h3 className="font-semibold">Minutes for you to approve</h3>
              {toApprove.map((m) => <p key={m.id}><Link href={`/meetings?id=${encodeURIComponent(m.id)}`} className="font-medium underline">{m.title}</Link>, {whenIn(m.startsAt, zone)}</p>)}
            </section>
          ) : null}
          {tables.map(([title, rows, none]) => (
            <TableCard key={title} title={title} description={`Times are in ${zone}.`} head={["When", "Meeting", "Organiser", "People", "You", "State"]}>
              {rows.map((m) => (
                <tr key={m.id} className="border-t border-[var(--line)] row-hover">
                  <td className={`${cell} whitespace-nowrap`}>{whenIn(m.startsAt, zone)}</td>
                  <th scope="row" className="min-w-52 px-4 py-2.5 font-medium"><Link href={`/meetings?id=${encodeURIComponent(m.id)}`} className="hover:underline">{m.title}</Link></th>
                  <td className={cell}>{m.organiser}</td>
                  <td className={cell}>{m.people}</td>
                  <td className={cell}>{m.attendance ? attendanceLabels[m.attendance] : "Approver"}</td>
                  <td className={cell}>{m.status === "cancelled" ? "Cancelled" : m.status === "held" ? minutesLabels[m.minutesStatus] : "Scheduled"}</td>
                </tr>
              ))}
              {!rows.length ? <EmptyRow columns={6}>{none}</EmptyRow> : null}
            </TableCard>
          ))}
        </>
      )}
      {arranging ? <MeetingForm shared={shared} onClose={() => setArranging(false)} onSaved={async (id) => { setArranging(false); router.push(`/meetings?id=${encodeURIComponent(id)}`); }} /> : null}
    </div>
  );
}

function Meetings({ shared }: { shared: WorkspacePayload }) {
  const id = useSearchParams().get("id");
  return id ? <MeetingView key={id} id={id} shared={shared} /> : <MeetingList shared={shared} />;
}

export default function MeetingsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Meetings">Meetings are for shared workspaces, where people sign in and agree agendas, actions and minutes together.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Meetings shared={shared} />
    </Suspense>
  );
}
