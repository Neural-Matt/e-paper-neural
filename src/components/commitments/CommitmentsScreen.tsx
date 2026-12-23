"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { EmptyRow, LoadState, TableCard } from "@/components/admin/shared";
import { Drawer } from "@/components/ui/Drawer";
import { PageHeader } from "@/components/ui/PageHeader";
import { scopeFor } from "@/server/permissions";
import { cn } from "@/lib/utils";
import type { WorkspacePayload } from "@/state/shared-sync";
import { CommitmentDrawer } from "./CommitmentDrawer";
import { NewCommitmentDrawer } from "./NewCommitmentDrawer";
import { awaitsReviewBy, Commitment, formatDay, isFinished, stateChip, stateLabels, useLoad } from "./shared";

const views: Array<{ id: string; label: string; match: (c: Commitment, me: string) => boolean }> = [
  { id: "mine", label: "Mine", match: (c, me) => c.ownerId === me && !isFinished(c) },
  { id: "assigned", label: "Assigned by me", match: (c, me) => c.assignedBy === me && c.ownerId !== me && !isFinished(c) },
  { id: "confirm", label: "Awaiting my confirmation", match: (c, me) => c.ownerId === me && c.state === "awaiting_acknowledgement" },
  { id: "review", label: "For my review", match: awaitsReviewBy },
  { id: "overdue", label: "Overdue", match: (c) => Boolean(c.overdue) },
  { id: "trouble", label: "Blocked or at risk", match: (c) => c.state === "blocked" || c.state === "at_risk" },
  { id: "open", label: "All open", match: (c) => !isFinished(c) },
  { id: "closed", label: "Closed", match: isFinished },
];
const cell = "px-4 py-2.5 text-[var(--ink-2)]";

export function CommitmentsScreen({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = views.find((v) => v.id === params.get("view")) ?? views[0];
  const openId = params.get("id");
  const { data, error, reload } = useLoad<{ commitments: Commitment[] }>("/api/v1/commitments");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  const me = shared.member.id;
  const all = data?.commitments ?? [];
  const words = search.trim().toLowerCase();
  const rows = all.filter((c) => view.match(c, me) && (!words || `${c.ref} ${c.data.title} ${c.data.owner} ${c.department}`.toLowerCase().includes(words)));
  const href = (viewId: string, id?: string) => `${pathname}?view=${viewId}${id ? `&id=${encodeURIComponent(id)}` : ""}`;
  const show = (id?: string) => router.replace(href(view.id, id), { scroll: false });
  const opened = all.find((c) => c.id === openId);
  const mayCreate = scopeFor(shared.member.permissions, "actions", "write") !== "none";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Commitments"
        description="Who has agreed to do what, and by when."
        actions={mayCreate ? <button type="button" className="btn btn-primary" disabled={!data} onClick={() => setCreating(true)}>New commitment</button> : null}
      />
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <>
          <FormError message={error} />
          <nav aria-label="Commitment filters" className="flex flex-wrap gap-1.5">
            {views.map((v) => (
              <Link key={v.id} href={href(v.id)} scroll={false} aria-current={v.id === view.id ? "page" : undefined} className={cn("btn btn-sm", v.id === view.id && "btn-primary")}>
                {v.label} ({all.filter((c) => v.match(c, me)).length})
              </Link>
            ))}
          </nav>
          <input type="search" className="input max-w-md" aria-label="Search commitments" placeholder="Search by reference, title, owner or department" value={search} onChange={(e) => setSearch(e.target.value)} />
          <TableCard title={view.label} head={["Reference", "Title", "Owner", "Department", "Due", "Priority", "State", "Progress"]}>
            {rows.map((c) => (
              <tr key={c.id} className="border-t border-[var(--line)] row-hover">
                <td className={`${cell} whitespace-nowrap`}>{c.ref}</td>
                <th scope="row" className="min-w-52 px-4 py-2.5 font-medium">
                  <Link href={href(view.id, c.id)} scroll={false} className="hover:underline">{c.data.title || "Untitled"}</Link>
                </th>
                <td className={cell}>{c.data.owner || "Nobody"}</td>
                <td className={cell}>{c.department || "—"}</td>
                <td className={`${cell} whitespace-nowrap`}>
                  {formatDay(c.data.dueDate)} {c.overdue ? <span className="chip chip-critical">Overdue</span> : null}
                </td>
                <td className={cell}>{c.data.priority ?? "Medium"}</td>
                <td className={cell}><span className={stateChip(c.state)}>{stateLabels[c.state]}</span></td>
                <td className={cell}>{typeof c.data.progress === "number" ? `${c.data.progress}%` : "—"}</td>
              </tr>
            ))}
            {!rows.length ? <EmptyRow columns={8}>{words ? "Nothing here matches your search." : "Nothing here."}</EmptyRow> : null}
          </TableCard>
        </>
      )}
      {creating ? (
        <NewCommitmentDrawer
          shared={shared}
          all={all}
          onClose={() => setCreating(false)}
          onCreated={async (ids) => {
            await reload();
            setCreating(false);
            if (ids.length === 1) show(ids[0]);
          }}
        />
      ) : null}
      {openId && data && !creating ? (
        opened ? (
          <CommitmentDrawer key={opened.id} c={opened} all={all} shared={shared} reload={reload} onClose={() => show()} />
        ) : (
          <Drawer open onClose={() => show()} title="Commitment not available">
            <p className="text-sm text-[var(--ink-2)]">It may have been removed, or you no longer have access to it.</p>
          </Drawer>
        )
      ) : null}
    </div>
  );
}
