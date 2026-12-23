"use client";

import { ReactNode, useState } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { PrintGuard } from "@/components/data/PrintGuard";
import { useUiPreferences } from "@/state/ui-preferences";
import { GuidedDemoOverlay } from "@/components/experience/GuidedDemoOverlay";
import { CommandPalette } from "@/components/experience/CommandPalette";

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { presentationMode } = useUiPreferences();

  return (
    <>
    <PrintGuard />
    <div className="app-shell flex min-h-screen bg-[var(--background)]">
      <Sidebar collapsed={collapsed || presentationMode} setCollapsed={setCollapsed} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenMenu={() => setMobileOpen(true)} />
        <main className={`mx-auto w-full min-w-0 max-w-[1440px] flex-1 ${presentationMode ? "p-4 md:p-8 text-[1.05rem]" : "p-4 md:p-6"}`}>{children}</main>
      </div>
      <GuidedDemoOverlay />
      <CommandPalette />
    </div>
    </>
  );
}
