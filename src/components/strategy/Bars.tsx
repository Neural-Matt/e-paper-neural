import { Item } from "./model";

function Bar({ label, value, note }: { label: string; value: number | null; note: string }) {
  return (
    <div className="min-w-0 flex-1 basis-40">
      <p className="flex justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--ink-2)]">{label}</span>
        <span>{value === null ? "No figures yet" : `${value}%`}</span>
      </p>
      {value === null ? (
        <div className="mt-1 h-2 rounded-full border border-dashed border-[var(--line-strong)]" aria-hidden />
      ) : (
        <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--surface-2)] ring-1 ring-[var(--line)]">
          <div className="h-full bg-[var(--series-1)]" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
        </div>
      )}
      <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">{note}</p>
    </div>
  );
}

/** Results and activity are kept apart: finishing tasks does not prove the outcome arrived. */
export function Bars({ item }: { item: Item }) {
  const missing = (n: number) => `${n} linked ${n === 1 ? "figure" : "figures"} missing`;
  return (
    <div className="flex flex-wrap gap-3">
      <Bar label="Results" value={item.results} note={missing(item.resultsMissing)} />
      <Bar label="Activity" value={item.activity} note={missing(item.activityMissing)} />
    </div>
  );
}
