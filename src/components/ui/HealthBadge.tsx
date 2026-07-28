import { cn } from "@/lib/utils";

export function HealthBadge({ score }: { score: number }) {
  const tone = score >= 80 ? "positive" : score >= 65 ? "warning" : "critical";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold",
        tone === "positive" && "bg-emerald-100 text-emerald-900",
        tone === "warning" && "bg-amber-100 text-amber-900",
        tone === "critical" && "bg-red-100 text-red-900",
      )}
    >
      Health {score}
    </span>
  );
}
