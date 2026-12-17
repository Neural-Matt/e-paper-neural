import { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ChartCard({
  title,
  subtitle,
  children,
  action,
  height = "h-64",
  className,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
  height?: string;
  className?: string;
}) {
  return (
    <article className={cn("card card-pad", className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--ink-1)]">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-[var(--ink-3)]">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className={cn("mt-4", height)}>{children}</div>
    </article>
  );
}
