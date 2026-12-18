"use client";

import Link from "next/link";
import { CalendarDays, Check, FileUp, Sparkles, Users, BellRing, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCalendar } from "@/state/calendar";
import { useDemoStore } from "@/state/demo-store";
import { useReminders } from "@/state/reminders";
import { useAi } from "@/state/use-ai";

/** First-run checklist: five steps that turn the demo into the user's own working dashboard. */
export function SetupChecklist() {
  const { data, settings, updateSettings } = useDemoStore();
  const calendar = useCalendar();
  const reminders = useReminders();
  const ai = useAi();

  const steps = [
    {
      label: "Add your team's emails",
      hint: "So reminders and calendar invites reach them",
      href: "/settings#people",
      icon: Users,
      done: !!settings.userEmail || data.users.some((u) => !!u.email),
    },
    {
      label: "Connect a calendar",
      hint: "Google or Outlook: actions become events with reminders",
      href: "/settings#calendar",
      icon: CalendarDays,
      done: !!calendar.provider,
    },
    {
      label: "Turn on reminders",
      hint: "Desktop alerts and email for due and overdue items",
      href: "/settings#notifications",
      icon: BellRing,
      done: (settings.notifications.browser && reminders.permission === "granted") || settings.notifications.email,
    },
    {
      label: "Connect an AI model",
      hint: "Free options: DeepSeek, OpenRouter, Groq, Ollama",
      href: "/settings#ai",
      icon: Sparkles,
      done: ai.enabled,
    },
    {
      label: "Bring in your data",
      hint: "Drop a CSV of projects, deals or actions",
      href: "/data-sources",
      icon: FileUp,
      done: data.dataSources.some((s) => s.name.startsWith("CSV:")),
    },
  ];

  const done = steps.filter((s) => s.done).length;
  if (settings.setupDismissed || done === steps.length) return null;

  return (
    <section className="card card-pad" aria-label="Get set up">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Make Titan yours</p>
          <p className="text-xs text-[var(--ink-3)]">
            {done} of {steps.length} done · each step takes about a minute
          </p>
        </div>
        <button className="btn btn-ghost btn-sm px-2" aria-label="Hide setup checklist" title="Hide" onClick={() => updateSettings({ setupDismissed: true })}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
        <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {steps.map((step) => (
          <li key={step.label}>
            <Link
              href={step.href}
              className={cn(
                "flex h-full items-start gap-2.5 rounded-xl border p-3 transition",
                step.done ? "border-transparent bg-[var(--surface-2)]" : "border-[var(--line)] hover:border-[var(--accent)] hover:shadow-sm",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                  step.done ? "bg-[var(--good)] text-white" : "bg-[var(--accent-soft)] text-[var(--accent)]",
                )}
              >
                {step.done ? <Check className="h-4 w-4" /> : <step.icon className="h-4 w-4" />}
              </span>
              <span className="min-w-0">
                <span className={cn("block text-sm font-medium", step.done ? "text-[var(--ink-3)] line-through" : "text-[var(--ink-1)]")}>{step.label}</span>
                <span className="block text-xs text-[var(--ink-3)]">{step.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
