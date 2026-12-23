import { AlertOctagon, AlertTriangle, ArrowUpRight, CheckCircle2, Info } from "lucide-react";
import { Severity } from "@/data/types";
import { cn } from "@/lib/utils";

const severityStyle: Record<Severity, { dot: string; chip: string; Icon: typeof Info }> = {
  Critical: { dot: "bg-[var(--critical)]", chip: "chip-critical", Icon: AlertOctagon },
  High: { dot: "bg-[var(--serious)]", chip: "chip-warn", Icon: AlertTriangle },
  Medium: { dot: "bg-[var(--warn)]", chip: "chip-warn", Icon: Info },
  Low: { dot: "bg-slate-400", chip: "", Icon: Info },
  Positive: { dot: "bg-[var(--good)]", chip: "chip-good", Icon: ArrowUpRight },
};

export function SeverityDot({ severity, className }: { severity: Severity; className?: string }) {
  return <span aria-hidden className={cn("inline-block h-2 w-2 shrink-0 rounded-full", severityStyle[severity].dot, className)} />;
}

export function SeverityChip({ severity }: { severity: Severity }) {
  const { chip, Icon } = severityStyle[severity];
  return (
    <span className={cn("chip", chip)}>
      <Icon className="h-3 w-3" />
      {severity}
    </span>
  );
}

const statusTone: Record<string, string> = {
  Completed: "chip-good",
  "On Track": "chip-good",
  Healthy: "chip-good",
  Approved: "chip-good",
  Current: "chip-good",
  Won: "chip-good",
  "In Progress": "chip-ai",
  Open: "",
  Pending: "",
  Delegated: "chip-ai",
  Deferred: "",
  "At Risk": "chip-warn",
  Delayed: "chip-critical",
  Blocked: "chip-critical",
  Overdue: "chip-critical",
  Error: "chip-critical",
  Lost: "chip-critical",
};

export function StatusChip({ status, onClick, title }: { status: string; onClick?: () => void; title?: string }) {
  const tone = statusTone[status] ?? "";
  const Icon = tone === "chip-good" ? CheckCircle2 : tone === "chip-critical" ? AlertOctagon : tone === "chip-warn" ? AlertTriangle : null;
  const content = (
    <>
      {Icon ? <Icon className="h-3 w-3" /> : null}
      {status}
    </>
  );
  if (onClick) {
    return (
      <button type="button" title={title ?? "Click to change"} onClick={onClick} className={cn("chip cursor-pointer hover:ring-1 hover:ring-[var(--line-strong)]", tone)}>
        {content}
      </button>
    );
  }
  return <span className={cn("chip", tone)}>{content}</span>;
}

export function ScoreRing({ score, size = 112, label }: { score: number | null; size?: number; label?: string }) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const value = score ?? 0;
  const color = value >= 80 ? "var(--good)" : value >= 65 ? "var(--warn)" : "var(--critical)";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" role="img" aria-label={score === null ? `${label ?? "Score"}: no data` : `${label ?? "Score"} ${score} of 100`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eceef2" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={score === null ? 0 : stroke}
          strokeLinecap="round"
          strokeDasharray={`${(value / 100) * c} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-semibold tabular-nums text-[var(--ink-1)]">{score ?? "–"}</span>
        <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">{score === null ? "no data" : "of 100"}</span>
      </div>
    </div>
  );
}

export function MiniBar({ value, tone }: { value: number; tone?: "good" | "warn" | "critical" | "neutral" }) {
  const resolved = tone ?? (value >= 80 ? "good" : value >= 65 ? "warn" : "critical");
  const color =
    resolved === "good" ? "var(--good)" : resolved === "warn" ? "var(--warn)" : resolved === "critical" ? "var(--critical)" : "var(--series-1)";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eceef2]">
      <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}
