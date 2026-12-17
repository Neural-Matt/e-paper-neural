"use client";

import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";

interface GuidedStep {
  id: string;
  title: string;
  description: string;
  route: string;
  targetId?: string;
}

const guidedSteps: GuidedStep[] = [
  {
    id: "health",
    title: "Company health",
    description: "One computed score across finance, commercial, operations and projects. Click any area to drill in.",
    route: "/",
    targetId: "company-health",
  },
  {
    id: "lead-story",
    title: "Lead story",
    description: "Your AI brief and the ranked priorities. One click turns any story into an owned action.",
    route: "/",
    targetId: "priorities",
  },
  {
    id: "decisions",
    title: "Decisions required",
    description: "Approve, defer or delegate pending decisions without leaving the page.",
    route: "/",
    targetId: "decisions-required",
  },
  {
    id: "ask-titan",
    title: "Ask Titan",
    description: "Ask anything about the business. Answers are grounded in your live data.",
    route: "/ask-titan",
  },
  {
    id: "action-centre",
    title: "Action Centre",
    description: "Track every commitment. Press Ctrl+K anywhere to capture a new one in plain English.",
    route: "/action-centre",
  },
  {
    id: "data-sources",
    title: "Data sources",
    description: "Edit any record, import CSVs and check source freshness before you decide.",
    route: "/data-sources",
  },
];

interface UiPreferencesContextValue {
  presentationMode: boolean;
  setPresentationMode: (value: boolean) => void;
  paletteOpen: boolean;
  paletteSeed: string;
  openPalette: (seed?: string) => void;
  closePalette: () => void;
  guidedOpen: boolean;
  guidedStepIndex: number;
  guidedSteps: GuidedStep[];
  startGuidedDemo: () => void;
  stopGuidedDemo: () => void;
  nextGuidedStep: () => void;
  previousGuidedStep: () => void;
}

const UiPreferencesContext = createContext<UiPreferencesContextValue | null>(null);

const PRESENTATION_KEY = "titan-brief-presentation-mode-v1";

export function UiPreferencesProvider({ children }: { children: ReactNode }) {
  const [presentationMode, setPresentationModeState] = useState<boolean>(false);

  useEffect(() => {
    // Restore the saved preference after mount so server and client markup match.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (window.localStorage.getItem(PRESENTATION_KEY) === "true") setPresentationModeState(true);
  }, []);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteSeed, setPaletteSeed] = useState("");

  const [guidedOpen, setGuidedOpen] = useState(false);
  const [guidedStepIndex, setGuidedStepIndex] = useState(0);

  const setPresentationMode = (value: boolean) => {
    setPresentationModeState(value);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(PRESENTATION_KEY, String(value));
    }
  };

  const openPalette = (seed = "") => {
    setPaletteSeed(seed);
    setPaletteOpen(true);
  };

  const closePalette = () => setPaletteOpen(false);

  const startGuidedDemo = () => {
    setGuidedStepIndex(0);
    setGuidedOpen(true);
  };

  const stopGuidedDemo = () => {
    setGuidedOpen(false);
  };

  const nextGuidedStep = () => {
    setGuidedStepIndex((index) => Math.min(index + 1, guidedSteps.length - 1));
  };

  const previousGuidedStep = () => {
    setGuidedStepIndex((index) => Math.max(index - 1, 0));
  };

  const value = useMemo(
    () => ({
      presentationMode,
      setPresentationMode,
      paletteOpen,
      paletteSeed,
      openPalette,
      closePalette,
      guidedOpen,
      guidedStepIndex,
      guidedSteps,
      startGuidedDemo,
      stopGuidedDemo,
      nextGuidedStep,
      previousGuidedStep,
    }),
    [presentationMode, paletteOpen, paletteSeed, guidedOpen, guidedStepIndex],
  );

  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences() {
  const context = useContext(UiPreferencesContext);
  if (!context) {
    throw new Error("useUiPreferences must be used inside UiPreferencesProvider");
  }
  return context;
}
