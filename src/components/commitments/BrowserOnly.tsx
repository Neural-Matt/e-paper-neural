import { PageHeader } from "@/components/ui/PageHeader";

export function BrowserOnly({ title, children }: { title: string; children: string }) {
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title={title} />
      <p className="card card-pad text-sm text-[var(--ink-2)]">{children} This workspace is saved only in this browser.</p>
    </div>
  );
}
