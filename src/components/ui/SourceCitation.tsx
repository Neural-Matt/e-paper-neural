import { Database } from "lucide-react";

export function SourceCitation({ sources }: { sources: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <Database className="h-3.5 w-3.5" />
      {sources.map((source) => (
        <span key={source} className="rounded-full bg-slate-100 px-2 py-1">
          {source}
        </span>
      ))}
    </div>
  );
}
