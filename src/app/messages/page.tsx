"use client";

import { Suspense } from "react";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { MessagesScreen } from "@/components/messages/MessagesScreen";
import { useDemoStore } from "@/state/demo-store";

export default function MessagesPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Messages">Messages and announcements are for shared workspaces, where people sign in to one organisation.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <MessagesScreen shared={shared} />
    </Suspense>
  );
}
