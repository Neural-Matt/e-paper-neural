"use client";

import { daysFromNow } from "@/lib/date";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { users as seedUsers } from "@/data/demo-data";
import { ActionItem, CollectionKey, DecisionItem, DemoDataBundle, Signal, WorkspaceSettings } from "@/data/types";
import { generateSignals } from "@/lib/signal-engine";
import { buildStoryPack, rankSignals } from "@/lib/story-ranking";
import { computeDataQualityReport } from "@/lib/data-quality";
import { computeHealth, HealthSummary } from "@/lib/metrics";
import { freshSeedBundle } from "@/lib/seed";

type CollectionItem<K extends CollectionKey> = DemoDataBundle[K][number];

interface DemoStore {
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

function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}


/**
 * The provider renders nothing until it has read local storage in the browser.
 * Every page here is client-side and date-dependent, so this avoids server/client hydration mismatches.
 */
export function DemoStoreProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [data, setData] = useState<DemoDataBundle>(() => freshSeedBundle());
  const [settings, setSettings] = useState<WorkspaceSettings>(defaultSettings);
  const [reviewedSignalIds, setReviewed] = useState<string[]>([]);
  const [lastGeneratedAt, setLastGeneratedAt] = useState<string>("");

  useEffect(() => {
    const stored = readJson<DemoDataBundle | null>(WORKSPACE_KEY, null);
    // Migrate actions saved by the previous version so nobody loses their edits.
    const legacyActions = readJson<ActionItem[] | null>("titan-brief-actions-v1", null);
    const base = stored ?? freshSeedBundle();
    // Hydrating from browser storage has to happen after mount; this is the intended one-time sync.
    /* eslint-disable react-hooks/set-state-in-effect */
    setData(!stored && Array.isArray(legacyActions) ? { ...base, actions: legacyActions } : base);
    setSettings(mergeSettings(readJson<Partial<WorkspaceSettings>>(SETTINGS_KEY, {})));
    setReviewed(readJson<string[]>(REVIEWED_KEY, []));
    setLastGeneratedAt(window.localStorage.getItem(LAST_GENERATED_KEY) ?? new Date().toISOString());
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (hydrated) window.localStorage.setItem(WORKSPACE_KEY, JSON.stringify(data));
  }, [data, hydrated]);
  useEffect(() => {
    if (hydrated) window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings, hydrated]);
  useEffect(() => {
    if (hydrated) window.localStorage.setItem(REVIEWED_KEY, JSON.stringify(reviewedSignalIds));
  }, [reviewedSignalIds, hydrated]);
  useEffect(() => {
    if (hydrated && lastGeneratedAt) window.localStorage.setItem(LAST_GENERATED_KEY, lastGeneratedAt);
  }, [lastGeneratedAt, hydrated]);

  const effectiveData = useMemo<DemoDataBundle>(
    () => ({ ...data, organisationName: settings.organisationName || data.organisationName }),
    [data, settings.organisationName],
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
    setData((prev) => {
      const list = prev[collection] as Array<{ id: string }>;
      const item = record as unknown as { id: string };
      const id = item.id || newId(collection.slice(0, 3));
      const next = { ...item, id };
      const exists = list.some((row) => row.id === id);
      return { ...prev, [collection]: exists ? list.map((row) => (row.id === id ? next : row)) : [next, ...list] };
    });
  }, []);

  const upsertMany = useCallback(<K extends CollectionKey>(collection: K, records: CollectionItem<K>[]) => {
    setData((prev) => {
      const list = [...(prev[collection] as Array<{ id: string }>)];
      for (const record of records as unknown as Array<{ id: string }>) {
        const id = record.id || newId(collection.slice(0, 3));
        const idx = list.findIndex((row) => row.id === id);
        if (idx >= 0) list[idx] = { ...list[idx], ...record, id };
        else list.unshift({ ...record, id });
      }
      return { ...prev, [collection]: list };
    });
    return records.length;
  }, []);

  const removeRecord = useCallback((collection: CollectionKey, id: string) => {
    setData((prev) => ({ ...prev, [collection]: (prev[collection] as Array<{ id: string }>).filter((row) => row.id !== id) }));
  }, []);

  const createAction = useCallback((input: Omit<ActionItem, "id">) => {
    const now = new Date().toISOString();
    const action: ActionItem = { ...input, id: newId("a"), createdAt: now, updatedAt: now };
    setData((prev) => ({ ...prev, actions: [action, ...prev.actions] }));
    return action;
  }, []);

  const updateAction = useCallback((id: string, patch: Partial<ActionItem>) => {
    setData((prev) => ({
      ...prev,
      actions: prev.actions.map((action) => (action.id === id ? { ...action, ...patch, updatedAt: new Date().toISOString() } : action)),
    }));
  }, []);

  const createActionFromSignal = useCallback(
    (signal: Signal) => {
      const priority: ActionItem["priority"] = signal.severity === "Critical" ? "Critical" : signal.severity === "High" ? "High" : "Medium";
      const owner = signal.owner && signal.owner !== "Unassigned" ? signal.owner : settings.userName;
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
    [createAction, settings.userName],
  );

  const decide = useCallback((id: string, status: NonNullable<DecisionItem["status"]>, note?: string) => {
    setData((prev) => ({
      ...prev,
      decisions: prev.decisions.map((d) => (d.id === id ? { ...d, status, outcomeNote: note ?? d.outcomeNote, decidedAt: new Date().toISOString() } : d)),
    }));
  }, []);

  const value: DemoStore = {
    data: effectiveData,
    actions: effectiveData.actions,
    settings,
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
      setData(freshSeedBundle());
      setReviewed([]);
      setLastGeneratedAt(new Date().toISOString());
      window.localStorage.removeItem("titan-brief-actions-v1");
    },
    replaceWorkspace: (bundle) => setData(bundle),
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
