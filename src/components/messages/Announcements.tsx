"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { formatWhen, TextArea } from "@/components/issues/shared";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import type { announcementKinds as serverKinds } from "@/server/announcements";
import { can } from "@/server/permissions";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Announcement, MessageText } from "./shared";

// The server module cannot be imported into the browser, so the type keeps this list in step with it.
const announcementKinds: typeof serverKinds = ["Announcement", "Policy update", "Management directive", "Emergency", "Recognition", "Operational instruction"];

export const isExpired = (a: Announcement) => Boolean(a.expiresAt) && Date.parse(a.expiresAt!) <= Date.now();
export const isCurrent = (a: Announcement) => !a.withdrawnAt && !a.scheduled && !isExpired(a);
export const needsAttention = (a: Announcement) => isCurrent(a) && a.forMe && (a.mustAcknowledge ? !a.acknowledgedAt : !a.readAt);

export function Announcements({ items, shared, openId, reload }: { items: Announcement[]; shared: WorkspacePayload; openId: string | null; reload: () => Promise<void> }) {
  const [creating, setCreating] = useState(false);
  const publisher = can(shared.member.permissions, "announcements.publish");
  const zone = shared.tenant.timezone;
  const current = items.filter(isCurrent);
  const rest = items.filter((a) => !isCurrent(a));
  const opened = items.find((a) => a.id === openId);

  const row = (a: Announcement) => (
    <li key={a.id} className="card">
      <Link href={`/messages?announcement=${encodeURIComponent(a.id)}`} scroll={false} className="block space-y-1 rounded-2xl p-4 row-hover">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className={a.kind === "Emergency" ? "chip chip-critical" : "chip"}>{a.kind}</span>
          {needsAttention(a) ? <span className="chip chip-warn">{a.mustAcknowledge ? "Please confirm" : "New"}</span> : null}
          {a.withdrawnAt ? <span className="chip">Withdrawn</span> : a.scheduled ? <span className="chip">Scheduled</span> : isExpired(a) ? <span className="chip">Expired</span> : null}
        </span>
        <span className="block font-semibold [overflow-wrap:anywhere]">{a.title}</span>
        <span className="block text-xs text-[var(--ink-3)]">{a.author} · {formatWhen(a.publishAt, zone)}</span>
      </Link>
    </li>
  );

  return (
    <div className="max-w-3xl space-y-3">
      {publisher ? <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New announcement</button> : null}
      {current.length ? <ul className="space-y-2">{current.map(row)}</ul> : <p className="card card-pad text-sm text-[var(--ink-3)]">There are no current announcements.</p>}
      {rest.length ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Scheduled, expired and withdrawn ({rest.length})</summary>
          <ul className="mt-2 space-y-2">{rest.map(row)}</ul>
        </details>
      ) : null}
      {opened ? <Reading key={opened.id} a={opened} publisher={publisher} zone={zone} reload={reload} /> : openId ? <Missing /> : null}
      {creating ? <NewAnnouncement shared={shared} onClose={() => setCreating(false)} onSaved={async () => { await reload(); setCreating(false); }} /> : null}
    </div>
  );
}

function useClose() {
  const router = useRouter();
  return () => router.replace("/messages?tab=announcements", { scroll: false });
}

function Missing() {
  const close = useClose();
  return (
    <Drawer open onClose={close} title="Announcement not available">
      <p className="text-sm text-[var(--ink-2)]">It may have expired or been withdrawn, or it was not addressed to you.</p>
    </Drawer>
  );
}

function Reading({ a, publisher, zone, reload }: { a: Announcement; publisher: boolean; zone: string; reload: () => Promise<void> }) {
  const close = useClose();
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [confirmWithdraw, setConfirm] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const recorded = useRef(false);
  const unread = a.forMe && !a.readAt && !a.withdrawnAt && !a.scheduled;

  useEffect(() => {
    if (!unread || recorded.current) return;
    recorded.current = true;
    api("/api/v1/announcements", "PATCH", { id: a.id, action: "read" }).then(reload, (caught: Error) => setReadError(caught.message));
  }, [a.id, unread, reload]);

  const mark = (action: "acknowledge" | "withdraw", done: string) => {
    if (busy) return;
    void run(async () => {
      await api("/api/v1/announcements", "PATCH", { id: a.id, action });
      pushToast(done);
      setConfirm(false);
      await reload();
    });
  };
  const outstanding = a.outstanding ?? [];

  return (
    <Drawer open onClose={close} title={a.title} subtitle={`${a.kind} · ${a.author} · ${formatWhen(a.publishAt, zone)}`}>
      <div className="space-y-4">
        <MessageText text={a.body} />
        {a.expiresAt ? <p className="text-xs text-[var(--ink-3)]">Expires {formatWhen(a.expiresAt, zone)}</p> : null}
        <FormError message={error ?? readError} />
        {a.mustAcknowledge && a.forMe && isCurrent(a) ? (
          a.acknowledgedAt ? (
            <p role="status" className="chip chip-good">You confirmed this on {formatWhen(a.acknowledgedAt, zone)}</p>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => mark("acknowledge", "Confirmed")}>Confirm I have read this</button>
          )
        ) : null}
        {publisher ? (
          <section className="space-y-2 border-t border-[var(--line)] pt-3 text-sm">
            <p>Sent to {a.unit ?? "all staff"}: {a.audience ?? 0} {a.audience === 1 ? "person" : "people"}.</p>
            {a.mustAcknowledge ? (
              <>
                <p>{a.acknowledged ?? 0} confirmed, {Math.max((a.audience ?? 0) - (a.acknowledged ?? 0), 0)} outstanding.</p>
                {a.confirmed?.length ? (
                  <details>
                    <summary className="cursor-pointer font-medium">Who has confirmed</summary>
                    <ul className="mt-1 list-disc pl-5">{a.confirmed.map((c, i) => <li key={i}>{c.name}, {formatWhen(c.at, zone)}</li>)}</ul>
                  </details>
                ) : null}
                {outstanding.length ? (
                  <details>
                    <summary className="cursor-pointer font-medium">Who has not confirmed</summary>
                    <ul className="mt-1 list-disc pl-5">{outstanding.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}</ul>
                  </details>
                ) : null}
              </>
            ) : (
              <p className="text-[var(--ink-3)]">Confirmation was not asked for.</p>
            )}
            {a.withdrawnAt ? (
              <p>Withdrawn {formatWhen(a.withdrawnAt, zone)}.</p>
            ) : confirmWithdraw ? (
              <div className="flex flex-wrap items-center gap-2">
                <span>Withdraw it for everyone?</span>
                <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => mark("withdraw", "Withdrawn")}>Withdraw</button>
                <button type="button" className="btn btn-sm" onClick={() => setConfirm(false)}>Keep it</button>
              </div>
            ) : (
              <button type="button" className="btn btn-sm" onClick={() => setConfirm(true)}>Withdraw</button>
            )}
          </section>
        ) : null}
      </div>
    </Drawer>
  );
}

function NewAnnouncement({ shared, onClose, onSaved }: { shared: WorkspacePayload; onClose: () => void; onSaved: () => Promise<void> }) {
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [kind, setKind] = useState<string>(announcementKinds[0]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [unitId, setUnit] = useState("");
  const [later, setLater] = useState(false);
  const [publishAt, setPublish] = useState("");
  const [expiresAt, setExpires] = useState("");
  const [mustAcknowledge, setMust] = useState(false);
  const iso = (value: string) => (value ? new Date(value).toISOString() : null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    void run(async () => {
      await api("/api/v1/announcements", "POST", { kind, title, body, unitId: unitId || null, mustAcknowledge, publishAt: later ? iso(publishAt) : null, expiresAt: iso(expiresAt) });
      pushToast(later ? "Announcement scheduled" : "Announcement published");
      await onSaved();
    });
  };

  return (
    <Drawer open onClose={onClose} title="New announcement">
      <form onSubmit={submit} className="space-y-4">
        <SelectField label="Type" autoFocus value={kind} onChange={(e) => setKind(e.target.value)}>
          {announcementKinds.map((k) => <option key={k}>{k}</option>)}
        </SelectField>
        <Field label="Title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        <TextArea label="Announcement" required rows={6} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
        <SelectField label="Who is it for" value={unitId} hint={unitId ? "Includes the teams below it." : undefined} onChange={(e) => setUnit(e.target.value)}>
          <option value="">All staff</option>
          {shared.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </SelectField>
        <fieldset className="space-y-1 text-sm">
          <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">Publish</legend>
          <label className="mr-4 inline-flex items-center gap-2"><input type="radio" name="when" checked={!later} onChange={() => setLater(false)} />Now</label>
          <label className="inline-flex items-center gap-2"><input type="radio" name="when" checked={later} onChange={() => setLater(true)} />Later</label>
        </fieldset>
        {later ? <Field label="Publish at (your local time)" type="datetime-local" required value={publishAt} onChange={(e) => setPublish(e.target.value)} /> : null}
        <Field label="Expires (optional)" type="datetime-local" value={expiresAt} onChange={(e) => setExpires(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mustAcknowledge} onChange={(e) => setMust(e.target.checked)} />
          Ask people to confirm they have read it
        </label>
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">{later ? "Schedule" : "Publish"}</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
