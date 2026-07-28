"use client";

import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { actions as seedActions, demoDataBundle } from "@/data/demo-data";
import { ActionItem, DemoDataBundle, Signal } from "@/data/types";
import { generateSignals } from "@/lib/signal-engine";
import { buildStoryPack, rankSignals } from "@/lib/story-ranking";
import { computeDataQualityReport } from "@/lib/data-quality";

interface DemoStore {
  data: DemoDataBundle;
  actions: ActionItem[];
  setActions: React.Dispatch<React.SetStateAction<ActionItem[]>>;
  createAction: (input: Omit<ActionItem, "id">) => void;
  updateAction: (id: string, patch: Partial<ActionItem>) => void;
  addActionComment: (id: string, comment: string) => void;
  markActionComplete: (id: string) => void;
  createActionFromStory: (storyTitle: string, owner: string, department: string, recommendedAction: string, relatedRecordId?: string) => void;
  resetDemoData: () => void;
  signals: Signal[];
  rankedSignals: Signal[];
  storyPack: ReturnType<typeof buildStoryPack>;
  dataQuality: ReturnType<typeof computeDataQualityReport>;
  lastGeneratedAt: string;
  refreshSignals: () => void;
}

const DemoStoreContext = createContext<DemoStore | null>(null);

const ACTIONS_KEY = "titan-brief-actions-v1";
const LAST_GENERATED_KEY = "titan-brief-last-generated-v1";

export function DemoStoreProvider({ children }: { children: ReactNode }) {
  const [actions, setActions] = useState<ActionItem[]>(() => {
    if (typeof window === "undefined") return seedActions;
    try {
      const raw = window.localStorage.getItem(ACTIONS_KEY);
      if (!raw) return seedActions;
      const parsed = JSON.parse(raw) as ActionItem[];
      return Array.isArray(parsed) ? parsed : seedActions;
    } catch {
      return seedActions;
    }
  });

  const [lastGeneratedAt, setLastGeneratedAt] = useState<string>(() => {
    if (typeof window === "undefined") return new Date().toISOString();
    const stamp = window.localStorage.getItem(LAST_GENERATED_KEY);
    return stamp ?? new Date().toISOString();
  });

  useEffect(() => {
    window.localStorage.setItem(ACTIONS_KEY, JSON.stringify(actions));
  }, [actions]);

  useEffect(() => {
    window.localStorage.setItem(LAST_GENERATED_KEY, lastGeneratedAt);
  }, [lastGeneratedAt]);

  const data = useMemo<DemoDataBundle>(() => ({ ...demoDataBundle, actions }), [actions]);

  const signals = useMemo(() => generateSignals(data), [data]);
  const rankedSignals = useMemo(() => rankSignals(signals), [signals]);
  const storyPack = useMemo(() => buildStoryPack(rankedSignals, data.decisions, data.actions), [rankedSignals, data.decisions, data.actions]);
  const dataQuality = useMemo(() => computeDataQualityReport(data), [data]);

  const createAction = (input: Omit<ActionItem, "id">) => {
    const id = `a-${Date.now()}`;
    setActions((prev) => [{ ...input, id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, ...prev]);
  };

  const updateAction = (id: string, patch: Partial<ActionItem>) => {
    setActions((prev) => prev.map((action) => (action.id === id ? { ...action, ...patch, updatedAt: new Date().toISOString() } : action)));
  };

  const addActionComment = (id: string, comment: string) => {
    updateAction(id, { comment });
  };

  const markActionComplete = (id: string) => {
    updateAction(id, { status: "Completed" });
  };

  const createActionFromStory = (
    storyTitle: string,
    owner: string,
    department: string,
    recommendedAction: string,
    relatedRecordId?: string,
  ) => {
    createAction({
      title: recommendedAction,
      owner,
      department,
      dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      priority: "High",
      story: storyTitle,
      status: "Open",
      impact: "Executive mitigation action",
      comment: "Created from executive story",
      relatedRecordId,
    });
  };

  const resetDemoData = () => {
    setActions(seedActions);
    const stamp = new Date().toISOString();
    setLastGeneratedAt(stamp);
    window.localStorage.removeItem(ACTIONS_KEY);
    window.localStorage.setItem(LAST_GENERATED_KEY, stamp);
  };

  const refreshSignals = () => {
    setLastGeneratedAt(new Date().toISOString());
  };

  return (
    <DemoStoreContext.Provider
      value={{
        data,
        actions,
        setActions,
        createAction,
        updateAction,
        addActionComment,
        markActionComplete,
        createActionFromStory,
        resetDemoData,
        signals,
        rankedSignals,
        storyPack,
        dataQuality,
        lastGeneratedAt,
        refreshSignals,
      }}
    >
      {children}
    </DemoStoreContext.Provider>
  );
}

export function useDemoStore() {
  const context = useContext(DemoStoreContext);
  if (!context) {
    throw new Error("useDemoStore must be used within DemoStoreProvider");
  }
  return context;
}
