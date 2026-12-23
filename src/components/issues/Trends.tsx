import { TableCard } from "@/components/admin/shared";
import { isOpen, Issue, severities, severityLabels } from "@/components/issues/shared";

const cell = "px-4 py-2.5 tabular-nums text-[var(--ink-2)]";
const basis = (n: number, what: string) => `Based on ${n} ${what}${n === 1 ? "" : "s"}.`;

function duration(ms: number) {
  const hours = ms / 3_600_000;
  return hours < 48 ? `${hours.toFixed(1)} hours` : `${(hours / 24).toFixed(1)} days`;
}

/** Figures from the issues this person can see. Confidential reports are left out. */
export function Trends({ issues }: { issues: Issue[] }) {
  const open = issues.filter((i) => !i.confidential);
  const current = open.filter(isOpen);
  const departments = [...new Set(current.map((i) => i.department || "No department"))].sort();
  const caused = open.filter((i) => i.root_cause.trim());
  const causes = new Map<string, { label: string; count: number }>();
  for (const i of caused) {
    const label = i.root_cause.trim().replace(/\s+/g, " ");
    const key = label.toLowerCase().replace(/[.!]+$/, "");
    causes.set(key, { label: causes.get(key)?.label ?? label, count: (causes.get(key)?.count ?? 0) + 1 });
  }
  const repeated = [...causes.values()].filter((c) => c.count > 1).sort((a, b) => b.count - a.count).slice(0, 10);
  const resolved = open.filter((i) => i.resolved_at);
  const average = resolved.reduce((sum, i) => sum + Date.parse(i.resolved_at!) - Date.parse(i.created_at), 0) / (resolved.length || 1);
  const none = <p className="mt-2 text-sm text-[var(--ink-3)]">Not enough data</p>;

  return (
    <section aria-labelledby="trends" className="space-y-3">
      <div>
        <h3 id="trends" className="text-lg font-semibold">Trends</h3>
        <p className="text-xs text-[var(--ink-3)]">From the issues you can see. Confidential reports are not included.</p>
      </div>
      {current.length ? (
        <TableCard title="Open issues by department and severity" description={basis(current.length, "open issue")} head={["Department", ...severities.map((s) => severityLabels[s]), "Total"]}>
          {departments.map((d) => {
            const mine = current.filter((i) => (i.department || "No department") === d);
            return (
              <tr key={d} className="border-t border-[var(--line)]">
                <th scope="row" className="px-4 py-2.5 font-medium">{d}</th>
                {severities.map((s) => (
                  <td key={s} className={cell}>{mine.filter((i) => i.severity === s).length}</td>
                ))}
                <td className={cell}>{mine.length}</td>
              </tr>
            );
          })}
        </TableCard>
      ) : (
        <div className="card card-pad">
          <h4 className="text-sm font-semibold">Open issues by department and severity</h4>
          {none}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="card card-pad min-w-0 [overflow-wrap:anywhere]">
          <h4 className="text-sm font-semibold">Repeated root causes</h4>
          {!caused.length ? none : (
            <>
              <p className="text-xs text-[var(--ink-3)]">{basis(caused.length, "issue with a root cause")}</p>
              {repeated.length ? (
                <ul className="mt-2 space-y-1 text-sm">
                  {repeated.map((c) => (
                    <li key={c.label}>{c.label}: {c.count} issues</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm">No root cause has repeated.</p>
              )}
            </>
          )}
        </div>
        <div className="card card-pad">
          <h4 className="text-sm font-semibold">Average time to resolve</h4>
          {!resolved.length ? none : (
            <>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{duration(average)}</p>
              <p className="text-xs text-[var(--ink-3)]">{basis(resolved.length, "resolved issue")} Counts all hours, from raised to resolved.</p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
