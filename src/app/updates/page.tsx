"use client";

import { Suspense } from "react";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { UpdatesScreen } from "@/components/updates/UpdatesScreen";
import { useDemoStore } from "@/state/demo-store";

export default function UpdatesPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Updates">Regular updates and reports are for shared workspaces, where people sign in to one organisation.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <UpdatesScreen shared={shared} />
    </Suspense>
  );
}
