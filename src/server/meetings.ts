import { z } from "zod";
import { createIn } from "./commitments";
import type { Database, Tx } from "./db";
import { measured, visibleKpis } from "./kpis";
import { logEvent, nextRef, notify } from "./notify";
import { scopeFor } from "./permissions";
import { addDays, dateIn, instant, isDay, timeIn } from "./policy";
import { inScope } from "./records";
import { Actor, AppError, withTenant } from "./tenancy";
import { today } from "./trackers";

const id = z.string().min(1).max(100);
const agendaItem = z.object({ id, title: z.string().trim().min(1).max(300), notes: z.string().max(4000).default(""), link: z.string().max(300).regex(/^(\/(?![/\\]).*)?$/).default("") });
export const meetingSchema = z.object({
  id: id.optional(), version: z.number().int().optional(), title: z.string().trim().min(1, "Name the meeting.").max(200), kind: z.enum(["executive", "departmental", "board", "project", "client", "other"]).default("other"), startsAt: z.iso.datetime(), minutes: z.number().int().min(5).max(1440).default(60),
  place: z.string().trim().max(500).default(""), repeat: z.enum(["daily", "weekly", "monthly", "quarterly"]).nullable().default(null), approverId: id.nullable().default(null), people: z.array(id).max(300).default([]), agenda: z.array(agendaItem).max(100).default([]),
});
interface Meeting { id: string; ref: string; title: string; kind: string; starts_at: Date | string; minutes: number; place: string; series_id: string; repeat: string | null; organiser_id: string; approver_id: string | null; status: string; agenda: z.infer<typeof agendaItem>[]; notes: string; transcript: string; minutes_status: string; version: number }

/** Meetings are private to the people in them. Administrators get no special sight. */
async function open(tx: Tx, actor: Actor, meetingId: string, organiser = false) {
  const [m] = await tx.query<Meeting>("select m.* from meeting m where m.id = $1 and ($2 in (m.organiser_id, coalesce(m.approver_id, '')) or exists (select 1 from meeting_member p where p.meeting_id = m.id and p.membership_id = $2)) for update of m", [meetingId, actor.membershipId]);
  if (!m) throw new AppError(404, "Meeting not found.", "not_found");
  if (organiser && m.organiser_id !== actor.membershipId) throw new AppError(403, "Only the organiser can do this.", "forbidden");
  return m;
}
async function setPeople(tx: Tx, tenantId: string, m: { id: string; title: string; ref: string }, people: string[]) {
  const unique = [...new Set(people)];
  if ((await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [unique])).length !== unique.length) throw new AppError(400, "Choose active members only.");
  await tx.query("delete from meeting_member where meeting_id = $1 and not membership_id = any($2::text[])", [m.id, unique]);
  for (const p of unique) await tx.query("insert into meeting_member(tenant_id, meeting_id, membership_id) values ($1, $2, $3) on conflict do nothing", [tenantId, m.id, p]);
  return unique;
}
const invite = (tx: Tx, tenantId: string, m: { id: string; title: string; ref: string }, to: string, when: string, key = "invite") => notify(tx, tenantId, { to, kind: "meeting", category: "updates", title: `${key === "invite" ? "Meeting" : "Meeting moved"}: ${m.title}`, body: when, link: `/meetings?id=${m.id}`, key: `meeting:${m.id}:${key}`, meta: { ref: m.ref, due: when, action: "Say whether you can come." } });

export function saveMeeting(db: Database, actor: Actor, input: z.infer<typeof meetingSchema>) {
  return withTenant(db, actor, async (tx) => {
    if (scopeFor(actor.permissions, "users", "read") !== "all") throw new AppError(403, "You do not have permission to arrange meetings.", "forbidden");
    if (input.approverId === actor.membershipId) throw new AppError(400, "Someone else has to approve the minutes.");
    const [t] = await tx.query<{ timezone: string }>("select timezone from tenant"), at = new Date(input.startsAt), when = `${dateIn(t.timezone, at)} ${timeIn(t.timezone, at)}`;
    const people = [actor.membershipId, ...input.people, ...(input.approverId ? [input.approverId] : [])];
    if (input.id) {
      const m = await open(tx, actor, input.id, true);
      if (m.version !== input.version) throw new AppError(409, "Someone else changed this meeting. Reload to see the latest version.", "conflict");
      if (m.status !== "scheduled") throw new AppError(409, "This meeting has already been held or cancelled.", "wrong_state");
      await tx.query("update meeting set title = $2, kind = $3, starts_at = $4, minutes = $5, place = $6, repeat = $7, approver_id = $8, agenda = $9::jsonb, version = version + 1 where id = $1", [m.id, input.title, input.kind, at, input.minutes, input.place, input.repeat, input.approverId, JSON.stringify(input.agenda)]);
      const moved = new Date(m.starts_at).getTime() !== at.getTime(), next = { id: m.id, ref: m.ref, title: input.title };
      for (const p of await setPeople(tx, actor.tenantId, m, people)) if (p !== actor.membershipId) { await invite(tx, actor.tenantId, next, p, when); if (moved) await invite(tx, actor.tenantId, next, p, when, `moved:${at.toISOString()}`); }
      return { id: m.id };
    }
    const ref = await nextRef(tx, actor.tenantId, "MTG");
    const [m] = await tx.query<{ id: string }>("insert into meeting(tenant_id, ref, title, kind, starts_at, minutes, place, series_id, repeat, organiser_id, approver_id, agenda) values ($1, $2, $3, $4, $5, $6, $7, gen_random_uuid()::text, $8, $9, $10, $11::jsonb) returning id", [actor.tenantId, ref, input.title, input.kind, at, input.minutes, input.place, input.repeat, actor.membershipId, input.approverId, JSON.stringify(input.agenda)]);
    for (const p of await setPeople(tx, actor.tenantId, { id: m.id, ref, title: input.title }, people)) if (p !== actor.membershipId) await invite(tx, actor.tenantId, { id: m.id, ref, title: input.title }, p, when);
    return { id: m.id };
  });
}

export function listMeetings(db: Database, actor: Actor) {
  return withTenant(db, actor, (tx) => tx.query(
    `select m.id, m.ref, m.title, m.kind, m.starts_at as "startsAt", m.minutes, m.place, m.repeat, m.status, m.minutes_status as "minutesStatus", o.display_name as organiser, p.attendance, (select count(*)::int from meeting_member x where x.meeting_id = m.id) as people, m.approver_id = $1 and m.minutes_status = 'submitted' as "toApprove"
     from meeting m join membership o on o.id = m.organiser_id left join meeting_member p on p.meeting_id = m.id and p.membership_id = $1 where $1 in (m.organiser_id, coalesce(m.approver_id, '')) or p.membership_id is not null order by m.starts_at desc limit 1000`, [actor.membershipId]));
}
export function readMeeting(db: Database, actor: Actor, meetingId: string) {
  return withTenant(db, actor, async (tx) => {
    const m = await open(tx, actor, meetingId);
    const people = await tx.query<{ id: string; attendance: string; transcriptConsent: boolean }>(`select p.membership_id as id, x.display_name as name, p.attendance, p.transcript_consent as "transcriptConsent" from meeting_member p join membership x on x.id = p.membership_id where p.meeting_id = $1 order by x.display_name`, [m.id]);
    const outcomes = await tx.query(`select o.id, o.kind, o.text, o.record_id as "recordId", o.owner_id as "ownerId", x.display_name as owner, o.status, o.outcome, v.display_name as "verifiedBy", c.ref, c.state from meeting_outcome o left join membership x on x.id = o.owner_id left join membership v on v.id = o.verified_by left join commitment c on o.kind = 'action' and c.record_id = o.record_id where o.meeting_id = $1 order by o.created_at`, [m.id]);
    return { meeting: { ...m, tenant_id: undefined }, people, outcomes, previous: await previous(tx, m), can: { organise: m.organiser_id === actor.membershipId, approve: m.approver_id === actor.membershipId && m.minutes_status === "submitted" } };
  });
}
/** Unfinished work and decisions from earlier meetings in the series, which everyone in the room should review. */
const previous = (tx: Tx, m: Meeting) => tx.query<{ id: string; kind: string; text: string; ref: string | null; recordId: string | null }>(
  `select o.id, o.kind, o.text, c.ref, o.record_id as "recordId", c.state, o.status, x.display_name as owner, r.data->>'dueDate' as due from meeting_outcome o join meeting p on p.id = o.meeting_id left join membership x on x.id = o.owner_id left join commitment c on o.kind = 'action' and c.record_id = o.record_id left join record r on r.collection = 'actions' and r.id = o.record_id
   where p.series_id = $1 and p.starts_at < $2 and ((o.kind = 'action' and coalesce(c.state, 'completed') not in ('completed', 'verified_closed', 'cancelled')) or (o.kind = 'decision' and o.status in ('agreed', 'implemented'))) order by o.created_at limit 100`, [m.series_id, m.starts_at]);

/** Proposed agenda, drawn only from what the organiser may already see. Every line links to its source. */
export function suggestAgenda(db: Database, actor: Actor, meetingId: string) {
  return withTenant(db, actor, async (tx) => {
    const m = await open(tx, actor, meetingId, true), items: Array<{ title: string; link: string; why: string }> = [];
    for (const o of await previous(tx, m)) items.push({ title: `${o.kind === "action" ? "Review" : "Check"}: ${o.ref ? `${o.ref} ` : ""}${o.text}`, link: o.recordId && o.kind === "action" ? `/commitments?id=${encodeURIComponent(o.recordId)}` : "", why: o.kind === "action" ? "Unfinished from an earlier meeting" : "Decision not yet checked" });
    const scope = scopeFor(actor.permissions, "decisions", "read");
    const decisions = await tx.query<{ id: string; title: string; owner_id: string | null; department: string | null }>("select id, data->>'title' as title, owner_id, department from record where collection = 'decisions' and deleted_at is null and coalesce(data->>'status', 'Pending') = 'Pending' order by data->>'deadline' limit 200");
    for (const d of decisions.filter((x) => inScope(actor, scope, x)).slice(0, 10)) items.push({ title: `Decide: ${d.title}`, link: "/action-centre", why: "Waiting for a decision" });
    const kpis = await visibleKpis(tx, actor), now = await measured(tx, kpis);
    for (const k of kpis.filter((x) => now.get(x.id)?.rating === "red").slice(0, 10)) items.push({ title: `Discuss: ${k.name}`, link: `/kpis?id=${k.id}`, why: "Below the agreed limit" });
    const [last] = await tx.query<{ agenda: Meeting["agenda"] }>("select agenda from meeting where series_id = $1 and starts_at < $2 and status = 'held' order by starts_at desc limit 1", [m.series_id, m.starts_at]);
    for (const a of last?.agenda ?? []) if (!items.some((i) => i.title === a.title) && !/^(Review|Check|Decide|Discuss): /.test(a.title)) items.push({ title: a.title, link: a.link, why: "On the last agenda" });
    return { items: items.filter((i) => !m.agenda.some((a) => a.title === i.title)) };
  });
}

export const meetingActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("respond"), id, attendance: z.enum(["accepted", "declined"]) }),
  z.object({ action: z.literal("consent"), id, consent: z.boolean() }),
  z.object({ action: z.literal("attendance"), id, people: z.array(z.object({ id, attendance: z.enum(["present", "apologies", "absent"]) })).max(300) }),
  z.object({ action: z.literal("notes"), id, version: z.number().int(), notes: z.string().max(100_000), agenda: z.array(agendaItem).max(100), transcript: z.string().max(500_000).default("") }),
  z.object({ action: z.literal("assign"), id, text: z.string().trim().min(1, "Say what has to be done.").max(300), ownerId: id, due: z.string().refine(isDay, "Choose a valid date.") }),
  z.object({ action: z.literal("decide"), id, text: z.string().trim().min(1, "Write the decision.").max(1000), ownerId: id.nullable().default(null) }),
  z.object({ action: z.literal("track"), id, outcomeId: id, status: z.enum(["implemented", "verified", "dropped"]), note: z.string().trim().min(3, "Say what happened.").max(2000) }),
  z.object({ action: z.enum(["approve", "cancel"]), id }),
  z.object({ action: z.literal("submit"), id, approverId: id.optional() }),
  z.object({ action: z.literal("return"), id, note: z.string().trim().min(3, "Say what to change.").max(2000) }),
]);
export function actOnMeeting(db: Database, actor: Actor, input: z.infer<typeof meetingActionSchema>) {
  return withTenant(db, actor, async (tx) => {
    const me = actor.membershipId, a = input.action, m = await open(tx, actor, input.id, ["attendance", "notes", "assign", "decide", "submit", "cancel"].includes(a));
    const tell = (to: string, title: string, key: string) => notify(tx, actor.tenantId, { to, kind: "meeting", category: "updates", title, body: m.ref, link: `/meetings?id=${m.id}`, key: `meeting:${m.id}:${key}`, meta: { ref: m.ref } });
    const everyone = async () => (await tx.query<{ id: string }>("select membership_id as id from meeting_member where meeting_id = $1", [m.id])).map((p) => p.id);
    if (["attendance", "notes", "assign", "decide", "submit"].includes(a)) {
      if (m.status === "cancelled") throw new AppError(409, "This meeting was cancelled.", "wrong_state");
      if (m.minutes_status === "approved" || (m.minutes_status === "submitted" && a !== "submit")) throw new AppError(409, "The minutes are already with the approver, so they cannot change.", "locked");
    }
    switch (input.action) {
      case "respond": await tx.query("update meeting_member set attendance = $3 where meeting_id = $1 and membership_id = $2 and attendance in ('invited', 'accepted', 'declined')", [m.id, me, input.attendance]); break;
      case "consent":
        await tx.query("update meeting_member set transcript_consent = $3 where meeting_id = $1 and membership_id = $2", [m.id, me, input.consent]);
        // Withdrawing consent removes what was recorded under it.
        if (!input.consent && m.transcript) { await tx.query("update meeting set transcript = '', version = version + 1 where id = $1", [m.id]); await logEvent(tx, actor.tenantId, me, "meeting", m.id, "transcript_removed"); }
        break;
      case "attendance": for (const p of input.people) await tx.query("update meeting_member set attendance = $3 where meeting_id = $1 and membership_id = $2", [m.id, p.id, p.attendance]); break;
      case "notes": {
        if (m.version !== input.version) throw new AppError(409, "These notes were changed somewhere else. Reload to see the latest version.", "conflict");
        if (input.transcript && (await tx.query("select 1 from meeting_member where meeting_id = $1 and not transcript_consent and attendance not in ('declined', 'apologies', 'absent')", [m.id])).length) throw new AppError(409, "Everyone taking part has to agree before a transcript is kept.", "no_consent");
        await tx.query("update meeting set notes = $2, agenda = $3::jsonb, transcript = $4, status = 'held', version = version + 1 where id = $1", [m.id, input.notes, JSON.stringify(input.agenda), input.transcript]);
        break;
      }
      case "assign": {
        const { created } = await createIn(tx, actor, { title: input.text, owners: [input.ownerId], dueDate: input.due, department: "" }, { source: `Meeting ${m.ref}` });
        await tx.query("insert into meeting_outcome(tenant_id, meeting_id, kind, text, record_id, owner_id) values ($1, $2, 'action', $3, $4, $5)", [actor.tenantId, m.id, input.text, created[0].id, input.ownerId]);
        return created[0];
      }
      case "decide": {
        const [owner] = input.ownerId ? await tx.query<{ name: string }>("select display_name as name from membership where id = $1 and status = 'active'", [input.ownerId]) : [];
        if (input.ownerId && !owner) throw new AppError(400, "Choose active members only.");
        await tx.query("insert into meeting_outcome(tenant_id, meeting_id, kind, text, owner_id) values ($1, $2, 'decision', $3, $4)", [actor.tenantId, m.id, input.text, input.ownerId]);
        if (input.ownerId && input.ownerId !== me) await notify(tx, actor.tenantId, { to: input.ownerId, kind: "meeting", category: "decisions", title: `You are carrying out a decision: ${input.text}`, body: m.ref, link: `/meetings?id=${m.id}`, key: `meeting:${m.id}:decision:${input.text.slice(0, 80)}`, meta: { ref: m.ref } });
        break;
      }
      case "track": {
        const [o] = await tx.query<{ owner_id: string | null; kind: string; status: string }>("select owner_id, kind, status from meeting_outcome where id = $1 and meeting_id = $2 for update", [input.outcomeId, m.id]);
        if (!o || o.kind !== "decision") throw new AppError(404, "Decision not found.", "not_found");
        if (input.status === "implemented" ? ![o.owner_id, m.organiser_id].includes(me) : m.organiser_id !== me && m.approver_id !== me) throw new AppError(403, "Someone else has to do this.", "forbidden");
        if (input.status === "verified" && (o.status !== "implemented" || o.owner_id === me)) throw new AppError(409, "A different person has to check it, after it has been carried out.", "wrong_state");
        await tx.query("update meeting_outcome set status = $2, outcome = $3, verified_by = $4 where id = $1", [input.outcomeId, input.status, input.note, input.status === "verified" ? me : null]);
        break;
      }
      case "submit": case "approve": case "cancel": {
        if (input.action === "cancel") {
          if (m.status !== "scheduled") throw new AppError(409, "Only a meeting that has not been held can be cancelled.", "wrong_state");
          await tx.query("update meeting set status = 'cancelled', version = version + 1 where id = $1", [m.id]);
          for (const p of await everyone()) if (p !== me) await tell(p, `Cancelled: ${m.title}`, "cancelled");
        } else if (input.action === "submit") {
          if (m.status !== "held") throw new AppError(409, "Write the notes first.", "wrong_state");
          // An approver can still be chosen here, because the meeting's details are fixed once it has been held.
          const approver = m.approver_id ?? input.approverId;
          if (!approver) throw new AppError(400, "Choose who approves the minutes first.");
          if (approver === m.organiser_id) throw new AppError(400, "Someone else has to approve the minutes.");
          if (!m.approver_id) {
            if (!(await tx.query("select 1 from membership where id = $1 and status = 'active'", [approver])).length) throw new AppError(400, "Choose active members only.");
            await tx.query("update meeting set approver_id = $2 where id = $1", [m.id, approver]);
          }
          await tx.query("update meeting set minutes_status = 'submitted', version = version + 1 where id = $1", [m.id]);
          await tell(approver, `Approve the minutes: ${m.title}`, `minutes:${m.version}`);
        } else {
          if (m.approver_id !== me) throw new AppError(403, "Only the approver can do this.", "forbidden");
          if (m.minutes_status !== "submitted") throw new AppError(409, "The minutes are not waiting for approval.", "wrong_state");
          await tx.query("update meeting set minutes_status = 'approved', minutes_approved_by = $2, minutes_approved_at = now(), version = version + 1 where id = $1", [m.id, me]);
          for (const p of await everyone()) if (p !== me) await tell(p, `Minutes approved: ${m.title}`, "approved");
        }
        break;
      }
      case "return":
        if (m.approver_id !== me || m.minutes_status !== "submitted") throw new AppError(403, "Only the approver can do this.", "forbidden");
        await tx.query("update meeting set minutes_status = 'draft', version = version + 1 where id = $1", [m.id]);
        await tell(m.organiser_id, `Minutes need changes: ${input.note}`, `returned:${m.version}`);
    }
    await logEvent(tx, actor.tenantId, me, "meeting", m.id, input.action, "note" in input ? { note: input.note } : {});
    return {};
  });
}

/** Creates the next meeting in each series, reminds people the day before, and asks for missing minutes. */
export async function runMeetings(tx: Tx, tenantId: string, timezone: string, now: Date): Promise<number> {
  let sent = 0;
  const day = await today(tx).then(() => dateIn(timezone, now));
  for (const m of await tx.query<Meeting & { last: boolean }>("select m.* from meeting m where m.repeat is not null and m.status <> 'cancelled' and m.starts_at < $1 and not exists (select 1 from meeting n where n.series_id = m.series_id and n.starts_at > m.starts_at)", [now])) {
    const at = new Date(m.starts_at), clock = timeIn(timezone, at), first = dateIn(timezone, at);
    let next = first, n = 0;
    // Counting from the first date keeps month ends right, and skips dates already past.
    while (next <= day) { n++; const [y, mo, d] = first.split("-").map(Number), months = m.repeat === "monthly" ? n : m.repeat === "quarterly" ? n * 3 : 0;
      next = months ? new Date(Date.UTC(y, mo - 1 + months, Math.min(d, new Date(Date.UTC(y, mo + months, 0)).getUTCDate()))).toISOString().slice(0, 10) : addDays(first, m.repeat === "daily" ? n : n * 7); }
    const ref = await nextRef(tx, tenantId, "MTG");
    const [made] = await tx.query<{ id: string }>("insert into meeting(tenant_id, ref, title, kind, starts_at, minutes, place, series_id, repeat, organiser_id, approver_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (tenant_id, series_id, starts_at) do nothing returning id", [tenantId, ref, m.title, m.kind, instant(next, clock, timezone), m.minutes, m.place, m.series_id, m.repeat, m.organiser_id, m.approver_id]);
    if (made) await tx.query("insert into meeting_member(tenant_id, meeting_id, membership_id) select $1, $2, p.membership_id from meeting_member p join membership x on x.id = p.membership_id and x.status = 'active' where p.meeting_id = $3", [tenantId, made.id, m.id]);
  }
  const soon = await tx.query<Meeting & { member: string }>("select m.*, p.membership_id as member from meeting m join meeting_member p on p.meeting_id = m.id where m.status = 'scheduled' and p.attendance <> 'declined' and m.starts_at > $1 and m.starts_at <= $2", [now, new Date(now.getTime() + 864e5)]);
  for (const m of soon) if (await notify(tx, tenantId, { to: m.member, kind: "meeting_soon", category: "updates", title: `Tomorrow or sooner: ${m.title}`, body: `${dateIn(timezone, new Date(m.starts_at))} ${timeIn(timezone, new Date(m.starts_at))}${m.place && `, ${m.place}`}`, link: `/meetings?id=${m.id}`, key: `meeting:${m.id}:soon:${new Date(m.starts_at).toISOString()}`, meta: { ref: m.ref, action: "Read the agenda." } })) sent++;
  const late = await tx.query<Meeting>("select * from meeting where status <> 'cancelled' and minutes_status = 'draft' and approver_id is not null and starts_at < $1 and starts_at > $2", [new Date(now.getTime() - 864e5), new Date(now.getTime() - 30 * 864e5)]);
  for (const m of late) if (await notify(tx, tenantId, { to: m.organiser_id, kind: "minutes_due", category: "tasks", title: `Minutes needed: ${m.title}`, body: m.ref, link: `/meetings?id=${m.id}`, key: `meeting:${m.id}:minutes_due`, meta: { ref: m.ref, action: "Write the minutes and send them for approval." } })) sent++;
  return sent;
}
