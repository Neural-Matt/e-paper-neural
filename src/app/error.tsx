"use client";

import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="m-6 rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900">
      <h2 className="font-serif text-2xl">Something went wrong</h2>
      <p className="mt-2 text-sm">Titan Brief encountered an unexpected issue. You can retry without losing your local demo data.</p>
      <button onClick={reset} className="mt-4 rounded-xl border border-red-300 bg-white px-3 py-2 text-sm">
        Retry
      </button>
    </div>
  );
}
