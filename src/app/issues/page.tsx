"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { EmptyRow, LoadState, TableCard } from "@/components/admin/shared";
import { FormError } from "@/components/account/AccountShell";
import { IssueDrawer } from "@/components/issues/IssueDrawer";
import { RaiseIssueDrawer } from "@/components/issues/RaiseIssue";
import { formatWhen, isLate, isOpen, Issue, severityChip, severityLabels, statusLabel, useLoad } from "@/components/issues/shared";
import { Trends } from "@/components/issues/Trends";
import { Drawer } from "@/components/ui/Drawer";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

const DAY = 86_400_000;
const filters: Array<{ id: string; label: string; match: (i: Issue, now: number) => boolean }> = [
  { id: "open", label: "All open", match: isOpen },
  { id: "new", label: "New", match: (i, now) => isOpen(i) && now - Date.parse(i.created_at) < DAY },
  { id: "unassigned", label: "Unassigned", match: (i) => isOpen(i) && !i.owner_id },
  { id: "critical", label: "Critical", match: (i) => isOpen(i) && i.severity === "P1" },
  { id: "ack", label: "Awaiting acknowledgement", match: (i) => i.status === "raised" },
  { id: "near", label: "Close to deadline", match: (i) => i.nearBreach },
  { id: "late", label: "Late", match: isLate },
  { id: "escalated", label: "Escalated", match: (i) => isOpen(i) && i.escalated },
  { id: "resolved", label: "Waiting to be checked", match: (i) => i.status === "resolved" },
  { id: "closed", label: "Closed", match: (i) => !isOpen(i) },
];
const cell = "px-4 py-2.5 text-[var(--ink-2)]";

function NextDeadline({ issue, zone }: { issue: Issue; zone: string }) {
  if (!isOpen(issue)) return <>None</>;
  if (issue.status === "resolved") return <>Waiting to be checked</>;
  const acknowledge = issue.status === "raised";
  return (
    <span className="whitespace-nowrap">
      {acknowledge ? "Acknowledge" : "Resolve"} by {formatWhen(acknowledge ? issue.ack_due : issue.resolve_due, zone)}
      {isLate(issue) ? <span className="chip chip-critical ml-2">Late</span> : issue.nearBreach ? <span className="chip chip-warn ml-2">Soon</span> : null}
    </span>
  );
}

function IssuesContent() {
  const { shared } = useDemoStore();
  const router = useRouter();
  const pathname = usePathname();
  const id = useSearchParams().get("id");
  const { data, at, error, reload } = useLoad<{ issues: Issue[] }>(shared ? "/api/v1/issues" : null);
  const [filter, setFilter] = useState("open");
  const [raising, setRaising] = useState(false);
  // A notification can point at an issue newer than the list, so look again when the address changes.
  useEffect(() => {
    if (id) void reload();
  }, [id, reload]);

  if (!shared) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader title="Issues & escalations" />
        <p className="card card-pad text-sm text-[var(--ink-2)]">
          Issues need a shared workspace, where people sign in and each issue has an owner and a deadline. This workspace is saved only in this browser.
        </p>
      </div>
    );
  }

  const issues = data?.issues ?? [];
  const active = filters.find((f) => f.id === filter) ?? filters[0];
  const shown = issues.filter((i) => active.match(i, at));
  const selected = id ? issues.find((i) => i.id === id) : undefined;
  const close = () => router.replace(pathname, { scroll: false });
  const canRaise = (shared.member.permissions.resources.issues?.write ?? "none") !== "none";

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Issues & escalations"
        description="Problems that need an owner, a deadline and a check that they are fixed."
        actions={
          canRaise ? (
            <button type="button" className="btn btn-primary" onClick={() => setRaising(true)}>
              <Plus className="h-4 w-4" aria-hidden /> Raise an issue
            </button>
          ) : undefined
        }
      />
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <>
          <FormError message={error} />
          <div role="group" aria-label="Filter issues" className="flex flex-wrap gap-1.5">
            {filters.map((f) => (
              <button key={f.id} type="button" aria-pressed={f.id === active.id} className={cn("btn btn-sm", f.id === active.id && "btn-primary")} onClick={() => setFilter(f.id)}>
                {f.label} <span className="tabular-nums">{issues.filter((i) => f.match(i, at)).length}</span>
              </button>
            ))}
          </div>
          <TableCard title={active.label} description={active.id === "new" ? "Raised in the last 24 hours and still open." : undefined} head={["Reference", "Title", "Category", "Severity", "Owner", "Department", "Status", "Next deadline"]}>
            {shown.map((i) => (
              <tr key={i.id} className="border-t border-[var(--line)] row-hover">
                <td className={`${cell} whitespace-nowrap tabular-nums`}>{i.ref}</td>
                <th scope="row" className="min-w-56 px-4 py-2.5 font-medium">
                  <Link href={`${pathname}?id=${encodeURIComponent(i.id)}`} scroll={false} className="underline-offset-2 hover:underline">{i.title}</Link>
                  {i.confidential ? <span className="chip ml-2">Confidential</span> : null}
                </th>
                <td className={cell}>{i.category}</td>
                <td className={cell}><span className={severityChip(i.severity)}>{severityLabels[i.severity]}</span></td>
                <td className={cell}>{i.owner ?? "Unassigned"}</td>
                <td className={cell}>{i.department ?? "None"}</td>
                <td className={cell}>{statusLabel(i.status)}</td>
                <td className={cell}><NextDeadline issue={i} zone={shared.tenant.timezone} /></td>
              </tr>
            ))}
            {!shown.length ? <EmptyRow columns={8}>{issues.length ? "No issues match this filter." : "No issues have been raised that you can see."}</EmptyRow> : null}
          </TableCard>
          <Trends issues={issues} />
        </>
      )}
      {selected ? <IssueDrawer key={selected.id} issue={selected} onClose={close} onChanged={reload} /> : null}
      {id && data && !selected ? (
        <Drawer open onClose={close} title="Issue not found">
          <p className="text-sm text-[var(--ink-2)]">This issue does not exist, or you do not have access to it.</p>
          <button type="button" className="btn mt-3" onClick={() => void reload()}>Check again</button>
        </Drawer>
      ) : null}
      <RaiseIssueDrawer
        open={raising}
        onClose={() => {
          setRaising(false);
          void reload();
        }}
      />
    </div>
  );
}

export default function IssuesPage() {
  return (
    <Suspense fallback={null}>
      <IssuesContent />
    </Suspense>
  );
}
