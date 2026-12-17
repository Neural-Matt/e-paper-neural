import { ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function StatTile({
  label,
  value,
  delta,
  direction,
  tone = "neutral",
  context,
  onClick,
  footer,
}: {
  label: string;
  value: ReactNode;
  delta?: string;
  direction?: "up" | "down" | "flat";
  tone?: "positive" | "warning" | "critical" | "neutral";
  context?: string;
  onClick?: () => void;
  footer?: ReactNode;
}) {
  const Arrow = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : ArrowRight;
  const Wrapper = onClick ? "button" : "div";
  return (
    <Wrapper
      onClick={onClick}
      className={cn("card card-pad block w-full text-left", onClick && "cursor-pointer hover:border-[var(--line-strong)] hover:shadow-md")}
    >
      <p className="text-xs font-medium text-[var(--ink-3)]">{label}</p>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-[var(--ink-1)]">{value}</span>
        {delta ? (
          <span
            className={cn(
              "chip",
              tone === "positive" && "chip-good",
              tone === "warning" && "chip-warn",
              tone === "critical" && "chip-critical",
            )}
          >
            <Arrow className="h-3 w-3" />
            {delta}
          </span>
        ) : null}
      </div>
      {context ? <p className="mt-1.5 line-clamp-2 text-xs text-[var(--ink-3)]">{context}</p> : null}
      {footer}
    </Wrapper>
  );
}
