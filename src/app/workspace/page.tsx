"use client";

import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { WorkspaceScreen } from "@/components/workspace/WorkspaceScreen";
import { useDemoStore } from "@/state/demo-store";

export default function WorkspacePage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="My Workspace">My Workspace is for shared workspaces, where you sign in and see the work that is yours.</BrowserOnly>;
  return <WorkspaceScreen shared={shared} />;
}
