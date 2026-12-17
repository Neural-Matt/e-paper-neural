"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";

/** Click a number to edit it in place; Enter saves, Escape cancels. */
export function InlineNumber({ value, display, onSave, label }: { value?: number; display: string; onSave: (value: number) => void; label: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (editing) {
    return (
      <input
        autoFocus
        type="number"
        step="any"
        aria-label={`New value for ${label}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setEditing(false);
          if (e.key === "Enter" && draft.trim() !== "" && !Number.isNaN(Number(draft))) {
            onSave(Number(draft));
            setEditing(false);
          }
        }}
        className="input w-28 py-1 text-xl font-semibold tabular-nums"
      />
    );
  }

  return (
    <button
      type="button"
      title="Click to update"
      onClick={(e) => {
        e.stopPropagation();
        setDraft(value === undefined ? "" : String(value));
        setEditing(true);
      }}
      className="group inline-flex items-center gap-1.5 rounded-md text-2xl font-semibold tabular-nums tracking-tight text-[var(--ink-1)] hover:bg-[var(--surface-2)]"
    >
      {display}
      <Pencil className="h-3.5 w-3.5 text-[var(--ink-3)] opacity-0 group-hover:opacity-100" />
    </button>
  );
}
