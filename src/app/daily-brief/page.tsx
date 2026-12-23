"use client";

import { useMemo } from "react";
import { CheckCheck, Copy, Mail, Printer } from "lucide-react";
import { AiBriefCard } from "@/components/experience/AiBriefCard";
import { useActOnSignal } from "@/components/experience/SignalDrawer";
import { PageHeader } from "@/components/ui/PageHeader";
import { SeverityChip } from "@/components/ui/SignalBits";
import { useExport } from "@/components/data/use-export";
import { useToast } from "@/components/ui/Toast";
import { Signal } from "@/data/types";
import { buildLocalBrief } from "@/lib/local-brief";
import { useDemoStore } from "@/state/demo-store";

const sectionOf: Record<Signal["category"], string> = {
  Finance: "Finance",
  Commercial: "Commercial",
  Projects: "Projects",
  KPI: "Performance",
  Operations: "Performance",
  Tasks: "People & commitments",
  "Data Quality": "People & commitments",
};
const order = ["Finance", "Commercial", "Projects", "Performance", "People & commitments"];

export default function DailyBriefPage() {
  const { pushToast } = useToast();
  const exporter = useExport();
  const { data, storyPack, rankedSignals, health, reviewedSignalIds, markSignalsReviewed } = useDemoStore();
  const act = useActOnSignal();

  const grouped = useMemo(() => {
    const buckets = new Map<string, Signal[]>(order.map((s) => [s, []]));
    rankedSignals.forEach((signal) => {
      if (signal.id === storyPack.leadStory?.id) return;
      buckets.get(sectionOf[signal.category])?.push(signal);
    });
    return buckets;
  }, [rankedSignals, storyPack.leadStory?.id]);

  const local = buildLocalBrief(data, rankedSignals, health, reviewedSignalIds);
  const shown = order.reduce((n, s) => n + Math.min(grouped.get(s)?.length ?? 0, 3), 1);
  const readingMinutes = Math.max(2, Math.round((shown * 45 + 120) / 200));

  const plainText = () => {
    const lines = [
      `${data.organisationName} — Executive brief, ${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`,
      "",
      local.headline,
      local.risk,
      "",
      "Priorities today:",
      ...local.priorities.map((p, i) => `${i + 1}. ${p.text}`),
      "",
      "Decisions waiting:",
      ...storyPack.decisionsRequired.map((d) => `- ${d.title} (${d.owner}, by ${d.deadline})`),
      "",
      ...order.flatMap((section) => {
        const items = (grouped.get(section) ?? []).slice(0, 3);
        return items.length ? [`${section}:`, ...items.map((s) => `- ${s.title}`), ""] : [];
      }),
    ];
    return lines.join("\n");
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Daily brief"
        description="Today's edition, generated live from your data."
        actions={
          <>
            {exporter.allowed ? (
              <button className="btn" onClick={() => void exporter.print("Daily brief")}>
                <Printer className="h-4 w-4" /> Print / PDF
              </button>
            ) : null}
            <button
              className="btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(plainText());
                  pushToast("Brief copied. Paste it into email, Teams or WhatsApp");
                } catch {
                  pushToast("Clipboard unavailable in this browser", { tone: "error" });
                }
              }}
            >
              <Copy className="h-4 w-4" /> Copy
            </button>
            <a className="btn" href={`mailto:?subject=${encodeURIComponent(`Executive brief — ${new Date().toLocaleDateString("en-GB")}`)}&body=${encodeURIComponent(plainText())}`}>
              <Mail className="h-4 w-4" /> Email
            </a>
            <button
              className="btn btn-primary"
              onClick={() => {
                markSignalsReviewed(rankedSignals.map((s) => s.id));
                pushToast(`${rankedSignals.length} stories marked reviewed`);
              }}
            >
              <CheckCheck className="h-4 w-4" /> Mark reviewed
            </button>
          </>
        }
      />

      <article className="card overflow-hidden">
        <header className="border-b-2 border-[var(--ink-1)] px-6 pb-4 pt-6 text-center md:px-10">
          <p className="kicker">{data.organisationName}</p>
          <h1 className="mt-1 font-serif text-5xl tracking-tight text-[var(--ink-1)]">The Executive Edition</h1>
          <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-[var(--ink-3)]">
            <span>{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
            <span>{readingMinutes} min read</span>
            <span>{data.dataSources.length} source systems</span>
            <span>{rankedSignals.length} signals detected</span>
            <span>{health.overall === null ? "Health: no data" : `Health ${health.overall}/100`}</span>
          </div>
        </header>

        {storyPack.leadStory ? (
          <section className="grid gap-6 border-b border-[var(--line)] px-6 py-6 md:grid-cols-3 md:px-10">
            <div className="md:col-span-2">
              <div className="flex items-center gap-2">
                <p className="kicker">Lead story</p>
                <SeverityChip severity={storyPack.leadStory.severity} />
              </div>
              <h2 className="mt-2 font-serif text-3xl leading-tight text-[var(--ink-1)]">{storyPack.leadStory.title}</h2>
              <p className="mt-3 font-serif text-lg leading-relaxed text-[var(--ink-2)]">
                {storyPack.leadStory.description} {storyPack.leadStory.whyItMatters}
              </p>
              <p className="mt-3 text-sm text-[var(--ink-2)]">
                <span className="font-semibold text-[var(--ink-1)]">Recommended:</span> {storyPack.leadStory.recommendedAction}{" "}
                <button className="no-print ml-1 font-medium text-[var(--accent)] hover:underline" onClick={() => act(storyPack.leadStory!)}>
                  Assign to {storyPack.leadStory.owner}
                </button>
              </p>
            </div>
            <aside className="border-t border-[var(--line)] pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
              <p className="kicker">Decisions waiting</p>
              <ul className="mt-2 space-y-3">
                {storyPack.decisionsRequired.map((d) => (
                  <li key={d.id}>
                    <p className="font-serif text-[15px] leading-snug text-[var(--ink-1)]">{d.title}</p>
                    <p className="text-xs text-[var(--ink-3)]">
                      {d.owner} · by {new Date(`${d.deadline}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                    </p>
                  </li>
                ))}
                {storyPack.decisionsRequired.length === 0 ? <li className="text-sm text-[var(--ink-3)]">None pending.</li> : null}
              </ul>
            </aside>
          </section>
        ) : null}

        <section className="grid gap-x-8 gap-y-6 px-6 py-6 md:grid-cols-2 md:px-10">
          {order.map((section) => {
            const stories = (grouped.get(section) ?? []).slice(0, 3);
            if (!stories.length) return null;
            return (
              <div key={section}>
                <h3 className="border-b border-[var(--ink-1)] pb-1 font-serif text-xl text-[var(--ink-1)]">{section}</h3>
                <ul className="mt-3 space-y-3">
                  {stories.map((s) => (
                    <li key={s.id} className="group">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">
                        {s.severity} · {s.owner}
                        {s.staleDataWarning ? " · stale data" : ""}
                      </p>
                      <p className="mt-0.5 font-serif text-[17px] leading-snug text-[var(--ink-1)]">{s.title}</p>
                      <p className="mt-0.5 text-sm text-[var(--ink-2)]">{s.description}</p>
                      {s.severity !== "Positive" ? (
                        <button className="no-print mt-1 text-xs font-medium text-[var(--accent)] opacity-0 hover:underline group-hover:opacity-100" onClick={() => act(s)}>
                          + Assign action
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      </article>

      <div className="no-print">
        <AiBriefCard />
      </div>
    </div>
  );
}
