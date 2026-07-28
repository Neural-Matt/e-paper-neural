import { ExecutiveStory } from "@/data/types";
import { ConfidenceBadge } from "@/components/ui/ConfidenceBadge";
import { SourceCitation } from "@/components/ui/SourceCitation";
import { cn } from "@/lib/utils";

export function StoryCard({ story }: { story: ExecutiveStory }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-700">
          {story.category}
        </span>
        <span
          className={cn(
            "rounded-full px-2 py-1 text-xs font-semibold",
            story.severity === "Critical" && "bg-red-100 text-red-900",
            story.severity === "High" && "bg-amber-100 text-amber-900",
            story.severity === "Medium" && "bg-sky-100 text-sky-900",
            story.severity === "Low" && "bg-emerald-100 text-emerald-900",
          )}
        >
          {story.severity}
        </span>
        <ConfidenceBadge confidence={story.confidence} />
      </div>
      <h3 className="text-xl font-semibold text-slate-900">{story.title}</h3>
      <p className="mt-2 text-sm text-slate-700">{story.summary}</p>
      <p className="mt-3 text-sm text-slate-700">
        <span className="font-semibold text-slate-900">Why it matters:</span> {story.whyItMatters}
      </p>
      <p className="mt-2 text-sm text-slate-700">
        <span className="font-semibold text-slate-900">Owner:</span> {story.owner}
      </p>
      <div className="mt-4">
        <SourceCitation sources={story.sources} />
      </div>
    </article>
  );
}
