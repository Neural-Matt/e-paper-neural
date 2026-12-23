import { createHash } from "node:crypto";
import { z } from "zod";
import type { CollectionKey } from "@/data/types";
import type { Database, Tx } from "./db";
import { canSeeFlag } from "./flags";
import { logEvent, notify } from "./notify";
import { collections, scopeFor } from "./permissions";
import { addDays, isDay } from "./policy";
import { inScope } from "./records";
import { Actor, AppError, withTenant } from "./tenancy";
import { openTracker, today } from "./trackers";

const id = z.string().min(1).max(100), day = z.string().refine(isDay, "Choose a valid date.").nullable().default(null);
export const documentKinds = ["Policy", "SOP", "Contract", "Training", "Meeting minutes", "Report", "Strategic plan", "Template", "Process", "FAQ", "Announcement", "Decision", "Lessons learned"] as const;
export const documentSchema = z.object({
  id: id.optional(), title: z.string().trim().min(1, "Give the document a title.").max(200), kind: z.enum(documentKinds), classification: z.enum(["internal", "restricted", "confidential"]).default("internal"), audience: z.enum(["everyone", "unit", "people"]).default("everyone"), unitId: id.nullable().default(null), people: z.array(id).max(500).default([]),
  approverId: id, mustAcknowledge: z.boolean().default(false), reviewOn: day, expiresOn: day, retainUntil: day, related: z.array(z.object({ label: z.string().trim().min(1).max(200), link: z.string().max(300).regex(/^\/(?![/\\])/, "Link to something inside Titan.") })).max(50).default([]),
}).refine((d) => d.audience !== "unit" || d.unitId, "Choose which department can read it.").refine((d) => d.classification !== "confidential" || d.audience !== "everyone", "A confidential document cannot be open to everyone.");
interface Doc { id: string; title: string; kind: string; classification: string; audience: string; unit_id: string | null; people: string[]; owner_id: string; approver_id: string | null; must_acknowledge: boolean; review_on: string | null; expires_on: string | null; retain_until: string | null; live_version: number | null; archived_at: string | null }

/** Readers see approved documents in their audience. Drafts are for the owner and approver only. */
const readerSql = `(d.live_version is not null and d.archived_at is null and ((d.audience = 'everyone' and $2) or $1 = any(d.people) or (d.audience = 'unit' and exists (select 1 from org_unit o where o.id = d.unit_id and o.name = any($3::text[])))
  or (d.audience = 'unit' and exists (with recursive up as (select u.id, u.parent_id from org_unit u join membership m on m.org_unit_id = u.id where m.id = $1 union select u.id, u.parent_id from org_unit u join up on u.id = up.parent_id) select 1 from up where up.id = d.unit_id))))`;
const readerArgs = (actor: Actor) => [actor.membershipId, scopeFor(actor.permissions, "users", "read") === "all", actor.departments];
/** People expected to read a document. */
const readers = (tx: Tx, d: Doc) => tx.query<{ id: string; name: string }>(
  `with recursive below as (select id from org_unit where id = $2 union select o.id from org_unit o join below on o.parent_id = below.id)
   select m.id, m.display_name as name from membership m join role r on r.key = m.role_key where m.status = 'active' and (($1 = 'everyone' and r.permissions->'resources'->'people'->>'read' = 'all') or ($1 = 'unit' and m.org_unit_id in (select id from below)) or m.id = any($3::text[])) order by m.display_name`, [d.audience, d.unit_id, d.people]);

async function openDoc(tx: Tx, actor: Actor, documentId: string, manage = false) {
  const [d] = await tx.query<Doc & { reads: boolean }>(`select d.*, ${readerSql} as reads from document d where d.id = $4`, [...readerArgs(actor), documentId]);
  const inside = d && [d.owner_id, d.approver_id].includes(actor.membershipId);
  if (!d || (!d.reads && !inside)) throw new AppError(404, "Document not found.", "not_found");
  if (manage && d.owner_id !== actor.membershipId) throw new AppError(403, "Only the document's owner can change it.", "forbidden");
  return { ...d, inside };
}
export function saveDocument(db: Database, actor: Actor, input: z.infer<typeof documentSchema>, body?: string, note = "") {
  return withTenant(db, actor, async (tx) => {
    if (scopeFor(actor.permissions, "users", "read") !== "all") throw new AppError(403, "You do not have permission to write documents.", "forbidden");
    if (input.approverId === actor.membershipId) throw new AppError(400, "Someone else has to approve it.");
    const people = [...new Set([input.approverId, ...input.people])];
    if ((await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [people])).length !== people.length) throw new AppError(400, "Choose active members only.");
    if (input.unitId && !(await tx.query("select 1 from org_unit where id = $1", [input.unitId])).length) throw new AppError(400, "Unknown department.");
    const values = [input.title, input.kind, input.classification, input.audience, input.audience === "unit" ? input.unitId : null, input.people, input.approverId, input.mustAcknowledge, input.reviewOn, input.expiresOn, input.retainUntil, JSON.stringify(input.related)];
    let documentId = input.id;
    if (documentId) {
      const d = await openDoc(tx, actor, documentId, true);
      await tx.query("update document set title = $2, kind = $3, classification = $4, audience = $5, unit_id = $6, people = $7::text[], approver_id = $8, must_acknowledge = $9, review_on = $10, expires_on = $11, retain_until = $12, related = $13::jsonb where id = $1", [documentId, ...values]);
      // Opening a document to more people is worth a line in its history.
      if (d.audience !== input.audience || d.classification !== input.classification) await logEvent(tx, actor.tenantId, actor.membershipId, "document", documentId, "access", { from: `${d.audience}, ${d.classification}`, to: `${input.audience}, ${input.classification}` });
    } else [{ id: documentId }] = await tx.query<{ id: string }>("insert into document(tenant_id, title, kind, classification, audience, unit_id, people, approver_id, must_acknowledge, review_on, expires_on, retain_until, related, owner_id) values ($1, $2, $3, $4, $5, $6, $7::text[], $8, $9, $10, $11, $12, $13::jsonb, $14) returning id", [actor.tenantId, ...values, actor.membershipId]);
    if (body !== undefined) {
      const [last] = await tx.query<{ version: number; status: string }>("select version, status from document_version where document_id = $1 order by version desc limit 1", [documentId]);
      if (last?.status === "submitted") throw new AppError(409, "This version is with the approver. Wait for the decision first.", "locked");
      if (last && last.status !== "approved") await tx.query("update document_version set body = $3, note = $4, status = 'draft' where document_id = $1 and version = $2", [documentId, last.version, body, note]);
      else await tx.query("insert into document_version(tenant_id, document_id, version, body, note, created_by) values ($1, $2, $3, $4, $5, $6)", [actor.tenantId, documentId, (last?.version ?? 0) + 1, body, note, actor.membershipId]);
    }
    return { id: documentId };
  });
}

/** Splits at Markdown headings, or short numbered headings such as "3.2 Leave". */
export function sections(body: string, title: string) {
  const out: Array<{ heading: string; body: string }> = [{ heading: title, body: "" }];
  for (const line of body.split(/\r?\n/)) {
    const h = /^#{1,6}\s+(.+)$/.exec(line)?.[1] ?? /^(\d+(?:\.\d+)*\.?\s+[A-Z][^.!?]{2,80})$/.exec(line.trim())?.[1];
    if (h) out.push({ heading: h.trim().slice(0, 200), body: "" }); else out.at(-1)!.body += `${line}\n`;
  }
  return out.map((s) => ({ ...s, body: s.body.trim() })).filter((s, i) => s.body || i);
}
export const documentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit"), id }), z.object({ action: z.literal("approve"), id }), z.object({ action: z.literal("acknowledge"), id }), z.object({ action: z.literal("archive"), id }),
  z.object({ action: z.literal("return"), id, note: z.string().trim().min(3, "Say what to change.").max(2000) }),
]);
export function actOnDocument(db: Database, actor: Actor, input: z.infer<typeof documentActionSchema>) {
  return withTenant(db, actor, async (tx) => {
    const me = actor.membershipId, d = await openDoc(tx, actor, input.id, input.action === "submit" || input.action === "archive");
    const [v] = await tx.query<{ version: number; body: string; status: string; created_by: string }>("select * from document_version where document_id = $1 order by version desc limit 1 for update", [d.id]);
    const tell = (to: string, title: string, key: string) => notify(tx, actor.tenantId, { to, kind: "document", category: "updates", title, link: `/knowledge?id=${d.id}`, key: `document:${d.id}:${key}` });
    if (input.action === "acknowledge") {
      if (!d.reads || !d.live_version) throw new AppError(409, "There is nothing to confirm.", "wrong_state");
      await tx.query("insert into document_receipt(tenant_id, document_id, version, membership_id) values ($1, $2, $3, $4) on conflict do nothing", [actor.tenantId, d.id, d.live_version, me]);
      return {};
    }
    if (input.action === "archive") {
      if (d.retain_until && d.retain_until > (await today(tx))) throw new AppError(409, `This has to be kept until ${d.retain_until}.`, "retained");
      await tx.query("update document set archived_at = now() where id = $1", [d.id]);
    } else if (input.action === "submit") {
      if (!v?.body.trim() || !["draft", "returned"].includes(v.status)) throw new AppError(409, "There is no draft to send.", "wrong_state");
      await tx.query("update document_version set status = 'submitted' where document_id = $1 and version = $2", [d.id, v.version]);
      await tell(d.approver_id!, `Approve a document: ${d.title}`, `submit:${v.version}:${Date.now()}`);
    } else {
      if (d.approver_id !== me || v.created_by === me) throw new AppError(403, "Only the approver can do this.", "forbidden");
      if (v.status !== "submitted") throw new AppError(409, "This is not waiting for approval.", "wrong_state");
      await tx.query("update document_version set status = $3, decided_by = $4, decided_at = now(), decision_note = $5 where document_id = $1 and version = $2", [d.id, v.version, input.action === "approve" ? "approved" : "returned", me, input.action === "return" ? input.note : ""]);
      if (input.action === "return") await tell(d.owner_id, `Changes needed: ${d.title}`, `return:${v.version}:${Date.now()}`);
      else {
        await tx.query("update document set live_version = $2 where id = $1", [d.id, v.version]);
        await tx.query("delete from document_section where document_id = $1", [d.id]);
        for (const [i, s] of sections(v.body, d.title).entries()) await tx.query("insert into document_section(tenant_id, document_id, version, position, heading, body) values ($1, $2, $3, $4, $5, $6)", [actor.tenantId, d.id, v.version, i, s.heading, s.body]);
        if (d.must_acknowledge) for (const p of await readers(tx, d)) if (p.id !== d.owner_id) await tell(p.id, `Please read and confirm: ${d.title}`, `read:${v.version}`);
        await tell(d.owner_id, `Approved: ${d.title}`, `approved:${v.version}`);
      }
    }
    await logEvent(tx, actor.tenantId, me, "document", d.id, input.action, { version: v?.version, ...("note" in input && { note: input.note }) });
    return {};
  });
}
export function listDocuments(db: Database, actor: Actor) {
  return withTenant(db, actor, (tx) => tx.query(
    `select d.id, d.title, d.kind, d.classification, d.audience, u.name as unit, o.display_name as owner, d.live_version as "liveVersion", d.review_on as "reviewOn", d.expires_on as "expiresOn", d.archived_at as "archivedAt", d.must_acknowledge as "mustAcknowledge", $1 = d.owner_id as mine,
       (select v.status from document_version v where v.document_id = d.id and $1 in (d.owner_id, d.approver_id) order by v.version desc limit 1) as "draftStatus", d.approver_id = $1 and exists (select 1 from document_version v where v.document_id = d.id and v.status = 'submitted') as "toApprove",
       d.must_acknowledge and ${readerSql} and $1 <> d.owner_id and not exists (select 1 from document_receipt r where r.document_id = d.id and r.version = d.live_version and r.membership_id = $1) as "toConfirm"
     from document d join membership o on o.id = d.owner_id left join org_unit u on u.id = d.unit_id where ${readerSql} or $1 in (d.owner_id, d.approver_id) order by d.title limit 5000`, readerArgs(actor)));
}
export function readDocument(db: Database, actor: Actor, documentId: string, version?: number) {
  return withTenant(db, actor, async (tx) => {
    const d = await openDoc(tx, actor, documentId);
    const versions = await tx.query<{ version: number; body: string; status: string }>(`select v.version, v.body, v.note, v.status, v.created_at as "createdAt", c.display_name as author, x.display_name as "decidedBy", v.decided_at as "decidedAt", v.decision_note as "decisionNote" from document_version v join membership c on c.id = v.created_by left join membership x on x.id = v.decided_by where v.document_id = $1 and ($2 or v.status = 'approved') order by v.version desc`, [d.id, d.inside]);
    const shown = versions.find((v) => v.version === (version ?? (d.inside ? versions[0]?.version : d.live_version))) ?? versions.find((v) => v.version === d.live_version);
    const receipts = await tx.query<{ id: string; at: string }>("select membership_id as id, acknowledged_at as at from document_receipt where document_id = $1 and version = $2", [d.id, d.live_version ?? 0]), done = new Set(receipts.map((r) => r.id));
    return { document: { ...d, tenant_id: undefined }, body: shown?.body ?? "", version: shown?.version ?? null, versions: versions.map((v) => ({ ...v, body: undefined })), confirmed: receipts.find((r) => r.id === actor.membershipId)?.at ?? null,
      readers: d.inside && d.must_acknowledge ? (await readers(tx, d)).map((p) => ({ name: p.name, confirmed: done.has(p.id) })) : null, can: { edit: d.owner_id === actor.membershipId, approve: d.approver_id === actor.membershipId && versions[0]?.status === "submitted" } };
  });
}
/** Approved, current sections this person may read, best match first. Used by search and by Ask Titan for citations. */
export async function searchSections(tx: Tx, actor: Actor, query: string, max = 10) {
  return tx.query<{ documentId: string; title: string; kind: string; version: number; heading: string; body: string; classification: string }>(
    `select d.id as "documentId", d.title, d.kind, s.version, s.heading, s.body, d.classification from document_section s join document d on d.id = s.document_id, websearch_to_tsquery('english', $4) q
     where ${readerSql} and (d.expires_on is null or d.expires_on >= $6) and (s.words @@ q or to_tsvector('english', d.title) @@ q) order by ts_rank(s.words, q) desc, d.title, s.position limit $5`, [...readerArgs(actor), query, max, await today(tx)]);
}
export async function runDocuments(tx: Tx, tenantId: string, now: string): Promise<number> {
  let sent = 0;
  for (const d of await tx.query<Doc>("select * from document where archived_at is null and live_version is not null")) {
    const tell = async (to: string, title: string, key: string, due?: string) => { if (await notify(tx, tenantId, { to, kind: "document_due", category: "tasks", title, link: `/knowledge?id=${d.id}`, key: `document:${d.id}:${key}`, meta: { due } })) sent++; };
    if (d.review_on && now >= addDays(d.review_on, -14)) await tell(d.owner_id, `Review due: ${d.title}`, `review:${d.review_on}`, d.review_on);
    if (d.expires_on && now >= addDays(d.expires_on, -30)) await tell(d.owner_id, `${now > d.expires_on ? "Expired" : "Expires soon"}: ${d.title}`, `expiry:${d.expires_on}:${now > d.expires_on}`, d.expires_on);
    if (d.must_acknowledge) { const [v] = await tx.query<{ at: Date }>("select decided_at as at from document_version where document_id = $1 and version = $2", [d.id, d.live_version]);
      if (v?.at && now >= addDays(new Date(v.at).toISOString().slice(0, 10), 3)) { const done = new Set((await tx.query<{ id: string }>("select membership_id as id from document_receipt where document_id = $1 and version = $2", [d.id, d.live_version])).map((r) => r.id)); for (const p of await readers(tx, d)) if (!done.has(p.id) && p.id !== d.owner_id) await tell(p.id, `Still to confirm: ${d.title}`, `remind:${d.live_version}`); } }
  }
  return sent;
}

/** Files are opened only by people who can open the item they belong to. */
async function fileAccess(tx: Tx, actor: Actor, collection: string, recordId: string, write: boolean) {
  const missing = () => new AppError(404, "Not found.", "not_found");
  if (collection === "flag") { if (!(await canSeeFlag(tx, actor, recordId))) throw missing(); return; }
  if (collection === "document") { const d = await openDoc(tx, actor, recordId); if (write && d.owner_id !== actor.membershipId) throw new AppError(403, "Only the owner can add files.", "forbidden"); return; }
  if (collection === "tracker_row") {
    const [r] = await tx.query<{ tracker_id: string }>("select tracker_id from tracker_row where id = $1 and deleted_at is null", [recordId]);
    if (!r) throw missing(); await openTracker(tx, actor, r.tracker_id, write ? "edit" : "view"); return;
  }
  if (collection === "meeting") { if (!(await tx.query("select 1 from meeting m where m.id = $1 and ($2 in (m.organiser_id, coalesce(m.approver_id, '')) or exists (select 1 from meeting_member p where p.meeting_id = m.id and p.membership_id = $2))", [recordId, actor.membershipId])).length) throw missing(); return; }
  if (collection === "contract") {
    const [c] = await tx.query<{ owner_id: string | null; department: string | null }>("select owner_id, department from contract where id = $1", [recordId]);
    if (!c || !inScope(actor, scopeFor(actor.permissions, "opportunities", "read"), c)) throw missing();
    if (write && !inScope(actor, scopeFor(actor.permissions, "opportunities", "write"), c)) throw new AppError(403, "You cannot add files here.", "forbidden"); return;
  }
  if (!collections.includes(collection as CollectionKey)) throw missing();
  const [r] = await tx.query<{ owner_id: string | null; department: string | null; participants: string[] }>("select owner_id, department, participants from record where collection = $1 and id = $2 and deleted_at is null", [collection, recordId]);
  if (!r || !inScope(actor, scopeFor(actor.permissions, collection as CollectionKey, "read"), r, true)) throw missing();
  // Contributors and reviewers can add evidence too. Everyone else who can only read, such as an auditor, cannot.
  if (write && !r.participants?.includes(actor.membershipId) && !inScope(actor, scopeFor(actor.permissions, collection as CollectionKey, "write"), r)) throw new AppError(403, "You cannot add files here.", "forbidden");
}
export const MAX_FILE = 10 * 1024 * 1024;
const allowed = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|png|jpe?g|webp|gif|zip|eml|msg)$/i;
export function addFile(db: Database, actor: Actor, target: { collection: string; id: string }, file: { name: string; content: Buffer }) {
  if (!allowed.test(file.name)) throw new AppError(400, "That kind of file is not accepted.");
  if (!file.content.length || file.content.length > MAX_FILE) throw new AppError(400, "Files can be up to 10 MB.");
  return withTenant(db, actor, async (tx) => {
    await fileAccess(tx, actor, target.collection, target.id, true);
    const [{ used }] = await tx.query<{ used: number }>("select coalesce(sum(size), 0)::float8 as used from file where deleted_at is null");
    if (used + file.content.length > Number(process.env.TITAN_STORAGE_MB ?? 2048) * 1024 * 1024) throw new AppError(409, "Your organisation's file storage is full.", "full");
    const [row] = await tx.query<{ id: string }>("insert into file(tenant_id, name, type, size, sha256, content, collection, record_id, uploaded_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id", [actor.tenantId, file.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(-200), file.name.split(".").pop()!.toLowerCase(), file.content.length, createHash("sha256").update(file.content).digest("hex"), file.content, target.collection, target.id, actor.membershipId]);
    await logEvent(tx, actor.tenantId, actor.membershipId, target.collection, target.id, "file_added", { name: file.name });
    return { id: row.id };
  });
}
export function listFiles(db: Database, actor: Actor, collection: string, recordId: string) {
  return withTenant(db, actor, async (tx) => { await fileAccess(tx, actor, collection, recordId, false); return tx.query(`select f.id, f.name, f.size, f.created_at as at, m.display_name as by, f.uploaded_by = $3 as mine from file f join membership m on m.id = f.uploaded_by where f.collection = $1 and f.record_id = $2 and f.deleted_at is null order by f.created_at`, [collection, recordId, actor.membershipId]); });
}
export function readFileFor(db: Database, actor: Actor, fileId: string) {
  return withTenant(db, actor, async (tx) => {
    const [f] = await tx.query<{ name: string; content: Uint8Array; collection: string; record_id: string }>("select name, content, collection, record_id from file where id = $1 and deleted_at is null", [fileId]);
    if (!f) throw new AppError(404, "Not found.", "not_found");
    await fileAccess(tx, actor, f.collection, f.record_id, false);
    return { name: f.name, content: f.content };
  });
}
export function removeFile(db: Database, actor: Actor, fileId: string) {
  return withTenant(db, actor, async (tx) => {
    const [f] = await tx.query<{ name: string; collection: string; record_id: string }>("select name, collection, record_id from file where id = $1 and uploaded_by = $2 and deleted_at is null", [fileId, actor.membershipId]);
    if (!f) throw new AppError(404, "Only the person who added a file can remove it.", "not_found");
    await fileAccess(tx, actor, f.collection, f.record_id, false);
    await tx.query("update file set deleted_at = now() where id = $1", [fileId]);
    await logEvent(tx, actor.tenantId, actor.membershipId, f.collection, f.record_id, "file_removed", { name: f.name });
    return {};
  });
}

export interface Hit { type: string; title: string; detail: string; link: string }
/** Searches everything the person may open, using each area's own access rule. */
export function searchEverything(db: Database, actor: Actor, query: string): Promise<Hit[]> {
  const q = query.trim();
  if (q.length < 2) return Promise.resolve([]);
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`, me = actor.membershipId;
  return withTenant(db, actor, async (tx) => {
    const hits: Hit[] = [], add = (type: string, title: string, detail: string, link: string) => hits.push({ type, title, detail: detail.replace(/\s+/g, " ").slice(0, 200), link });
    const pages: Partial<Record<CollectionKey, [string, string]>> = { actions: ["Commitment", "/commitments?id="], decisions: ["Decision", "/action-centre"], projects: ["Project", "/projects"], opportunities: ["Opportunity", "/commercial"], receivables: ["Receivable", "/finance"], tasks: ["Task", "/action-centre"] };
    const rows = await tx.query<{ collection: CollectionKey; id: string; title: string; detail: string; owner_id: string | null; department: string | null; participants: string[] }>(
      `select r.collection, r.id, coalesce(r.data->>'title', r.data->>'name', r.data->>'account', '') as title, concat_ws(' · ', c.ref, r.data->>'owner', r.data->>'status') as detail, r.owner_id, r.department, r.participants from record r left join commitment c on r.collection = 'actions' and c.record_id = r.id
       where r.deleted_at is null and r.collection = any($2::text[]) and (concat_ws(' ', c.ref, r.data->>'title', r.data->>'name', r.data->>'account', r.data->>'description', r.data->>'comment') ilike $1) order by r.updated_at desc limit 500`, [like, Object.keys(pages)]);
    for (const r of rows.filter((x) => inScope(actor, scopeFor(actor.permissions, x.collection, "read"), x, true)).slice(0, 20)) { const [type, link] = pages[r.collection]!; add(type, r.title, r.detail, link.endsWith("=") ? link + encodeURIComponent(r.id) : link); }
    for (const f of await tx.query<{ id: string; ref: string; title: string }>("select id, ref, title from flag where concat_ws(' ', ref, title, description) ilike $1 order by created_at desc limit 100", [like])) if (hits.length < 80 && (await canSeeFlag(tx, actor, f.id))) add("Issue", f.title, f.ref, `/issues?id=${f.id}`);
    for (const s of await searchSections(tx, actor, q)) add(s.kind, s.title, `${s.heading}: ${s.body}`, `/knowledge?id=${s.documentId}`);
    for (const m of await tx.query<{ id: string; body: string; author: string }>("select x.conversation_id as id, x.body, p.display_name as author from message x join conversation_member m on m.conversation_id = x.conversation_id and m.membership_id = $2 join membership p on p.id = x.author_id where x.deleted_at is null and x.body ilike $1 order by x.id desc limit 10", [like, me])) add("Message", m.author, m.body, `/messages?id=${m.id}`);
    for (const m of await tx.query<{ id: string; ref: string; title: string }>("select m.id, m.ref, m.title from meeting m where concat_ws(' ', m.ref, m.title, m.notes) ilike $1 and ($2 in (m.organiser_id, coalesce(m.approver_id, '')) or exists (select 1 from meeting_member p where p.meeting_id = m.id and p.membership_id = $2)) order by m.starts_at desc limit 10", [like, me])) add("Meeting", m.title, m.ref, `/meetings?id=${m.id}`);
    for (const k of (await tx.query<{ id: string; name: string; definition: string; owner_id: string | null; department: string | null }>("select id, name, definition, owner_id, department from kpi where active and concat_ws(' ', name, definition) ilike $1 limit 100", [like])).filter((x) => inScope(actor, scopeFor(actor.permissions, "kpis", "read"), x)).slice(0, 10)) add("KPI", k.name, k.definition, `/kpis?id=${k.id}`);
    for (const c of (await tx.query<{ id: string; title: string; client: string; ref: string; owner_id: string | null; department: string | null }>("select id, title, client, ref, owner_id, department from contract where concat_ws(' ', ref, client, title) ilike $1 limit 100", [like])).filter((x) => inScope(actor, scopeFor(actor.permissions, "opportunities", "read"), x)).slice(0, 10)) add("Contract", c.title, `${c.client} · ${c.ref}`, `/contracts?id=${c.id}`);
    for (const t of await tx.query<{ id: string; name: string }>("select id, name from tracker where archived_at is null order by name")) {
      const found = await openTracker(tx, actor, t.id, "view").catch((e) => { if (e instanceof AppError) return null; throw e; });
      if (!found) continue;
      if (t.name.toLowerCase().includes(q.toLowerCase())) add("Tracker", t.name, "", `/trackers?id=${t.id}`);
      for (const r of await tx.query<{ data: Record<string, unknown> }>("select data from tracker_row r where tracker_id = $2 and deleted_at is null and exists (select 1 from jsonb_each_text(r.data) v where v.value ilike $1) limit 5", [like, t.id])) add("Tracker row", Object.values(r.data).filter(Boolean).slice(0, 3).join(" · "), t.name, `/trackers?id=${t.id}`);
    }
    return hits.slice(0, 120);
  });
}
