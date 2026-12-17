"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useUiPreferences } from "@/state/ui-preferences";

export function GuidedDemoOverlay() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    guidedOpen,
    guidedStepIndex,
    guidedSteps,
    stopGuidedDemo,
    nextGuidedStep,
    previousGuidedStep,
  } = useUiPreferences();

  const step = guidedSteps[guidedStepIndex];

  useEffect(() => {
    if (!guidedOpen || !step) return;
    if (pathname !== step.route) {
      router.push(step.route);
      return;
    }
    if (step.targetId) {
      const targetId = step.targetId;
      requestAnimationFrame(() => {
        const element = document.getElementById(targetId);
        element?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [guidedOpen, guidedStepIndex, guidedSteps, pathname, router, step]);

  if (!guidedOpen || !step) return null;

  const isFirst = guidedStepIndex === 0;
  const isLast = guidedStepIndex === guidedSteps.length - 1;

  return (
    <div className="pointer-events-none fixed inset-0 z-[70]">
      <div className="pointer-events-auto absolute bottom-4 right-4 max-w-sm rise rounded-2xl border border-[var(--line)] bg-white p-4 shadow-2xl">
        <p className="kicker">Guided tour</p>
        <h3 className="mt-1 text-base font-semibold text-[var(--ink-1)]">{step.title}</h3>
        <p className="mt-2 text-sm text-slate-700">{step.description}</p>
        <p className="mt-2 text-xs text-slate-500">
          Step {guidedStepIndex + 1} of {guidedSteps.length}
        </p>
        <div className="mt-4 flex items-center gap-2">
          <button
            className="btn btn-sm"
            disabled={isFirst}
            onClick={previousGuidedStep}
          >
            Back
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={isLast ? stopGuidedDemo : nextGuidedStep}
          >
            {isLast ? "Finish" : "Next"}
          </button>
          <button className="ml-auto rounded-lg px-3 py-2 text-xs text-slate-600 underline" onClick={stopGuidedDemo}>
            Exit tour
          </button>
        </div>
      </div>
    </div>
  );
}
