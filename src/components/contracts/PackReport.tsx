import { figure, periodLabel, ratingChip, ratingLabels } from "@/components/kpis/shared";
import { money, num } from "@/components/trackers/ui";
import { statusLabel } from "@/components/issues/shared";
import { monthLabel, PackContent } from "./shared";

const cell = "px-3 py-2 align-top";

/** Exactly what the client sees. The preview and the client's page both draw this. */
export function PackReport({ title, content }: { title: string; content: PackContent }) {
  const withMoney = content.delivery.some((d) => d.invoiced !== undefined);
  const cash = (n: number | null | undefined) => (n === null || n === undefined ? "—" : money(n, content.currency));
  return (
    <article className="card card-pad min-w-0 space-y-4">
      <div>
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="text-sm text-[var(--ink-2)]">{content.client} · {content.contract} ({content.ref})</p>
        <p className="text-sm text-[var(--ink-3)]">{monthLabel(content.from)} to {monthLabel(content.to)}</p>
      </div>
      {content.summary ? <p className="whitespace-pre-wrap break-words text-sm">{content.summary}</p> : null}
      {content.kpis.length ? (
        <section>
          <h3 className="mb-1 text-sm font-semibold">Performance</h3>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead><tr>{["Measure", "Result", "Target", "Rating"].map((h) => <th key={h} scope="col" className={cell}>{h}</th>)}</tr></thead>
              <tbody>
                {content.kpis.map((k) => (
                  <tr key={k.name} className="border-t border-[var(--line)]">
                    <th scope="row" className={`${cell} font-medium`}>{k.name}</th>
                    <td className={cell}>{k.value === null ? "No figure for this period" : figure(k.value, k.unit)}{k.value !== null && k.period ? <span className="block text-xs text-[var(--ink-3)]">{periodLabel(k.period, "daily")}</span> : null}</td>
                    <td className={cell}>{figure(k.target, k.unit)}</td>
                    <td className={cell}>{k.rating ? <span className={ratingChip[k.rating]}>{ratingLabels[k.rating]}</span> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      <section>
        <h3 className="mb-1 text-sm font-semibold">Delivery</h3>
        {content.delivery.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead><tr>{["Month", "Delivered", ...(withMoney ? ["Invoiced", "Paid"] : [])].map((h) => <th key={h} scope="col" className={cell}>{h}</th>)}</tr></thead>
              <tbody>
                {content.delivery.map((d) => (
                  <tr key={d.period} className="border-t border-[var(--line)]">
                    <th scope="row" className={`${cell} font-medium`}>{monthLabel(d.period)}</th>
                    <td className={cell}>{!d.verified ? "Not yet verified" : d.delivered === null ? "—" : num(d.delivered)}</td>
                    {withMoney ? <><td className={cell}>{cash(d.invoiced)}</td><td className={cell}>{cash(d.paid)}</td></> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-[var(--ink-3)]">Nothing is recorded for these months.</p>
        )}
      </section>
      {content.issues.length ? (
        <section>
          <h3 className="mb-1 text-sm font-semibold">Issues</h3>
          <ul className="space-y-1 text-sm">{content.issues.map((i) => <li key={i.ref}>{i.ref}: {i.title} <span className="chip">{statusLabel(i.status)}</span></li>)}</ul>
        </section>
      ) : null}
    </article>
  );
}
