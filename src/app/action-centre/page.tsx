"use client";

import { Suspense, useMemo, useState } from "react";
import { CheckCircle2, Plus, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ActionItem } from "@/data/types";
import { departments, users } from "@/data/demo-data";
import { PageHeader } from "@/components/ui/PageHeader";
import { FilterBar } from "@/components/ui/FilterBar";
import { Modal } from "@/components/ui/Modal";
import { ResponsiveTable, TableColumn } from "@/components/ui/ResponsiveTable";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";

const statuses: ActionItem["status"][] = ["Open", "In Progress", "Blocked", "Completed", "Overdue"];
const priorities: ActionItem["priority"][] = ["Low", "Medium", "High", "Critical"];

export default function ActionCentrePage() {
  return (
    <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading action context...</div>}>
      <ActionCentreContent />
    </Suspense>
  );
}

function ActionCentreContent() {
  const { pushToast } = useToast();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { actions, createAction, updateAction, addActionComment, markActionComplete } = useDemoStore();

  const [openModal, setOpenModal] = useState(false);
  const [draft, setDraft] = useState({
    title: "",
    owner: users[0].name,
    department: departments[0].name,
    dueDate: "",
    priority: "Medium" as ActionItem["priority"],
    impact: "",
    story: "Manual executive action",
    recommendedAction: "",
  });

  const view = searchParams.get("view") === "board" ? "board" : "list";
  const search = searchParams.get("search") ?? "";
  const status = searchParams.get("status") ?? "All";
  const priority = searchParams.get("priority") ?? "All";
  const department = searchParams.get("department") ?? "All";
  const owner = searchParams.get("owner") ?? "All";
  const due = searchParams.get("due") ?? "";

  const prefillStory = searchParams.get("story");
  const prefillOwner = searchParams.get("ownerPrefill");
  const prefillRecommendedAction = searchParams.get("recommendedAction");
  const prefillRelatedRecordId = searchParams.get("relatedRecordId");
  const hasPrefill = Boolean(prefillStory && prefillRecommendedAction);

  const effectiveDraft = hasPrefill
    ? {
        ...draft,
        story: prefillStory || draft.story || "Manual executive action",
        title: draft.title || prefillRecommendedAction || "",
        recommendedAction: draft.recommendedAction || prefillRecommendedAction || "",
        owner: prefillOwner || draft.owner || users[0].name,
        department:
          departments.find((item) => item.owner === prefillOwner)?.name || draft.department || departments[0].name,
        impact: draft.impact || (prefillRelatedRecordId ? `Derived from signal ${prefillRelatedRecordId}` : ""),
      }
    : draft;

  const closeModal = () => {
    setOpenModal(false);
    if (hasPrefill) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("story");
      params.delete("ownerPrefill");
      params.delete("recommendedAction");
      params.delete("relatedRecordId");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }
  };

  const updateParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (!value || value === "All" || (key === "view" && value === "list")) {
      params.delete(key);
    } else {
      params.set(key, value);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const filtered = useMemo(() => {
    return actions.filter((item) => {
      return (
        item.title.toLowerCase().includes(search.toLowerCase()) &&
        (status === "All" || item.status === status) &&
        (priority === "All" || item.priority === priority) &&
        (department === "All" || item.department === department) &&
        (owner === "All" || item.owner === owner) &&
        (!due || item.dueDate <= due)
      );
    });
  }, [actions, search, status, priority, department, owner, due]);

  const columns: TableColumn<ActionItem>[] = [
    { key: "title", label: "Action title" },
    {
      key: "owner",
      label: "Owner",
      render: (value, row) => (
        <select
          aria-label={`Owner for ${row.title}`}
          value={String(value)}
          onChange={(event) => updateAction(row.id, { owner: event.target.value })}
          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
        >
          {users.map((user) => (
            <option key={user.id}>{user.name}</option>
          ))}
        </select>
      ),
    },
    {
      key: "department",
      label: "Department",
      render: (value, row) => (
        <select
          aria-label={`Department for ${row.title}`}
          value={String(value)}
          onChange={(event) => updateAction(row.id, { department: event.target.value })}
          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
        >
          {departments.map((dept) => (
            <option key={dept.id}>{dept.name}</option>
          ))}
        </select>
      ),
    },
    {
      key: "dueDate",
      label: "Due date",
      render: (value, row) => (
        <input
          aria-label={`Due date for ${row.title}`}
          type="date"
          value={String(value)}
          onChange={(event) => updateAction(row.id, { dueDate: event.target.value })}
          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
        />
      ),
    },
    {
      key: "priority",
      label: "Priority",
      render: (value, row) => (
        <select
          aria-label={`Priority for ${row.title}`}
          value={String(value)}
          onChange={(event) => updateAction(row.id, { priority: event.target.value as ActionItem["priority"] })}
          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
        >
          {priorities.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      ),
    },
    {
      key: "status",
      label: "Status",
      render: (value, row) => (
        <select
          aria-label={`Status for ${row.title}`}
          value={String(value)}
          onChange={(event) => updateAction(row.id, { status: event.target.value as ActionItem["status"] })}
          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
        >
          {statuses.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      ),
    },
    { key: "impact", label: "Business impact" },
    {
      key: "comment",
      label: "Latest comment",
      render: (value, row) => (
        <input
          aria-label={`Comment for ${row.title}`}
          value={String(value)}
          onChange={(event) => addActionComment(row.id, event.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
        />
      ),
    },
  ];

  const summary = {
    total: filtered.length,
    overdue: filtered.filter((item) => item.status === "Overdue").length,
    blocked: filtered.filter((item) => item.status === "Blocked").length,
    completed: filtered.filter((item) => item.status === "Completed").length,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Action Centre"
        description="Executive action-management with persistence, ownership and completion controls."
        actions={
          <>
            <button
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              onClick={() => updateParam("view", view === "list" ? "board" : "list")}
            >
              {view === "list" ? "Board view" : "List view"}
            </button>
            <button className="rounded-xl bg-[#1e2a44] px-3 py-2 text-sm text-white" onClick={() => setOpenModal(true)}>
              <Plus className="mr-1 inline h-4 w-4" /> New action
            </button>
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Total Actions</p><p className="mt-2 text-2xl font-semibold">{summary.total}</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Overdue</p><p className="mt-2 text-2xl font-semibold text-red-700">{summary.overdue}</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Blocked</p><p className="mt-2 text-2xl font-semibold text-amber-700">{summary.blocked}</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Completed</p><p className="mt-2 text-2xl font-semibold text-emerald-700">{summary.completed}</p></article>
      </section>

      <FilterBar>
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-7">
          <label className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2">
            <Search className="h-4 w-4 text-slate-500" />
            <input aria-label="Search actions" value={search} onChange={(e) => updateParam("search", e.target.value)} placeholder="Search" className="w-full text-sm outline-none" />
          </label>
          <select aria-label="Status filter" value={status} onChange={(e) => updateParam("status", e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm"><option>All</option>{statuses.map((item) => <option key={item}>{item}</option>)}</select>
          <select aria-label="Priority filter" value={priority} onChange={(e) => updateParam("priority", e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm"><option>All</option>{priorities.map((item) => <option key={item}>{item}</option>)}</select>
          <select aria-label="Department filter" value={department} onChange={(e) => updateParam("department", e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm"><option>All</option>{departments.map((item) => <option key={item.id}>{item.name}</option>)}</select>
          <select aria-label="Owner filter" value={owner} onChange={(e) => updateParam("owner", e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm"><option>All</option>{users.map((item) => <option key={item.id}>{item.name}</option>)}</select>
          <input aria-label="Due date filter" type="date" value={due} onChange={(e) => updateParam("due", e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <button onClick={() => router.replace(pathname, { scroll: false })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">Reset filters</button>
        </div>
      </FilterBar>

      {view === "list" ? (
        <div className="space-y-3">
          <ResponsiveTable columns={columns} data={filtered} />
          <div className="flex flex-wrap gap-2">
            {filtered
              .filter((item) => item.status !== "Completed")
              .slice(0, 6)
              .map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    markActionComplete(item.id);
                    pushToast(`Marked complete: ${item.title}`);
                  }}
                  className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                >
                  <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" /> Mark complete: {item.title}
                </button>
              ))}
          </div>
        </div>
      ) : (
        <section className="grid gap-4 lg:grid-cols-5">
          {statuses.map((column) => (
            <article key={column} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">{column}</h3>
              <div className="space-y-2">
                {filtered
                  .filter((item) => item.status === column)
                  .map((item) => (
                    <div key={item.id} className="rounded-xl bg-slate-50 p-3 text-sm">
                      <p className="font-semibold text-slate-900">{item.title}</p>
                      <p className="mt-1 text-slate-600">{item.owner} • {item.department}</p>
                      <p className="mt-1 text-xs text-slate-500">Due {item.dueDate}</p>
                      {item.status !== "Completed" ? (
                        <button
                          className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs text-emerald-800"
                          onClick={() => markActionComplete(item.id)}
                        >
                          Mark complete
                        </button>
                      ) : null}
                    </div>
                  ))}
              </div>
            </article>
          ))}
        </section>
      )}

      <Modal open={openModal || hasPrefill} title="Create New Executive Action" onClose={closeModal}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            createAction({
              title: effectiveDraft.title,
              owner: effectiveDraft.owner,
              department: effectiveDraft.department,
              dueDate: effectiveDraft.dueDate,
              priority: effectiveDraft.priority,
              story: effectiveDraft.story,
              status: "Open",
              impact: effectiveDraft.impact,
              comment: "Action created from Action Centre",
            });
            closeModal();
            setDraft({
              title: "",
              owner: users[0].name,
              department: departments[0].name,
              dueDate: "",
              priority: "Medium",
              impact: "",
              story: "Manual executive action",
              recommendedAction: "",
            });
            pushToast("New action created and saved to demo storage");
          }}
        >
          <input required value={effectiveDraft.title} onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))} placeholder="Action title" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <div className="grid gap-2 sm:grid-cols-2">
            <select value={effectiveDraft.owner} onChange={(e) => setDraft((prev) => ({ ...prev, owner: e.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">{users.map((item) => <option key={item.id}>{item.name}</option>)}</select>
            <select value={effectiveDraft.department} onChange={(e) => setDraft((prev) => ({ ...prev, department: e.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">{departments.map((item) => <option key={item.id}>{item.name}</option>)}</select>
            <select value={effectiveDraft.priority} onChange={(e) => setDraft((prev) => ({ ...prev, priority: e.target.value as ActionItem["priority"] }))} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">{priorities.map((item) => <option key={item}>{item}</option>)}</select>
            <input required type="date" value={effectiveDraft.dueDate} onChange={(e) => setDraft((prev) => ({ ...prev, dueDate: e.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <input value={effectiveDraft.story} onChange={(e) => setDraft((prev) => ({ ...prev, story: e.target.value }))} placeholder="Related executive story" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <textarea required value={effectiveDraft.impact} onChange={(e) => setDraft((prev) => ({ ...prev, impact: e.target.value }))} placeholder="Business impact" className="h-24 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={closeModal} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#1e2a44] px-3 py-2 text-sm text-white">Create action</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
