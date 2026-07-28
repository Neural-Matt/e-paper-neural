"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bell, Menu, Presentation, Search, Sparkles } from "lucide-react";
import { usePathname } from "next/navigation";
import { pageTitles } from "@/components/layout/navigation";
import { organisationName, users } from "@/data/demo-data";
import { useDemoStore } from "@/state/demo-store";
import { useUiPreferences } from "@/state/ui-preferences";

export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname();
  const user = users[0];
  const { data, storyPack } = useDemoStore();
  const { presentationMode, setPresentationMode, startGuidedDemo } = useUiPreferences();
  const [query, setQuery] = useState("");

  const results = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    const stories = storyPack.topFiveStories.map((story) => ({
      id: story.id,
      label: story.title,
      meta: "Story",
      href: `/?story=${story.id}`,
    }));
    const projects = data.projects.map((project) => ({
      id: project.id,
      label: project.name,
      meta: "Project",
      href: `/projects?project=${project.id}`,
    }));
    const actions = data.actions.map((action) => ({
      id: action.id,
      label: action.title,
      meta: "Action",
      href: `/action-centre?search=${encodeURIComponent(action.title)}`,
    }));
    const opportunities = data.opportunities.map((opportunity) => ({
      id: opportunity.id,
      label: opportunity.account,
      meta: "Opportunity",
      href: `/commercial?opportunity=${opportunity.id}`,
    }));

    return [...stories, ...projects, ...actions, ...opportunities]
      .filter((item) => item.label.toLowerCase().includes(q))
      .slice(0, 8);
  }, [data.actions, data.opportunities, data.projects, query, storyPack.topFiveStories]);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-[#fcfbf7]/95 backdrop-blur">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-6">
        <button
          className="rounded-lg border border-slate-300 p-2 md:hidden"
          aria-label="Open navigation"
          onClick={onOpenMenu}
        >
          <Menu className="h-4 w-4" />
        </button>
        <div>
          <p className="text-xs uppercase tracking-[0.12em] text-slate-500">{organisationName}</p>
          <h1 className={`font-serif text-slate-900 ${presentationMode ? "text-[1.75rem]" : "text-2xl"}`}>{pageTitles[pathname] ?? "Titan Brief"}</h1>
        </div>
        <div className="ml-auto flex w-full items-center gap-2 md:w-auto">
          <div className={`relative min-w-0 flex-1 md:flex-none ${presentationMode ? "md:w-96" : "md:w-72"}`}>
            <label className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2">
              <Search className="h-4 w-4 text-slate-500" />
              <input
                aria-label="Global search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search stories, projects, actions"
                className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
              />
            </label>
            {results.length > 0 ? (
              <div className="absolute z-50 mt-2 w-full rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                {results.map((result) => (
                  <Link
                    key={result.id}
                    href={result.href}
                    className="block rounded-lg px-2 py-2 text-sm text-slate-800 hover:bg-slate-100"
                    onClick={() => setQuery("")}
                  >
                    <p className="font-semibold">{result.label}</p>
                    <p className="text-xs text-slate-500">{result.meta}</p>
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
          <button
            aria-label="Toggle presentation mode"
            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${presentationMode ? "border-[#1e2a44] bg-[#1e2a44] text-white" : "border-slate-300 bg-white text-slate-700"}`}
            onClick={() => setPresentationMode(!presentationMode)}
          >
            <Presentation className="mr-1 inline h-4 w-4" />
            {presentationMode ? "Exit Presentation" : "Presentation"}
          </button>
          <button
            aria-label="Start guided demo"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            onClick={startGuidedDemo}
          >
            <Sparkles className="mr-1 inline h-4 w-4" /> Guided Demo
          </button>
          {!presentationMode ? (
            <button aria-label="Notifications" className="rounded-xl border border-slate-300 bg-white p-2">
              <Bell className="h-4 w-4 text-slate-700" />
            </button>
          ) : null}
          {!presentationMode ? (
            <div className="hidden items-center gap-3 rounded-xl border border-slate-300 bg-white px-3 py-2 md:flex">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1c2a44] text-xs font-semibold text-white">
                {user.initials}
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">{user.name}</p>
                <p className="text-xs text-slate-500">{user.role}</p>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
