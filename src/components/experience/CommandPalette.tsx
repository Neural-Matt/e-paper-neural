"use client";

import { daysFromNow } from "@/lib/date";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  CheckCheck,
  CornerDownLeft,
  FileSearch,
  Gavel,
  ListPlus,
  Loader2,
  MessageSquareText,
  Plus,
  Presentation,
  Sparkles,
  Workflow,
} from "lucide-react";
import { isVisible, navItems } from "@/components/layout/navigation";
import { ActionItem, DecisionItem } from "@/data/types";
import { applyMetricValue } from "@/lib/metric-update";
import { CaptureResult, parseCapture, people } from "@/lib/quick-capture";
import { cn } from "@/lib/utils";
import type { Hit } from "@/server/knowledge";
import { api } from "@/state/shared-sync";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";
import { useAi } from "@/state/use-ai";
import { useUiPreferences } from "@/state/ui-preferences";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof ArrowRight;
  run: () => void | Promise<void>;
}

const EXAMPLES = [
  "Peter to send MTN pricing appendix by Friday, urgent",
  "Decide on Airtel temporary connectivity by tomorrow",
  "SLA attainment is now 93%",
  "Which projects are behind schedule?",
];

/** Shortcuts to the pages where new work starts, for shared workspaces. */
const QUICK_ACTIONS = [
  ["New message", "/messages"],
  ["New commitment", "/commitments"],
  ["Raise an issue", "/issues"],
  ["Start a request", "/approvals?tab=mine"],
  ["Arrange a meeting", "/meetings"],
] as const;

export function CommandPalette() {
  const router = useRouter();
  const { pushToast } = useToast();
  const ai = useAi();
  const store = useDemoStore();
  const { data, settings, rankedSignals, storyPack } = store;
  const { paletteOpen, paletteSeed, openPalette, closePalette, presentationMode, setPresentationMode, startGuidedDemo } = useUiPreferences();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const [found, setFound] = useState<{ term: string; results: Hit[]; error: string | null } | null>(null);
  const term = query.trim();
  const searching = paletteOpen && store.shared !== null && term.length >= 2;

  // Waits until typing pauses, and drops any answer that arrives after the words have changed.
  useEffect(() => {
    if (!searching) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      api<{ results: Hit[] }>(`/api/v1/search?q=${encodeURIComponent(term)}`).then(
        ({ results }) => { if (!stale) setFound({ term, results, error: null }); },
        (caught: Error) => { if (!stale) setFound({ term, results: [], error: caught.message }); },
      );
    }, 250);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [searching, term]);
  const current = searching && found?.term === term ? found : null;

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [index]);

  // Global shortcut: Ctrl/Cmd+K
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (paletteOpen) closePalette();
        else openPalette();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paletteOpen, openPalette, closePalette]);

  useEffect(() => {
    if (!paletteOpen) return;
    // Seed the input each time the palette opens (e.g. "Capture" buttons pre-fill it).
    /* eslint-disable react-hooks/set-state-in-effect */
    setQuery(paletteSeed);
    setIndex(0);
    /* eslint-enable react-hooks/set-state-in-effect */
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [paletteOpen, paletteSeed]);

  const capture: CaptureResult | null = useMemo(
    () => (query.trim().length > 2 ? parseCapture(query, data, settings.userName) : null),
    [query, data, settings.userName],
  );

  const finish = () => {
    closePalette();
    setQuery("");
  };

  async function saveCapture(result: CaptureResult) {
    if (result.kind === "metric" && result.metric) {
      const updated = applyMetricValue(data, result.metric.collection, result.metric.id, result.metric.value);
      if (updated) {
        const previous = data[result.metric.collection].find((m) => m.id === result.metric!.id);
        store.upsertRecord(result.metric.collection, updated as never);
        pushToast(`${result.metric.label} updated to ${updated.value}`, {
          action: previous ? { label: "Undo", onClick: () => store.upsertRecord(result.metric!.collection, previous as never) } : undefined,
        });
      }
      return finish();
    }

    let merged = { ...result };
    if (ai.enabled) {
      setBusy(true);
      const directory = people(data, settings.userName);
      const reply = await ai.capture(query, [...directory.keys()], data.departments.map((d) => d.name));
      setBusy(false);
      const item = reply.ok ? reply.item : null;
      if (item) {
        const validPriority = ["Low", "Medium", "High", "Critical"].includes(item.priority) ? (item.priority as ActionItem["priority"]) : undefined;
        merged = {
          ...merged,
          kind: item.kind === "decision" ? "decision" : merged.kind,
          title: item.title || merged.title,
          owner: directory.has(item.owner) ? item.owner : merged.owner,
          department: data.departments.some((d) => d.name === item.department) ? item.department : merged.department,
          dueDate: /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate ?? "") ? item.dueDate : merged.dueDate,
          priority: validPriority ?? merged.priority,
        };
      }
    }

    const owner = merged.owner ?? settings.userName;
    const department = merged.department ?? "Executive Office";
    const due = merged.dueDate ?? daysFromNow(merged.priority === "Critical" ? 1 : merged.priority === "High" ? 3 : 7);

    if (merged.kind === "decision") {
      const decision: DecisionItem = {
        id: "",
        title: merged.title,
        owner,
        businessArea: department,
        deadline: due,
        impact: "Captured via quick capture",
        status: "Pending",
      };
      store.upsertRecord("decisions", decision);
      pushToast(`Decision logged for ${owner}`);
    } else {
      const action = store.createAction({
        title: merged.title,
        owner,
        department,
        dueDate: due,
        priority: merged.priority,
        story: "Quick capture",
        status: "Open",
        impact: "",
        comment: "",
      });
      pushToast(`Action assigned to ${owner}`, { action: { label: "Undo", onClick: () => store.removeRecord("actions", action.id) } });
    }
    finish();
  }

  const items: PaletteItem[] = useMemo(() => {
    const list: PaletteItem[] = [];
    const q = query.trim().toLowerCase();

    if (capture) {
      if (capture.kind === "question") {
        list.push({
          id: "ask",
          group: "Ask Titan",
          label: query.trim(),
          hint: ai.enabled ? "AI answer from live data" : "Answer from local engine",
          icon: MessageSquareText,
          run: () => {
            router.push(`/ask-titan?q=${encodeURIComponent(query.trim())}`);
            finish();
          },
        });
      } else {
        list.push({
          id: "capture",
          group: "Quick capture",
          label: capture.kind === "metric" ? `Update ${capture.title}` : capture.title,
          hint: capture.understood.join(" · "),
          icon: capture.kind === "decision" ? Gavel : capture.kind === "metric" ? BarChart3 : ListPlus,
          run: () => saveCapture(capture),
        });
        list.push({
          id: "ask-alt",
          group: "Ask Titan",
          label: `Ask: "${query.trim()}"`,
          icon: MessageSquareText,
          run: () => {
            router.push(`/ask-titan?q=${encodeURIComponent(query.trim())}`);
            finish();
          },
        });
      }
    }

    const records = [
      ...storyPack.topFiveStories.map((s) => ({ label: s.title, hint: "Story", href: `/?story=${s.id}` })),
      ...data.projects.map((p) => ({ label: p.name, hint: `Project · ${p.status}`, href: `/projects?project=${p.id}` })),
      ...data.opportunities.map((o) => ({ label: o.account, hint: `Deal · ${o.stage}`, href: `/commercial?opportunity=${o.id}` })),
      ...data.actions.map((a) => ({ label: a.title, hint: `Action · ${a.owner}`, href: `/action-centre?search=${encodeURIComponent(a.title)}` })),
    ];
    if (q) {
      records
        .filter((r) => r.label.toLowerCase().includes(q))
        .slice(0, 6)
        .forEach((r, i) =>
          list.push({
            id: `rec-${i}`,
            group: "Records",
            label: r.label,
            hint: r.hint,
            icon: Workflow,
            run: () => {
              router.push(r.href);
              finish();
            },
          }),
        );
    }

    const types = [...new Set((current?.results ?? []).map((h) => h.type))];
    for (const type of types) {
      current!.results.filter((h) => h.type === type).slice(0, 5).forEach((hit, i) =>
        list.push({
          id: `hit-${type}-${i}`,
          group: type,
          label: hit.title || "Untitled",
          hint: hit.detail,
          icon: FileSearch,
          run: () => {
            router.push(hit.link);
            finish();
          },
        }),
      );
    }

    const commands: PaletteItem[] = [
      ...(store.shared ? QUICK_ACTIONS.map(([label, href]) => ({
        id: `quick-${label}`,
        group: "Quick actions",
        label,
        icon: Plus,
        run: () => {
          router.push(href);
          finish();
        },
      })) : []),
      ...navItems.filter((n) => isVisible(n, store.shared?.member.permissions)).map((n) => ({
        id: `nav-${n.href}`,
        group: "Go to",
        label: n.label,
        icon: n.icon,
        run: () => {
          router.push(n.href);
          finish();
        },
      })),
      {
        id: "cmd-review",
        group: "Commands",
        label: "Mark all top stories as reviewed",
        icon: CheckCheck,
        run: () => {
          store.markSignalsReviewed(rankedSignals.map((s) => s.id));
          pushToast("All stories marked reviewed");
          finish();
        },
      },
      {
        id: "cmd-present",
        group: "Commands",
        label: presentationMode ? "Exit presentation mode" : "Enter presentation mode",
        icon: Presentation,
        run: () => {
          setPresentationMode(!presentationMode);
          finish();
        },
      },
      {
        id: "cmd-tour",
        group: "Commands",
        label: "Take the guided tour",
        icon: Sparkles,
        run: () => {
          startGuidedDemo();
          finish();
        },
      },
    ];
    list.push(...commands.filter((c) => !q || c.label.toLowerCase().includes(q)));
    return list;
    // saveCapture/finish are recreated each render but only read current state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, capture, data, storyPack, rankedSignals, presentationMode, ai.enabled, store.shared, current]);

  if (!paletteOpen) return null;

  const safeIndex = Math.min(index, Math.max(items.length - 1, 0));
  let lastGroup = "";

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[12vh]">
      <button aria-label="Close command bar" className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={finish} />
      <div role="dialog" aria-modal="true" aria-label="Command bar" className="rise relative w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-4">
          {busy ? <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" /> : <Sparkles className="h-5 w-5 text-[var(--accent)]" />}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") finish();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, items.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              }
              if (e.key === "Enter" && items[safeIndex] && !busy) {
                e.preventDefault();
                void items[safeIndex].run();
              }
            }}
            placeholder="Type a task, a decision, a metric update or a question..."
            className="w-full bg-transparent py-4 text-[15px] outline-none placeholder:text-[var(--ink-3)]"
            aria-label="Command"
          />
          <kbd className="rounded-md border border-[var(--line)] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)]">Esc</kbd>
        </div>

        {!query.trim() ? (
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="kicker mb-2">Try writing naturally</p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((example) => (
                <button key={example} className="chip hover:bg-[var(--accent-soft)] hover:text-[var(--accent-ink)]" onClick={() => setQuery(example)}>
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="max-h-[50vh] overflow-y-auto p-2">
          {searching && !current ? <p role="status" className="px-2 py-1 text-xs text-[var(--ink-3)]">Searching...</p> : null}
          {current?.error ? <p role="alert" className="px-2 py-1 text-xs text-[var(--critical-ink)]">{current.error}</p> : null}
          {current && !current.error && !current.results.length ? <p role="status" className="px-2 py-1 text-xs text-[var(--ink-3)]">Nothing found in the workspace.</p> : null}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={item.id}>
                {header ? <p className="kicker px-2 pb-1 pt-2">{header}</p> : null}
                <button
                  ref={i === safeIndex ? selectedRef : undefined}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => void item.run()}
                  disabled={busy}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left", i === safeIndex ? "bg-[var(--accent-soft)]" : "")}
                >
                  <Icon className={cn("h-4 w-4 shrink-0", i === safeIndex ? "text-[var(--accent)]" : "text-[var(--ink-3)]")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--ink-1)]">{item.label}</span>
                    {item.hint ? <span className="block truncate text-xs text-[var(--ink-3)]">{item.hint}</span> : null}
                  </span>
                  {i === safeIndex ? <CornerDownLeft className="h-3.5 w-3.5 text-[var(--ink-3)]" /> : null}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--surface-2)] px-4 py-2 text-[11px] text-[var(--ink-3)]">
          <span>↑↓ to move · Enter to run</span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3" /> {ai.enabled ? ai.label : "Local parsing (connect AI in Settings for smarter capture)"}
          </span>
        </div>
      </div>
    </div>
  );
}
