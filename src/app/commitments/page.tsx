"use client";

import { Suspense } from "react";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { CommitmentsScreen } from "@/components/commitments/CommitmentsScreen";
import { useDemoStore } from "@/state/demo-store";

export default function CommitmentsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Commitments">Commitments are for shared workspaces, where people sign in to one organisation and agree work with each other.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <CommitmentsScreen shared={shared} />
    </Suspense>
  );
}
