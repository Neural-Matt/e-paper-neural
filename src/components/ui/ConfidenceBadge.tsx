import { cn } from "@/lib/utils";

export function ConfidenceBadge({ confidence }: { confidence: number }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold",
        confidence >= 85
          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
          : confidence >= 70
            ? "border-amber-300 bg-amber-50 text-amber-800"
            : "border-red-300 bg-red-50 text-red-800",
      )}
    >
      Confidence {confidence}%
    </span>
  );
}
