"use client";

import { createContext, ReactNode, useContext, useMemo, useState } from "react";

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
    description: "Start with the enterprise health status and executive score.",
    route: "/",
    targetId: "company-health",
  },
  {
    id: "lead-story",
    title: "Lead story",
    description: "Review the top-ranked risk and why it matters.",
    route: "/",
    targetId: "lead-story",
  },
  {
    id: "decisions",
    title: "Decisions required",
    description: "Inspect near-term decisions and owners.",
    route: "/",
    targetId: "decisions-required",
  },
  {
    id: "ask-titan",
    title: "Ask Titan",
    description: "Use intent-aware local intelligence for executive queries.",
    route: "/ask-titan",
  },
  {
    id: "action-centre",
    title: "Action Centre",
    description: "Turn insights into accountable actions.",
    route: "/action-centre",
  },
  {
    id: "data-sources",
    title: "Data sources",
    description: "Validate source freshness and data quality before decisions.",
    route: "/data-sources",
  },
];

interface UiPreferencesContextValue {
  presentationMode: boolean;
  setPresentationMode: (value: boolean) => void;
  onboardingOpen: boolean;
  closeOnboarding: () => void;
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
const ONBOARDING_KEY = "titan-brief-onboarding-dismissed-v1";

export function UiPreferencesProvider({ children }: { children: ReactNode }) {
  const [presentationMode, setPresentationModeState] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(PRESENTATION_KEY) === "true";
  });

  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem(ONBOARDING_KEY) !== "true";
  });

  const [guidedOpen, setGuidedOpen] = useState(false);
  const [guidedStepIndex, setGuidedStepIndex] = useState(0);

  const setPresentationMode = (value: boolean) => {
    setPresentationModeState(value);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(PRESENTATION_KEY, String(value));
    }
  };

  const closeOnboarding = () => {
    setOnboardingOpen(false);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ONBOARDING_KEY, "true");
    }
  };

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
      onboardingOpen,
      closeOnboarding,
      guidedOpen,
      guidedStepIndex,
      guidedSteps,
      startGuidedDemo,
      stopGuidedDemo,
      nextGuidedStep,
      previousGuidedStep,
    }),
    [presentationMode, onboardingOpen, guidedOpen, guidedStepIndex],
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
