"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { LoadState, SelectField } from "@/components/admin/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { useLoad } from "@/components/issues/shared";
import { Bars } from "@/components/strategy/Bars";
import { ItemView } from "@/components/strategy/ItemView";
import { Item, itemLink, kindLabels, Perspective, perspectiveLabels, statusChip, statusLabels } from "@/components/strategy/model";
import { StrategyForm } from "@/components/strategy/StrategyForm";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import { scopeFor } from "@/server/permissions";
import { useDemoStore } from "@/state/demo-store";
import type { WorkspacePayload } from "@/state/shared-sync";

function Card({ item, faded }: { item: Item; faded?: boolean }) {
  return (
    <div className={cn("card space-y-2 p-3 [overflow-wrap:anywhere]", faded && "opacity-60")}>
      <p className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="chip">{kindLabels[item.kind]}</span>
        <Link href={itemLink(item.id)} className="font-medium hover:underline">{item.title}</Link>
        <span className={statusChip(item.status)}>{statusLabels[item.status]}</span>
        <span className="text-xs text-[var(--ink-3)]">{item.owner ?? "No owner"}</span>
      </p>
      <Bars item={item} />
    </div>
  );
}

function Branch({ item, items, keep, match, depth }: { item: Item; items: Item[]; keep: Set<string>; match: (i: Item) => boolean; depth: number }) {
  const children = items.filter((i) => i.parent_id === item.id && keep.has(i.id));
  return (
    <li className="space-y-2">
      <Card item={item} faded={!match(item)} />
      {children.length && depth < 20 ? (
        <ul className="space-y-2 border-l border-[var(--line)] pl-2 sm:pl-5">
          {children.map((c) => <Branch key={c.id} item={c} items={items} keep={keep} match={match} depth={depth + 1} />)}
        </ul>
      ) : null}
    </li>
  );
}

function Strategy({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id");
  const scorecard = params.get("view") === "scorecard";
  const { data, error, reload } = useLoad<{ items: Item[] }>("/api/v1/strategy");
  const [form, setForm] = useState<{ item: Item | null; parentId?: string } | null>(null);
  const [filter, setFilter] = useState({ perspective: "", owner: "", status: "" });
  const mayAdd = scopeFor(shared.member.permissions, "kpis", "write") !== "none";

  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  const items = data.items;
  const drawer = form ? (
    <StrategyForm item={form.item} parentId={form.parentId} items={items} shared={shared} onClose={() => setForm(null)} onSaved={async (made) => { await reload(); setForm(null); router.push(itemLink(made)); }} />
  ) : null;

  if (id) {
    const opened = items.find((i) => i.id === id);
    return opened ? (
      <>
        <FormError message={error} />
        <ItemView key={opened.id} item={opened} items={items} shared={shared} reload={reload} onEdit={() => setForm({ item: opened })} onAdd={() => setForm({ item: null, parentId: opened.id })} />
        {drawer}
      </>
    ) : (
      <div className="card card-pad space-y-3 text-sm"><p>This item is not available. It may have been archived, or you no longer have access.</p><Link href="/strategy" className="btn">All strategy</Link></div>
    );
  }

  const statements = items.filter((i) => i.kind === "vision" || i.kind === "mission").sort((a, b) => kindLabels[b.kind].localeCompare(kindLabels[a.kind]));
  const rest = items.filter((i) => i.kind !== "vision" && i.kind !== "mission");
  const match = (i: Item) => (!filter.perspective || i.perspective === filter.perspective) && (!filter.owner || i.owner_id === filter.owner) && (!filter.status || i.status === filter.status);
  // Keep the parents of anything that matches, so it is shown in its place.
  const keep = new Set<string>();
  for (const i of rest.filter(match)) for (let at: Item | undefined = i; at && !keep.has(at.id); at = rest.find((x) => x.id === at!.parent_id)) keep.add(at.id);
  const roots = rest.filter((i) => keep.has(i.id) && !rest.some((p) => p.id === i.parent_id));
  const owners = [...new Map(items.filter((i) => i.owner_id).map((i) => [i.owner_id!, i.owner ?? "Someone"])).entries()];
  const unplaced = rest.filter((i) => match(i) && !i.perspective).length;

  return (
    <div className="space-y-5">
      <PageHeader title="Strategy" description="Where the organisation is heading, and whether it is getting there." actions={mayAdd ? <button type="button" className="btn btn-primary" onClick={() => setForm({ item: null })}>Add item</button> : null} />
      <FormError message={error} />
      {statements.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {statements.map((s) => (
            <section key={s.id} className="card card-pad [overflow-wrap:anywhere]">
              <h3 className="kicker">{kindLabels[s.kind]}</h3>
              <Link href={itemLink(s.id)} className="mt-1 block font-serif text-lg hover:underline">{s.title}</Link>
              {s.description ? <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--ink-2)]">{s.description}</p> : null}
            </section>
          ))}
        </div>
      ) : null}
      <nav aria-label="Strategy views" className="flex flex-wrap gap-1.5">
        <Link href="/strategy" aria-current={scorecard ? undefined : "page"} className={cn("btn btn-sm", !scorecard && "btn-primary")}>Objectives</Link>
        <Link href="/strategy?view=scorecard" aria-current={scorecard ? "page" : undefined} className={cn("btn btn-sm", scorecard && "btn-primary")}>Balanced scorecard</Link>
      </nav>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {!scorecard ? (
          <SelectField label="Perspective" value={filter.perspective} onChange={(e) => setFilter({ ...filter, perspective: e.target.value })}>
            <option value="">All</option>
            {Object.entries(perspectiveLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
        ) : null}
        <SelectField label="Owner" value={filter.owner} onChange={(e) => setFilter({ ...filter, owner: e.target.value })}>
          <option value="">Anyone</option>
          {owners.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <SelectField label="Status" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
          <option value="">Any</option>
          {Object.entries(statusLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
      </div>
      {scorecard ? (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {(Object.keys(perspectiveLabels) as Perspective[]).map((p) => {
              const list = rest.filter((i) => i.perspective === p && (!filter.owner || i.owner_id === filter.owner) && (!filter.status || i.status === filter.status));
              return (
                <section key={p} className="min-w-0 space-y-2">
                  <h3 className="text-sm font-semibold">{perspectiveLabels[p]}</h3>
                  {list.map((i) => <Card key={i.id} item={i} />)}
                  {!list.length ? <p className="card card-pad text-sm text-[var(--ink-3)]">Nothing here yet.</p> : null}
                </section>
              );
            })}
          </div>
          {unplaced ? <p className="text-sm text-[var(--ink-3)]">{unplaced} {unplaced === 1 ? "item has" : "items have"} no perspective, so {unplaced === 1 ? "it is" : "they are"} not shown here.</p> : null}
        </>
      ) : roots.length ? (
        <ul className="space-y-3">
          {roots.map((i) => <Branch key={i.id} item={i} items={rest} keep={keep} match={match} depth={0} />)}
        </ul>
      ) : (
        <p className="card card-pad text-sm text-[var(--ink-3)]">{rest.length ? "Nothing matches these filters." : "No objectives yet."}</p>
      )}
      {drawer}
    </div>
  );
}

export default function StrategyPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Strategy">Strategy is for shared workspaces, where owners report on objectives and others review them.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Strategy shared={shared} />
    </Suspense>
  );
}
