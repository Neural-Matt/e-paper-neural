"use client";

import Link from "next/link";
import { useState } from "react";
import { FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { formatDay, formatWhen } from "@/components/commitments/shared";
import { useExport } from "@/components/data/use-export";
import { useLoad } from "@/components/issues/shared";
import { num } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { PageHeader } from "@/components/ui/PageHeader";
import type { Fact } from "@/server/intelligence";
import { api, WorkspacePayload } from "@/state/shared-sync";
import type { Edition } from "./shared";

const severityLabels: Record<Fact["severity"], string> = { critical: "Critical", warning: "Watch", info: "For information" };
const severityChip: Record<Fact["severity"], string> = { critical: "chip chip-critical", warning: "chip chip-warn", info: "chip" };

function Facts({ facts }: { facts: Fact[] }) {
  return (
    <ul className="divide-y divide-[var(--line)]">
      {facts.map((f) => (
        <li key={f.id} className="space-y-1 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={severityChip[f.severity]}>{severityLabels[f.severity]}</span>
            {f.forecast ? <span className="chip chip-ai">Forecast</span> : null}
            <span className="text-xs text-[var(--ink-3)]">{f.kind}</span>
          </div>
          <Link href={f.link} className="block break-words text-sm font-medium hover:underline">{f.title}</Link>
          <p className="break-words text-sm text-[var(--ink-2)]">{f.detail}</p>
          {f.asOf || f.owner ? <p className="text-xs text-[var(--ink-3)]">{[f.asOf ? `Dated ${formatDay(f.asOf)}` : "", f.owner ?? ""].filter(Boolean).join(" · ")}</p> : null}
        </li>
      ))}
    </ul>
  );
}

function Block({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="card card-pad min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {note ? <p className="text-xs text-[var(--ink-3)]">{note}</p> : null}
      {children}
    </section>
  );
}

function ShareForm({ edition, shared, onClose, onSaved }: { edition: Edition; shared: WorkspacePayload; onClose: () => void; onSaved: () => Promise<void> }) {
  const others = shared.members.filter((m) => m.id !== shared.member.id);
  const [people, setPeople] = useState(() => edition.sharedWith.filter((id) => others.some((m) => m.id === id)));
  const { busy, error, run } = useSubmit();
  return (
    <Drawer open onClose={onClose} title="Share with staff">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api("/api/v1/briefs", "PATCH", { action: "share", id: edition.id, people }); await onSaved(); }); }}>
        <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">The people you choose will see what you could see when this brief was made, even if they cannot open those records themselves.</p>
        <p className="text-xs text-[var(--ink-3)]">Notes about your own messages and approvals are left out of the new items and sections. The summary, insights and KPI names are passed on as they are.</p>
        {others.length ? (
          <CheckList legend="People" hint="Staff only. Clear a tick to stop sharing with that person." options={others.map((m) => ({ id: m.id, label: m.name }))} value={people} onChange={setPeople} />
        ) : (
          <p className="text-sm text-[var(--ink-2)]">You cannot see other members, so there is nobody to choose.</p>
        )}
        <FormError message={error} />
        {others.length ? <SubmitButton busy={busy} className="btn btn-primary">Save sharing</SubmitButton> : null}
      </form>
    </Drawer>
  );
}

export function BriefView({ id, shared }: { id: string; shared: WorkspacePayload }) {
  const { data, error, reload } = useLoad<{ edition: Edition }>(`/api/v1/briefs?id=${encodeURIComponent(id)}`);
  const exporter = useExport();
  const [sharing, setSharing] = useState(false);
  const back = <Link href="/briefs" className="btn btn-sm no-print">All briefs</Link>;
  if (!data) return <div className="space-y-3">{back}<LoadState error={error} retry={() => void reload()} /></div>;
  const e = data.edition, c = e.content;
  const sharedNames = e.sharedWith.map((p) => shared.members.find((m) => m.id === p)?.name ?? "someone not listed to you");
  return (
    <div className="max-w-3xl space-y-4">
      {back}
      <PageHeader
        title={e.title}
        description={`For ${formatDay(e.period)} · made ${formatWhen(e.createdAt)} for ${e.reader}${c.department ? ` · ${c.department} only` : ""}`}
        actions={<>
          {exporter.allowed ? <button type="button" className="btn" onClick={() => void exporter.print(e.title)}>Print or save as PDF</button> : null}
          {e.mine ? <button type="button" className="btn btn-primary" onClick={() => setSharing(true)}>Share with staff</button> : null}
        </>}
      />
      <FormError message={error} />
      {e.mine && sharedNames.length ? <p className="no-print text-sm text-[var(--ink-2)]">Shared with {sharedNames.join(", ")}.</p> : null}
      {!e.mine ? <p className="text-sm text-[var(--ink-2)]">{e.reader} shared this brief with you. It shows what they could see when it was made.</p> : null}

      <Block title="Summary">
        <ul className="space-y-1 text-sm">{c.summary.map((line) => <li key={line} className="break-words">{line}</li>)}</ul>
      </Block>

      <Block title="Health">
        {c.health ? (
          <p className="text-sm">
            <strong>{c.health.name}: {c.health.score === null ? "not known" : `${num(c.health.score)}%`}</strong>
            <span className="block text-[var(--ink-3)]">{c.health.score === null ? "No KPI had a current figure." : `Based on ${num(c.health.coverage)}% of the weighting.`}</span>
          </p>
        ) : (
          <p className="text-sm text-[var(--ink-3)]">{c.department ? "Health is not shown on a department brief." : "Not known. No health scorecard was available."}</p>
        )}
      </Block>

      {c.previous ? (
        <>
          <Block title="New since the last brief" note={`Compared with ${formatDay(c.previous)}. Up to 20 are shown.`}>
            {c.news.length ? <Facts facts={c.news} /> : <p className="text-sm text-[var(--ink-3)]">Nothing new to show.</p>}
          </Block>
          <Block title="No longer showing" note="These were in the last brief and are not in this one. That does not mean they are resolved. Up to 20 are shown.">
            {c.resolved.length ? (
              <ul className="space-y-1 text-sm">{c.resolved.map((r) => <li key={r.id} className="break-words">{r.title} <span className="text-xs text-[var(--ink-3)]">({r.kind})</span></li>)}</ul>
            ) : <p className="text-sm text-[var(--ink-3)]">Nothing has dropped off.</p>}
          </Block>
        </>
      ) : <p className="text-sm text-[var(--ink-3)]">There is no earlier edition to compare with.</p>}

      {c.insights.map((i) => (
        <section key={i.id} className="card card-pad min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="kicker">Insight</span>
            <span className={severityChip[i.severity]}>{severityLabels[i.severity]}</span>
          </div>
          <h3 className="break-words text-sm font-semibold">{i.title}</h3>
          <p className="break-words text-sm"><strong>Why:</strong> {i.why}</p>
          <div>
            <p className="text-sm font-semibold">Evidence</p>
            <Facts facts={i.evidence} />
          </div>
          <p className="break-words text-sm"><strong>Recommendation:</strong> {i.recommend}</p>
          <p className="break-words text-sm text-[var(--ink-3)]"><strong>Limits:</strong> {i.limits}</p>
        </section>
      ))}

      {c.sections.map((s) => (
        <Block key={s.key} title={s.title}>
          <Facts facts={s.facts} />
          {s.more ? <p className="text-sm text-[var(--ink-3)]">and {s.more} more</p> : null}
        </Block>
      ))}

      <Block title="KPIs with no current figure">
        {c.missing.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{c.missing.map((m, i) => <li key={`${m}-${i}`} className="break-words">{m}</li>)}</ul> : <p className="text-sm text-[var(--ink-3)]">None among the KPIs this brief could read.</p>}
      </Block>

      {sharing ? <ShareForm edition={e} shared={shared} onClose={() => setSharing(false)} onSaved={async () => { await reload(); setSharing(false); }} /> : null}
    </div>
  );
}
