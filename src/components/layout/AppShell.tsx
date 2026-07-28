"use client";

import { ReactNode, useState } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { useUiPreferences } from "@/state/ui-preferences";
import { GuidedDemoOverlay } from "@/components/experience/GuidedDemoOverlay";

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { presentationMode } = useUiPreferences();

  return (
    <div className="flex min-h-screen overflow-x-hidden bg-[#f3f1ea]">
      <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenMenu={() => setMobileOpen(true)} />
        <main className={`min-w-0 flex-1 ${presentationMode ? "p-3 md:p-8" : "p-4 md:p-6"}`}>{children}</main>
      </div>
      <GuidedDemoOverlay />
    </div>
  );
}
