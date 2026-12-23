"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { TrackerList } from "@/components/trackers/TrackerList";
import { TrackerScreen } from "@/components/trackers/TrackerScreen";
import type { WorkspacePayload } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

function Trackers({ shared }: { shared: WorkspacePayload }) {
  const params = useSearchParams();
  const id = params.get("id");
  return id ? <TrackerScreen key={id} id={id} shared={shared} startInDesign={params.get("design") === "1"} /> : <TrackerList shared={shared} />;
}

export default function TrackersPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Trackers">Trackers are for shared workspaces, where a team keeps one list together.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Trackers shared={shared} />
    </Suspense>
  );
}
