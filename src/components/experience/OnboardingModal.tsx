"use client";

import Link from "next/link";
import { Modal } from "@/components/ui/Modal";
import { useUiPreferences } from "@/state/ui-preferences";

export function OnboardingModal() {
  const { onboardingOpen, closeOnboarding } = useUiPreferences();

  return (
    <Modal open={onboardingOpen} onClose={closeOnboarding} title="Welcome to Titan Brief">
      <div className="space-y-4 text-sm text-slate-700">
        <p>
          Titan Brief converts cross-functional business records into a daily executive intelligence edition so leaders can
          identify what changed, what matters most, and what to do next.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">Systems Read</p>
            <p className="mt-1">Projects, CRM pipeline, finance trackers, operational dashboards and action registers.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">Story Generation</p>
            <p className="mt-1">Signals are generated from deterministic business rules and ranked by transparent weighted score.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">Evidence Verification</p>
            <p className="mt-1">Each signal carries source, owner, confidence score and record-level evidence.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">Action Conversion</p>
            <p className="mt-1">Executives can create, assign, and track mitigation actions directly from stories.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          <button onClick={closeOnboarding} className="rounded-xl bg-[#1e2a44] px-4 py-2 text-sm font-semibold text-white">
            Explore Demo
          </button>
          <Link href="/daily-brief" onClick={closeOnboarding} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800">
            View Daily Brief
          </Link>
          <Link href="/ask-titan" onClick={closeOnboarding} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800">
            Ask Titan
          </Link>
        </div>
      </div>
    </Modal>
  );
}
