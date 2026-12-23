"use client";

import { daysFromNow } from "@/lib/date";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { users as seedUsers } from "@/data/demo-data";
import { ActionItem, CollectionKey, DecisionItem, DemoDataBundle, Signal, WorkspaceSettings } from "@/data/types";
import { generateSignals } from "@/lib/signal-engine";
import { buildStoryPack, rankSignals } from "@/lib/story-ranking";
import { computeDataQualityReport } from "@/lib/data-quality";
import { computeHealth, HealthSummary } from "@/lib/metrics";
import { freshSeedBundle } from "@/lib/seed";
import { bundleFrom, useSharedSync, WorkspacePayload } from "@/state/shared-sync";

type CollectionItem<K extends CollectionKey> = DemoDataBundle[K][number];

interface DemoStore {
  /** Set when data lives in the company database rather than this browser. */
  shared: WorkspacePayload | null;
  data: DemoDataBundle;
  actions: ActionItem[];
  settings: WorkspaceSettings;
  updateSettings: (patch: Partial<WorkspaceSettings>) => void;
  upsertRecord: <K extends CollectionKey>(collection: K, record: CollectionItem<K>) => void;
  upsertMany: <K extends CollectionKey>(collection: K, records: CollectionItem<K>[]) => number;
  removeRecord: (collection: CollectionKey, id: string) => void;
  createAction: (input: Omit<ActionItem, "id">) => ActionItem;
  updateAction: (id: string, patch: Partial<ActionItem>) => void;
  addActionComment: (id: string, comment: string) => void;
  markActionComplete: (id: string) => void;
  createActionFromSignal: (signal: Signal) => ActionItem;
  decide: (id: string, status: NonNullable<DecisionItem["status"]>, note?: string) => void;
  reviewedSignalIds: string[];
  markSignalsReviewed: (ids: string[]) => void;
  unreviewSignal: (id: string) => void;
  resetDemoData: () => void;
  replaceWorkspace: (bundle: DemoDataBundle) => void;
  signals: Signal[];
  rankedSignals: Signal[];
  storyPack: ReturnType<typeof buildStoryPack>;
  dataQuality: ReturnType<typeof computeDataQualityReport>;
  health: HealthSummary;
  lastGeneratedAt: string;
  refreshSignals: () => void;
}

const DemoStoreContext = createContext<DemoStore | null>(null);

const WORKSPACE_KEY = "titan-brief-workspace-v2";
const REVIEWED_KEY = "titan-brief-reviewed-v2";
const SETTINGS_KEY = "titan-brief-settings-v2";
const LAST_GENERATED_KEY = "titan-brief-last-generated-v1";

export const defaultSettings: WorkspaceSettings = {
  organisationName: "Exponent Bizolution",
  userName: seedUsers[0].name,
  userRole: seedUsers[0].role,
  currency: "ZMW",
  userEmail: "",
  ai: { baseUrl: "", model: "", apiKey: "" },
  calendar: { provider: "none", googleClientId: "", microsoftClientId: "", autoSync: true, inviteOwners: true, account: "" },
  notifications: { browser: false, email: false, dueSoonDays: 2 },
  setupDismissed: false,
};

/** Merge stored settings over defaults one level deep, so new nested options get their defaults. */
function mergeSettings(stored: Partial<WorkspaceSettings>): WorkspaceSettings {
  return {
    ...defaultSettings,
    ...stored,
    ai: { ...defaultSettings.ai, ...(stored.ai ?? {}) },
    calendar: { ...defaultSettings.calendar, ...(stored.calendar ?? {}) },
    notifications: { ...defaultSettings.notifications, ...(stored.notifications ?? {}) },
  };
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Every record in a backup, ready to send to the shared workspace. */
export function recordsIn(bundle: DemoDataBundle) {
  const keys: CollectionKey[] = ["users", "tasks", "actions", "projects", "opportunities", "kpis", "financeMetrics", "financeLedger", "receivables", "operationMetrics", "dataSources", "decisions"];
  return keys.flatMap((collection) =>
    ((bundle[collection] ?? []) as Array<{ id: string }>).filter((r) => !r.id.startsWith("member:")).map((data) => ({ collection, data })),
  );
}

function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}


/**
 * The provider renders nothing until it has read local storage in the browser.
 * Every page here is client-side and date-dependent, so this avoids server/client hydration mismatches.
 */
export function DemoStoreProvider({ children, initial = null }: { children: ReactNode; initial?: WorkspacePayload | null }) {
  const [hydrated, setHydrated] = useState(false);
  const [shared, setShared] = useState(initial);
  const [data, setDataState] = useState<DemoDataBundle>(() => (initial ? bundleFrom(initial) : freshSeedBundle()));
  // Always the newest data, so that several edits in one event build on each other.
  const latest = useRef(data);
  const setData = useCallback((next: DemoDataBundle | ((prev: DemoDataBundle) => DemoDataBundle)) => {
    latest.current = typeof next === "function" ? next(latest.current) : next;
    setDataState(latest.current);
  }, []);
  const isShared = initial !== null;
  const settingsKey = initial ? `${SETTINGS_KEY}:${initial.member.id}` : SETTINGS_KEY;
  const [settings, setSettings] = useState<WorkspaceSettings>(defaultSettings);
  const [reviewedSignalIds, setReviewed] = useState<string[]>([]);
  const [lastGeneratedAt, setLastGeneratedAt] = useState<string>("");
  const sync = useSharedSync(initial, (payload) => {
    setShared(payload);
    setData(bundleFrom(payload));
  });

  useEffect(() => {
    const stored = isShared ? null : readJson<DemoDataBundle | null>(WORKSPACE_KEY, null);
    // Migrate actions saved by the previous version so nobody loses their edits.
    const legacyActions = isShared ? null : readJson<ActionItem[] | null>("titan-brief-actions-v1", null);
    const base = stored ?? freshSeedBundle();
    // Hydrating from browser storage has to happen after mount; this is the intended one-time sync.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!isShared) setData(!stored && Array.isArray(legacyActions) ? { ...base, actions: legacyActions } : base);
    setSettings(mergeSettings(readJson<Partial<WorkspaceSettings>>(settingsKey, {})));
    setReviewed(initial ? initial.reviewed : readJson<string[]>(REVIEWED_KEY, []));
    setLastGeneratedAt(window.localStorage.getItem(LAST_GENERATED_KEY) ?? new Date().toISOString());
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Runs once per mount: the gate remounts this provider when the mode, person or organisation changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Company data is never copied into browser storage.
    if (hydrated && !isShared) window.localStorage.setItem(WORKSPACE_KEY, JSON.stringify(data));
  }, [data, hydrated, isShared]);
  useEffect(() => {
    if (hydrated) window.localStorage.setItem(settingsKey, JSON.stringify(settings));
  }, [settings, hydrated, settingsKey]);
  useEffect(() => {
    if (!hydrated) return;
    if (isShared) sync.saveReviewed(reviewedSignalIds);
    else window.localStorage.setItem(REVIEWED_KEY, JSON.stringify(reviewedSignalIds));
  }, [reviewedSignalIds, hydrated, isShared, sync]);
  useEffect(() => {
    if (hydrated && lastGeneratedAt) window.localStorage.setItem(LAST_GENERATED_KEY, lastGeneratedAt);
  }, [lastGeneratedAt, hydrated]);

  // In shared mode identity comes from the server, whatever is typed or stored in the browser.
  const effectiveSettings = useMemo<WorkspaceSettings>(
    () =>
      shared
        ? { ...settings, organisationName: shared.tenant.name, currency: shared.tenant.currency, userName: shared.user.name, userEmail: shared.user.email, userRole: shared.member.roleName, notifications: { ...settings.notifications, email: false } }
        : settings,
    [settings, shared],
  );

  const effectiveData = useMemo<DemoDataBundle>(
    () => ({ ...data, organisationName: effectiveSettings.organisationName || data.organisationName }),
    [data, effectiveSettings.organisationName],
  );

  const signals = useMemo(() => generateSignals(effectiveData), [effectiveData]);
  const rankedSignals = useMemo(() => rankSignals(signals), [signals]);
  const storyPack = useMemo(
    () => buildStoryPack(rankedSignals, effectiveData.decisions.filter((d) => (d.status ?? "Pending") === "Pending"), effectiveData.actions),
    [rankedSignals, effectiveData.decisions, effectiveData.actions],
  );
  const dataQuality = useMemo(() => computeDataQualityReport(effectiveData), [effectiveData]);
  const health = useMemo(() => computeHealth(effectiveData), [effectiveData]);

  const upsertRecord = useCallback(<K extends CollectionKey>(collection: K, record: CollectionItem<K>) => {
    const item = record as unknown as { id: string };
    const id = item.id || newId(collection.slice(0, 3));
    const next = { ...item, id };
    setData((prev) => {
      const list = prev[collection] as Array<{ id: string }>;
      const exists = list.some((row) => row.id === id);
      return { ...prev, [collection]: exists ? list.map((row) => (row.id === id ? next : row)) : [next, ...list] };
    });
    sync.put(collection, next);
  }, [setData, sync]);

  const upsertMany = useCallback(<K extends CollectionKey>(collection: K, records: CollectionItem<K>[]) => {
    const incoming = (records as unknown as Array<{ id: string }>).map((record, i) => ({ ...record, id: record.id || `${newId(collection.slice(0, 3))}${i}` }));
    setData((prev) => {
      const list = [...(prev[collection] as Array<{ id: string }>)];
      for (const record of incoming) {
        const id = record.id;
        const idx = list.findIndex((row) => row.id === id);
        if (idx >= 0) list[idx] = { ...list[idx], ...record, id };
        else list.unshift({ ...record, id });
      }
      return { ...prev, [collection]: list };
    });
    const ids = new Set(incoming.map((r) => r.id));
    sync.putMany((latest.current[collection] as Array<{ id: string }>).filter((r) => ids.has(r.id)).map((r) => ({ collection, data: r })));
    return records.length;
  }, [setData, sync]);

  const removeRecord = useCallback((collection: CollectionKey, id: string) => {
    setData((prev) => ({ ...prev, [collection]: (prev[collection] as Array<{ id: string }>).filter((row) => row.id !== id) }));
    sync.remove(collection, id);
  }, [setData, sync]);

  const createAction = useCallback((input: Omit<ActionItem, "id">) => {
    const now = new Date().toISOString();
    const action: ActionItem = { ...input, id: newId("a"), createdAt: now, updatedAt: now };
    setData((prev) => ({ ...prev, actions: [action, ...prev.actions] }));
    sync.put("actions", action);
    return action;
  }, [setData, sync]);

  const updateAction = useCallback((id: string, patch: Partial<ActionItem>) => {
    setData((prev) => ({
      ...prev,
      actions: prev.actions.map((action) => (action.id === id ? { ...action, ...patch, updatedAt: new Date().toISOString() } : action)),
    }));
    const updated = latest.current.actions.find((a) => a.id === id);
    if (updated) sync.put("actions", updated);
  }, [setData, sync]);

  const createActionFromSignal = useCallback(
    (signal: Signal) => {
      const priority: ActionItem["priority"] = signal.severity === "Critical" ? "Critical" : signal.severity === "High" ? "High" : "Medium";
      const owner = signal.owner && signal.owner !== "Unassigned" ? signal.owner : effectiveSettings.userName;
      const action = createAction({
        title: signal.recommendedAction,
        owner,
        department: signal.department,
        dueDate: daysFromNow(priority === "Critical" ? 1 : priority === "High" ? 3 : 7),
        priority,
        story: signal.title,
        status: "Open",
        impact: signal.whyItMatters,
        comment: "Created from executive story",
        relatedRecordId: signal.relatedRecordId,
      });
      setReviewed((prev) => (prev.includes(signal.id) ? prev : [...prev, signal.id]));
      return action;
    },
    [createAction, effectiveSettings.userName],
  );

  const decide = useCallback((id: string, status: NonNullable<DecisionItem["status"]>, note?: string) => {
    setData((prev) => ({
      ...prev,
      decisions: prev.decisions.map((d) => (d.id === id ? { ...d, status, outcomeNote: note ?? d.outcomeNote, decidedAt: new Date().toISOString() } : d)),
    }));
    const decided = latest.current.decisions.find((d) => d.id === id);
    if (decided) sync.put("decisions", decided);
  }, [setData, sync]);

  const value: DemoStore = {
    shared,
    data: effectiveData,
    actions: effectiveData.actions,
    settings: effectiveSettings,
    updateSettings: (patch) => setSettings((prev) => ({ ...prev, ...patch })),
    upsertRecord,
    upsertMany,
    removeRecord,
    createAction,
    updateAction,
    addActionComment: (id, comment) => updateAction(id, { comment }),
    markActionComplete: (id) => updateAction(id, { status: "Completed" }),
    createActionFromSignal,
    decide,
    reviewedSignalIds,
    markSignalsReviewed: (ids) => setReviewed((prev) => Array.from(new Set([...prev, ...ids]))),
    unreviewSignal: (id) => setReviewed((prev) => prev.filter((item) => item !== id)),
    resetDemoData: () => {
      if (isShared) return; // Never replaces company data with samples.
      setData(freshSeedBundle());
      setReviewed([]);
      setLastGeneratedAt(new Date().toISOString());
      window.localStorage.removeItem("titan-brief-actions-v1");
    },
    replaceWorkspace: (bundle) => {
      if (isShared) sync.putMany(recordsIn(bundle)); // Adds and updates; the server copy then replaces the local one.
      else setData(bundle);
    },
    signals,
    rankedSignals,
    storyPack,
    dataQuality,
    health,
    lastGeneratedAt,
    refreshSignals: () => setLastGeneratedAt(new Date().toISOString()),
  };

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)]">
        <div className="flex items-center gap-3 text-sm text-[var(--ink-3)]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" />
          Preparing your briefing...
        </div>
      </div>
    );
  }

  return <DemoStoreContext.Provider value={value}>{children}</DemoStoreContext.Provider>;
}

export function useDemoStore() {
  const context = useContext(DemoStoreContext);
  if (!context) {
    throw new Error("useDemoStore must be used within DemoStoreProvider");
  }
  return context;
}
