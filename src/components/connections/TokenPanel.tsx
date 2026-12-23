"use client";

import { useState } from "react";
import { hookPath } from "./shared";

function Copy({ label, value }: { label: string; value: string }) {
  const [note, setNote] = useState("");
  const copy = () => {
    const failed = () => setNote("Could not copy. Select the text and copy it yourself.");
    if (!navigator.clipboard) return failed();
    navigator.clipboard.writeText(value).then(() => setNote("Copied."), failed);
  };
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-[var(--ink-2)]">{label}</p>
      <p className="select-all break-all rounded-lg bg-[var(--surface-2)] px-3 py-2 font-mono text-xs">{value}</p>
      <button type="button" className="btn btn-sm" onClick={copy}>Copy {label.toLowerCase()}</button>
      <span role="status" className="ml-2 text-xs">{note}</span>
    </div>
  );
}

export function TokenPanel({ id, token, onDone }: { id: string; token: string; onDone: () => void }) {
  return (
    <section className="card card-pad space-y-3" aria-label="New webhook token">
      <h3 className="font-semibold">Copy this token now</h3>
      <p className="text-sm text-[var(--warn-ink)]">It is shown once. Titan keeps only a fingerprint of it.</p>
      <Copy label="Address" value={`${window.location.origin}${hookPath(id)}`} />
      <Copy label="Token" value={token} />
      <Copy label="Header" value={`Authorization: Bearer ${token}`} />
      <p className="text-sm text-[var(--ink-2)]">The other system sends data with a POST request to the address, with this header.</p>
      <button type="button" className="btn btn-primary" onClick={onDone}>I have saved the token</button>
    </section>
  );
}
