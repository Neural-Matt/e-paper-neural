"use client";

import { FormEvent, useState } from "react";
import { Trash2 } from "lucide-react";
import { CollectionKey } from "@/data/types";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { people } from "@/lib/quick-capture";
import { FieldDef, normalizeRecord, schemas } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

type Row = Record<string, unknown> & { id?: string };

export interface EditorTarget {
  collection: CollectionKey;
  record: Row | null;
}

/** Drawer form generated from a collection schema. Pass `target={null}` to close. */
export function RecordEditor({ target, onClose }: { target: EditorTarget | null; onClose: () => void }) {
  if (!target) return null;
  return <EditorForm key={`${target.collection}-${target.record?.id ?? "new"}`} target={target} onClose={onClose} />;
}

function EditorForm({ target, onClose }: { target: EditorTarget; onClose: () => void }) {
  const { data, settings, upsertRecord, removeRecord } = useDemoStore();
  const { pushToast } = useToast();
  const schema = schemas[target.collection];
  const isNew = !target.record?.id;
  const [form, setForm] = useState<Row>(() => ({ ...schema.defaults(), ...(target.record ?? {}) }));

  const personOptions = [...people(data, settings.userName).keys()];
  const departmentOptions = data.departments.map((d) => d.name);

  const set = (key: string, value: unknown) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean: Row = { ...form };
    for (const field of schema.fields) {
      if (field.type === "number") clean[field.key] = clean[field.key] === "" || clean[field.key] === undefined ? undefined : Number(clean[field.key]);
    }
    if (!clean.owner && schema.fields.some((f) => f.key === "owner")) clean.owner = settings.userName;
    if (!clean.department && schema.fields.some((f) => f.key === "department" && f.type === "department")) {
      clean.department = data.users.find((u) => u.name === clean.owner)?.department ?? departmentOptions[0];
    }
    const normalized = normalizeRecord(target.collection, clean, target.record ?? undefined);
    upsertRecord(target.collection, normalized as never);
    pushToast(isNew ? `New ${schema.singular} added` : `${capitalize(schema.singular)} saved`);
    onClose();
  };

  const remove = () => {
    if (!target.record?.id) return;
    const snapshot = target.record;
    removeRecord(target.collection, snapshot.id!);
    pushToast(`${capitalize(schema.singular)} deleted`, { action: { label: "Undo", onClick: () => upsertRecord(target.collection, snapshot as never) } });
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={isNew ? `New ${schema.singular}` : String(form[schema.titleField] ?? `Edit ${schema.singular}`)}
      subtitle={isNew ? "Only the first field is required. Everything else has a sensible default." : `Editing ${schema.singular}`}
      footer={
        <>
          <button form="record-editor" type="submit" className="btn btn-primary">
            {isNew ? `Add ${schema.singular}` : "Save changes"}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          {!isNew ? (
            <button type="button" className="btn btn-ghost ml-auto text-[var(--critical-ink)]" onClick={remove}>
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          ) : null}
        </>
      }
    >
      <form id="record-editor" onSubmit={submit} className="grid grid-cols-2 gap-3">
        {schema.fields.map((field, idx) => (
          <label key={field.key} className={cn("block", field.half ? "col-span-1" : "col-span-2")}>
            <span className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {field.label}
              {field.required ? <span className="text-[var(--critical)]"> *</span> : null}
            </span>
            <FieldInput field={field} value={form[field.key]} onChange={(v) => set(field.key, v)} autoFocus={idx === 0 && isNew} persons={personOptions} departments={departmentOptions} />
          </label>
        ))}
      </form>
    </Drawer>
  );
}

function FieldInput({
  field,
  value,
  onChange,
  autoFocus,
  persons,
  departments,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
  autoFocus?: boolean;
  persons: string[];
  departments: string[];
}) {
  const str = value === undefined || value === null ? "" : String(value);
  switch (field.type) {
    case "textarea":
      return <textarea className="input min-h-20" value={str} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} />;
    case "number":
      return <input className="input tabular-nums" type="number" step="any" value={str} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} />;
    case "date":
      return <input className="input" type="date" value={str.slice(0, 10)} onChange={(e) => onChange(e.target.value)} />;
    case "datetime":
      return <input className="input" type="datetime-local" value={str.slice(0, 16)} onChange={(e) => onChange(e.target.value)} />;
    case "boolean":
      return (
        <span className="flex h-[38px] items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          <span className="text-sm text-[var(--ink-2)]">{value ? "Yes" : "No"}</span>
        </span>
      );
    case "select":
    case "person":
    case "department": {
      const options = field.type === "person" ? persons : field.type === "department" ? departments : field.options ?? [];
      const all = str && !options.includes(str) ? [str, ...options] : options;
      return (
        <select className="input" value={str} onChange={(e) => onChange(e.target.value)} required={field.required}>
          {field.type !== "select" ? <option value="">Choose...</option> : null}
          {all.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }
    default:
      return (
        <input
          className="input"
          value={str}
          onChange={(e) => onChange(e.target.value)}
          required={field.required}
          autoFocus={autoFocus}
          placeholder={field.placeholder}
        />
      );
  }
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
