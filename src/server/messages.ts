import { z } from "zod";
import type { CollectionKey } from "@/data/types";
import { createIn, createSchema } from "./commitments";
import type { Database, Tx } from "./db";
import { canSeeFlag, raiseIn, raiseSchema } from "./flags";
import { logEvent, notify } from "./notify";
import { collections, scopeFor } from "./permissions";
import { isDay } from "./policy";
import { inScope, writeRecord } from "./records";
import { Actor, AppError, withTenant } from "./tenancy";

const id = z.string().min(1).max(200);
const text = z.string().trim().min(1, "Write a message first.").max(10_000);
interface Conversation { id: string; kind: "direct" | "group" | "channel" | "record"; name: string; topic: string; open: boolean; collection: string | null; record_id: string | null; created_by: string; archived_at: string | null; member: boolean; is_owner: boolean }

/** Consultants and partners see only conversations they were added to, never the directory or open channels. */
const insider = (actor: Actor) => scopeFor(actor.permissions, "users", "read") === "all";

async function canSeeRecord(tx: Tx, actor: Actor, collection: string, recordId: string) {
  if (collection === "flag") return canSeeFlag(tx, actor, recordId);
  if (!collections.includes(collection as CollectionKey)) return false;
  const [r] = await tx.query<{ owner_id: string | null; department: string | null; participants: string[] }>("select owner_id, department, participants from record where collection = $1 and id = $2 and deleted_at is null", [collection, recordId]);
  return Boolean(r) && inScope(actor, scopeFor(actor.permissions, collection as CollectionKey, "read"), r, true);
}

/** The one rule for opening a conversation. Discussions about a record follow that record's own access. */
async function openConversation(tx: Tx, actor: Actor, conversationId: string): Promise<Conversation> {
  const [c] = await tx.query<Conversation>(
    `select c.*, m.membership_id is not null as member, coalesce(m.is_owner, false) as is_owner from conversation c
     left join conversation_member m on m.conversation_id = c.id and m.membership_id = $2 where c.id = $1`, [conversationId, actor.membershipId]);
  const allowed = c && (c.kind === "record" ? await canSeeRecord(tx, actor, c.collection!, c.record_id!) : c.member || (c.kind === "channel" && c.open && insider(actor)));
  if (!allowed) throw new AppError(404, "Conversation not found.", "not_found");
  return c;
}

async function activeMembers(tx: Tx, ids: string[]) {
  const unique = [...new Set(ids)];
  if ((await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [unique])).length !== unique.length) throw new AppError(400, "Choose active members only.");
  return unique;
}
const join = (tx: Tx, tenantId: string, conversationId: string, members: string[], owner?: string) =>
  tx.query(`insert into conversation_member(tenant_id, conversation_id, membership_id, is_owner) select $1, $2, v, v = $4 from unnest($3::text[]) v on conflict do nothing`, [tenantId, conversationId, members, owner ?? ""]);

export const startSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("direct"), member: id }),
  z.object({ kind: z.literal("group"), name: z.string().trim().max(100).default(""), members: z.array(id).min(1).max(200) }),
  z.object({ kind: z.literal("channel"), name: z.string().trim().min(1, "Name the channel.").max(80), topic: z.string().trim().max(300).default(""), open: z.boolean(), members: z.array(id).max(500).default([]) }),
  z.object({ kind: z.literal("record"), collection: z.string().max(50), recordId: id }),
]);

export function startConversation(db: Database, actor: Actor, input: z.infer<typeof startSchema>) {
  return withTenant(db, actor, async (tx) => {
    if (input.kind === "record") {
      if (!(await canSeeRecord(tx, actor, input.collection, input.recordId))) throw new AppError(404, "Record not found.", "not_found");
      await tx.query("insert into conversation(tenant_id, kind, collection, record_id, created_by) values ($1, 'record', $2, $3, $4) on conflict (tenant_id, collection, record_id) do nothing", [actor.tenantId, input.collection, input.recordId, actor.membershipId]);
      const [c] = await tx.query<{ id: string }>("select id from conversation where collection = $1 and record_id = $2", [input.collection, input.recordId]);
      return { id: c.id };
    }
    if (!insider(actor)) throw new AppError(403, "You can only use conversations you were added to.", "forbidden");
    if (input.kind === "direct") {
      if (input.member === actor.membershipId) throw new AppError(400, "Choose someone else.");
      await activeMembers(tx, [input.member]);
      const key = [actor.membershipId, input.member].sort().join(":");
      await tx.query("insert into conversation(tenant_id, kind, direct_key, created_by) values ($1, 'direct', $2, $3) on conflict (tenant_id, direct_key) do nothing", [actor.tenantId, key, actor.membershipId]);
      const [c] = await tx.query<{ id: string }>("select id from conversation where direct_key = $1", [key]);
      await join(tx, actor.tenantId, c.id, [actor.membershipId, input.member]);
      return { id: c.id };
    }
    const members = await activeMembers(tx, [actor.membershipId, ...input.members]);
    const [c] = await tx.query<{ id: string }>("insert into conversation(tenant_id, kind, name, topic, open, created_by) values ($1, $2, $3, $4, $5, $6) returning id",
      [actor.tenantId, input.kind, input.name, input.kind === "channel" ? input.topic : "", input.kind === "channel" && input.open, actor.membershipId]);
    await join(tx, actor.tenantId, c.id, members, actor.membershipId);
    return { id: c.id };
  });
}

/** The caller's conversations with unread counts, plus open channels they could join. */
export function listConversations(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => ({
    conversations: await tx.query(
      `select c.id, c.kind, c.name, c.topic, c.open, c.archived_at as "archivedAt", c.last_message_at as "lastMessageAt", m.is_owner as "isOwner", m.hidden,
         (select count(*)::int from message x where x.conversation_id = c.id and x.id > m.last_read and x.author_id <> $1 and x.deleted_at is null) as unread,
         (select json_agg(json_build_object('id', p.id, 'name', p.display_name) order by p.display_name) from conversation_member cm join membership p on p.id = cm.membership_id where cm.conversation_id = c.id) as members
       from conversation c join conversation_member m on m.conversation_id = c.id and m.membership_id = $1 where c.kind <> 'record' order by c.last_message_at desc nulls last, c.created_at desc limit 500`, [actor.membershipId]),
    channels: insider(actor)
      ? await tx.query(`select c.id, c.name, c.topic from conversation c where c.kind = 'channel' and c.open and c.archived_at is null and not exists (select 1 from conversation_member m where m.conversation_id = c.id and m.membership_id = $1) order by c.name`, [actor.membershipId])
      : [],
  }));
}

export const conversationSchema = z.discriminatedUnion("action", [
  z.object({ id, action: z.enum(["join", "leave", "hide", "show", "archive", "unarchive"]) }),
  z.object({ id, action: z.enum(["add", "remove"]), member: id }),
  z.object({ id, action: z.literal("rename"), name: z.string().trim().min(1).max(100), topic: z.string().trim().max(300).default("") }),
]);
export function changeConversation(db: Database, actor: Actor, input: z.infer<typeof conversationSchema>) {
  return withTenant(db, actor, async (tx) => {
    const c = await openConversation(tx, actor, input.id);
    if (c.kind === "record") throw new AppError(400, "Discussions about a record follow that record's access.");
    const leave = async (who: string) => {
      await tx.query("delete from conversation_member where conversation_id = $1 and membership_id = $2", [c.id, who]);
      // Someone must be able to manage it after its last owner leaves.
      await tx.query(`update conversation_member set is_owner = true where conversation_id = $1 and not exists (select 1 from conversation_member where conversation_id = $1 and is_owner)
        and membership_id = (select membership_id from conversation_member where conversation_id = $1 order by joined_at, membership_id limit 1)`, [c.id]);
    };
    const owner = () => { if (!c.is_owner) throw new AppError(403, "Only an owner of this conversation can do that.", "forbidden"); };
    switch (input.action) {
      case "join": await join(tx, actor.tenantId, c.id, [actor.membershipId]); break;
      case "leave":
        if (c.kind === "direct") throw new AppError(400, "You can hide a direct conversation, but not leave it.");
        await leave(actor.membershipId);
        break;
      case "hide": case "show": await tx.query("update conversation_member set hidden = $3 where conversation_id = $1 and membership_id = $2", [c.id, actor.membershipId, input.action === "hide"]); break;
      case "archive": case "unarchive": owner(); await tx.query(`update conversation set archived_at = ${input.action === "archive" ? "now()" : "null"} where id = $1`, [c.id]); break;
      case "rename": owner(); if (c.kind === "direct") throw new AppError(400, "Direct conversations have no name."); await tx.query("update conversation set name = $2, topic = $3 where id = $1", [c.id, input.name, input.topic]); break;
      case "add":
        if (c.kind === "direct") throw new AppError(400, "Start a group to include more people.");
        // New people can read earlier messages, so in private conversations only an owner may add them.
        if (!c.open) owner();
        await join(tx, actor.tenantId, c.id, await activeMembers(tx, [input.member]));
        await notify(tx, actor.tenantId, { to: input.member, kind: "conversation_added", category: "messages", title: `${actor.name} added you to ${c.name || "a conversation"}`, link: `/messages?id=${c.id}`, key: `join:${c.id}:${Date.now()}`, email: false });
        break;
      case "remove": owner(); if (c.kind === "direct") throw new AppError(400, "You cannot remove someone from a direct conversation."); await leave(input.member); break;
    }
    return {};
  });
}

/** Messages in a conversation, oldest first. `after` fetches only what is new; `before` pages back. */
export function readMessages(db: Database, actor: Actor, conversationId: string, page: { after?: number; before?: number }) {
  return withTenant(db, actor, async (tx) => {
    const c = await openConversation(tx, actor, conversationId);
    const rows = await tx.query<{ id: string }>(
      `select x.id::text as id, x.author_id as "authorId", p.display_name as author, case when x.deleted_at is null then x.body else '' end as body, x.reply_to::text as "replyTo", x.mentions, x.pinned,
         x.edited_at as "editedAt", x.deleted_at is not null as deleted, x.created_at as at, exists (select 1 from message_bookmark b where b.message_id = x.id and b.membership_id = $2) as bookmarked,
         coalesce((select json_agg(json_build_object('kind', l.kind, 'id', l.target_id, 'ref', l.ref)) from message_link l where l.message_id = x.id), '[]') as links
       from message x join membership p on p.id = x.author_id
       where x.conversation_id = $1 and ($3::bigint is null or x.id > $3) and ($4::bigint is null or x.id < $4) order by x.id desc limit 100`, [c.id, actor.membershipId, page.after ?? null, page.before ?? null]);
    if (rows.length && !page.before && c.kind !== "record") await tx.query("update conversation_member set last_read = greatest(last_read, $3::bigint) where conversation_id = $1 and membership_id = $2", [c.id, actor.membershipId, rows[0].id]);
    const pinned = page.after || page.before ? undefined : await tx.query("select x.id::text as id, p.display_name as author, x.body from message x join membership p on p.id = x.author_id where x.conversation_id = $1 and x.pinned and x.deleted_at is null order by x.id desc limit 50", [c.id]);
    return { messages: rows.reverse(), more: rows.length === 100, canPost: !c.archived_at, pinned };
  });
}

export const sendSchema = z.object({ conversationId: id, body: text, replyTo: z.coerce.number().int().positive().optional(), mentions: z.array(id).max(50).default([]) });
export function sendMessage(db: Database, actor: Actor, input: z.infer<typeof sendSchema>) {
  return withTenant(db, actor, async (tx) => {
    const c = await openConversation(tx, actor, input.conversationId);
    if (c.archived_at) throw new AppError(409, "This conversation is archived.", "archived");
    if (c.kind === "channel" && !c.member) await join(tx, actor.tenantId, c.id, [actor.membershipId]);
    if (input.replyTo && !(await tx.query("select 1 from message where id = $1 and conversation_id = $2", [input.replyTo, c.id])).length) throw new AppError(400, "That message is not in this conversation.");
    // Nobody is told about a message they are not able to open.
    const members = (await tx.query<{ membership_id: string }>("select membership_id from conversation_member where conversation_id = $1", [c.id])).map((m) => m.membership_id);
    let mentions = input.mentions.filter((m) => m !== actor.membershipId);
    if (c.kind === "record") mentions = c.collection === "flag" ? await flagParties(tx, c.record_id!, mentions) : await recordParties(tx, c.collection!, c.record_id!, mentions);
    else mentions = mentions.filter((m) => members.includes(m));
    const [m] = await tx.query<{ id: string }>("insert into message(tenant_id, conversation_id, author_id, body, reply_to, mentions) values ($1, $2, $3, $4, $5, $6::text[]) returning id::text as id",
      [actor.tenantId, c.id, actor.membershipId, input.body, input.replyTo ?? null, mentions]);
    await tx.query("update conversation set last_message_at = now() where id = $1", [c.id]);
    await tx.query("update conversation_member set hidden = false where conversation_id = $1", [c.id]);
    const link = c.kind === "record" ? (c.collection === "flag" ? `/issues?id=${encodeURIComponent(c.record_id!)}` : c.collection === "actions" ? `/commitments?id=${encodeURIComponent(c.record_id!)}` : "/inbox") : `/messages?id=${c.id}`;
    const secret = c.collection === "flag";
    for (const to of mentions) await notify(tx, actor.tenantId, { to, kind: "mention", category: "mentions", title: secret ? "You were mentioned in an issue discussion" : `${actor.name} mentioned you`, body: secret ? "" : input.body.slice(0, 200), link, key: `mention:${m.id}`, private: secret, meta: { action: "Read and reply." } });
    if (c.kind === "direct" || c.kind === "group") {
      // One notice for each unread run of messages, not one for each message.
      const waiting = await tx.query<{ membership_id: string; last_read: string }>("select membership_id, last_read::text as last_read from conversation_member where conversation_id = $1 and membership_id <> $2", [c.id, actor.membershipId]);
      for (const w of waiting) if (!mentions.includes(w.membership_id)) await notify(tx, actor.tenantId, { to: w.membership_id, kind: "message", category: "messages", title: `New message from ${actor.name}`, link, key: `msg:${c.id}:${w.last_read}`, email: false });
    }
    return { id: m.id };
  });
}

async function flagParties(tx: Tx, flagId: string, ids: string[]) {
  return (await tx.query<{ id: string }>(`select m.id from membership m join flag f on f.id = $1 where m.id = any($2::text[]) and m.status = 'active' and m.id in (f.reporter_id, coalesce(f.owner_id, ''), coalesce(f.escalate_to, '')) and not (f.confidential and m.id = any(f.implicated))`, [flagId, ids])).map((r) => r.id);
}
async function recordParties(tx: Tx, collection: string, recordId: string, ids: string[]) {
  const resource = { users: "people", tasks: "work", actions: "work", decisions: "decisions", projects: "projects", opportunities: "commercial", financeMetrics: "finance", financeLedger: "finance", receivables: "finance", kpis: "performance", operationMetrics: "performance", dataSources: "sources" }[collection] ?? "";
  return (await tx.query<{ id: string }>(
    `select m.id from membership m join role r on r.key = m.role_key join record x on x.collection = $1 and x.id = $2
     where m.id = any($3::text[]) and m.status = 'active' and (r.permissions->'resources'->$4->>'read' = 'all' or (coalesce(r.permissions->'resources'->$4->>'read', 'none') <> 'none' and (m.id = x.owner_id or m.id = any(x.participants))))`, [collection, recordId, ids, resource])).map((r) => r.id);
}

export const messageSchema = z.discriminatedUnion("action", [
  z.object({ id: z.coerce.number().int().positive(), action: z.literal("edit"), body: text }),
  z.object({ id: z.coerce.number().int().positive(), action: z.enum(["delete", "pin", "unpin", "bookmark", "unbookmark"]) }),
]);
async function loadMessage(tx: Tx, actor: Actor, messageId: number) {
  const [m] = await tx.query<{ id: string; conversation_id: string; author_id: string; body: string; deleted_at: string | null }>("select id::text as id, conversation_id, author_id, body, deleted_at from message where id = $1", [messageId]);
  if (!m) throw new AppError(404, "Message not found.", "not_found");
  await openConversation(tx, actor, m.conversation_id);
  if (m.deleted_at) throw new AppError(409, "This message was deleted.", "deleted");
  return m;
}
export function changeMessage(db: Database, actor: Actor, input: z.infer<typeof messageSchema>) {
  return withTenant(db, actor, async (tx) => {
    const m = await loadMessage(tx, actor, input.id);
    if ((input.action === "edit" || input.action === "delete") && m.author_id !== actor.membershipId) throw new AppError(403, "You can only change your own messages.", "forbidden");
    switch (input.action) {
      case "edit":
        await tx.query("insert into message_version(tenant_id, message_id, body) values ($1, $2, $3)", [actor.tenantId, m.id, m.body]);
        await tx.query("update message set body = $2, edited_at = now() where id = $1", [m.id, input.body]);
        break;
      // The text stays in the database for accountability, but nobody can read it in Titan.
      case "delete": await tx.query("update message set deleted_at = now(), pinned = false where id = $1", [m.id]); break;
      case "pin": case "unpin": await tx.query("update message set pinned = $2 where id = $1", [m.id, input.action === "pin"]); break;
      case "bookmark": await tx.query("insert into message_bookmark(tenant_id, membership_id, message_id) values ($1, $2, $3) on conflict do nothing", [actor.tenantId, actor.membershipId, m.id]); break;
      case "unbookmark": await tx.query("delete from message_bookmark where membership_id = $1 and message_id = $2", [actor.membershipId, m.id]); break;
    }
    return {};
  });
}

export function messageVersions(db: Database, actor: Actor, messageId: number) {
  return withTenant(db, actor, async (tx) => {
    const m = await loadMessage(tx, actor, messageId);
    return tx.query("select body, replaced_at as at from message_version where message_id = $1 order by replaced_at desc", [m.id]);
  });
}

/** Searches conversations the caller belongs to. Discussions about records are found through the record instead. */
export function searchMessages(db: Database, actor: Actor, query: string, saved: boolean) {
  const like = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
  return withTenant(db, actor, (tx) => tx.query(
    `select x.id::text as id, x.conversation_id as "conversationId", c.kind, c.name, p.display_name as author, x.body, x.created_at as at from message x join conversation c on c.id = x.conversation_id
       join conversation_member m on m.conversation_id = c.id and m.membership_id = $1 join membership p on p.id = x.author_id
     where x.deleted_at is null and x.body ilike $2 and (not $3 or exists (select 1 from message_bookmark b where b.message_id = x.id and b.membership_id = $1)) order by x.id desc limit 50`, [actor.membershipId, like, saved]));
}

export const convertSchema = z.discriminatedUnion("to", [
  z.object({ messageId: z.coerce.number().int().positive(), to: z.literal("commitment"), commitment: createSchema }),
  z.object({ messageId: z.coerce.number().int().positive(), to: z.literal("issue"), issue: raiseSchema }),
  z.object({ messageId: z.coerce.number().int().positive(), to: z.literal("decision"), decision: z.object({ title: z.string().trim().min(1).max(300), owner: id, deadline: z.string().refine(isDay, "Choose a valid date.") }) }),
]);
/** Turns a message into formal work, always through a person's explicit choice. The link back respects who can read the conversation. */
export function convertMessage(db: Database, actor: Actor, input: z.infer<typeof convertSchema>) {
  return withTenant(db, actor, async (tx) => {
    const m = await loadMessage(tx, actor, input.messageId);
    const source = { sourceMessage: { id: m.id, conversationId: m.conversation_id } };
    const made: Array<{ kind: string; id: string; ref: string }> = [];
    if (input.to === "commitment") for (const c of (await createIn(tx, actor, input.commitment, source)).created) made.push({ kind: "commitment", ...c });
    else if (input.to === "issue") made.push({ kind: "issue", ...(await raiseIn(tx, actor, input.issue)) });
    else {
      const [owner] = await tx.query<{ name: string; unit: string | null }>("select m.display_name as name, o.name as unit from membership m left join org_unit o on o.id = m.org_unit_id where m.id = $1 and m.status = 'active'", [input.decision.owner]);
      if (!owner) throw new AppError(400, "Choose an active member.");
      const record = await writeRecord(tx, actor, "decisions", { title: input.decision.title, owner: owner.name, businessArea: owner.unit ?? "", impact: "", deadline: input.decision.deadline, status: "Pending", ...source });
      made.push({ kind: "decision", id: record.id, ref: "" });
      if (input.decision.owner !== actor.membershipId) await notify(tx, actor.tenantId, { to: input.decision.owner, kind: "decision_requested", category: "decisions", title: `Decision needed: ${input.decision.title}`, body: `Asked by ${actor.name}. Needed by ${input.decision.deadline}.`, link: "/action-centre", key: `decision:${record.id}`, meta: { due: input.decision.deadline, action: "Decide, defer or delegate." } });
    }
    for (const item of made) {
      // A confidential issue must not be advertised in the conversation it came from.
      if (input.to === "issue" && !(await tx.query("select 1 from flag where id = $1 and not confidential", [item.id])).length) continue;
      await tx.query("insert into message_link(tenant_id, message_id, kind, target_id, ref, created_by) values ($1, $2, $3, $4, $5, $6)", [actor.tenantId, m.id, item.kind, item.id, item.ref, actor.membershipId]);
      if (item.kind === "commitment") await logEvent(tx, actor.tenantId, actor.membershipId, "actions", item.id, "from_message", {});
    }
    return { created: made };
  });
}
