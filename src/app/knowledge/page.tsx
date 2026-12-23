"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { DocumentView } from "@/components/knowledge/DocumentView";
import { Library } from "@/components/knowledge/Library";
import { useDemoStore } from "@/state/demo-store";
import type { WorkspacePayload } from "@/state/shared-sync";

function Knowledge({ shared }: { shared: WorkspacePayload }) {
  const id = useSearchParams().get("id");
  return id ? <DocumentView key={id} id={id} shared={shared} /> : <Library shared={shared} />;
}

export default function KnowledgePage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Knowledge">The document library is for shared workspaces, where documents are approved and read by colleagues.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Knowledge shared={shared} />
    </Suspense>
  );
}
