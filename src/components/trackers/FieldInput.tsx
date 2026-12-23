"use client";

import { useId } from "react";
import { Field } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { TextArea } from "@/components/issues/shared";
import type { Value } from "@/lib/formula";
import { isNumeric, TrackerField } from "@/lib/tracker";
import type { Links } from "./shared";

export const asInput = (v: Value | undefined) => (v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));

/** The control for one column. Values are kept as typed; the server checks them. */
export function FieldInput({ field, value, onChange, links, people, disabled }: { field: TrackerField; value: string; onChange: (v: string) => void; links: Links; people: string[]; disabled?: boolean }) {
  const list = useId();
  const label = `${field.label}${field.required ? " (required)" : ""}`;
  const common = { label, value, disabled, required: field.required };
  const change = (e: { target: { value: string } }) => onChange(e.target.value);
  if (field.type === "long") return <TextArea {...common} maxLength={10000} onChange={change} />;
  if (field.type === "choice" || field.type === "yesno" || field.type === "link") {
    const options = field.type === "yesno" ? [["yes", "Yes"], ["no", "No"]] : field.type === "link" ? (links[field.key] ?? []).map((l) => [l.id, l.label]) : (field.options ?? []).map((o) => [o, o]);
    return (
      <SelectField {...common} onChange={change}>
        <option value="">Not set</option>
        {value && !options.some(([v]) => v === value) ? <option value={value}>{field.type === "link" ? "Linked row not available" : value}</option> : null}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </SelectField>
    );
  }
  if (field.type === "person")
    return (
      <>
        <Field {...common} list={list} maxLength={200} onChange={change} />
        <datalist id={list}>{people.map((p) => <option key={p} value={p} />)}</datalist>
      </>
    );
  return <Field {...common} type={isNumeric(field.type) ? "number" : field.type === "date" ? "date" : "text"} step={isNumeric(field.type) ? "any" : undefined} min={field.min} max={field.max} maxLength={10000} onChange={change} />;
}
