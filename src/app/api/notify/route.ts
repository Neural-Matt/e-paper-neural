import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { errorResponse } from "@/server/http";
import { guard } from "@/server/route-guard";
import { Actor, withTenant } from "@/server/tenancy";

/**
 * Email reminders via Resend (https://resend.com, free tier available).
 * The server renders a fixed reminder template from structured data. It never accepts arbitrary HTML,
 * so a public deployment cannot be used to send free-form mail. Configure:
 *   RESEND_API_KEY          required to send
 *   NOTIFY_FROM             e.g. "Titan Brief <reminders@yourdomain.com>" (defaults to Resend's test sender)
 *   NOTIFY_ALLOWED_DOMAINS  optional comma list; recipients outside these domains are skipped
 *   RESEND_API_URL          optional override of the Resend endpoint (testing)
 */

interface ReminderLine {
  title: string;
  due: string;
  priority: string;
  overdue: boolean;
}

interface Recipient {
  email: string;
  name: string;
  items: ReminderLine[];
}

const MAX_RECIPIENTS = 25;
const MAX_ITEMS = 30;
const EMAIL = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i;

function clip(value: unknown, max: number): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").slice(0, max);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function allowedDomains(): string[] {
  return (process.env.NOTIFY_ALLOWED_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function render(recipient: Recipient, organisation: string, appUrl: string) {
  const overdue = recipient.items.filter((i) => i.overdue);
  const soon = recipient.items.filter((i) => !i.overdue);
  const first = recipient.name.split(" ")[0] || "there";
  const subject = overdue.length
    ? `${overdue.length} overdue${soon.length ? ` and ${soon.length} due soon` : ""}: your ${organisation} commitments`
    : `${soon.length} ${soon.length === 1 ? "item" : "items"} due soon: your ${organisation} commitments`;

  const section = (title: string, colour: string, list: ReminderLine[]) =>
    list.length
      ? `<h3 style="margin:20px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:${colour}">${title}</h3>` +
        list
          .map(
            (i) =>
              `<div style="padding:10px 12px;border:1px solid #e4e7ec;border-radius:10px;margin-bottom:6px"><div style="font-weight:600;color:#0f172a">${escapeHtml(i.title)}</div><div style="font-size:13px;color:#5b6474">${escapeHtml(i.due)} · ${escapeHtml(i.priority)} priority</div></div>`,
          )
          .join("")
      : "";

  const link = /^https?:\/\//.test(appUrl) ? `${appUrl.replace(/\/$/, "")}/action-centre?status=Stuck` : "";
  const html = `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a">
<p style="font-size:13px;color:#5b6474;margin:0">Titan Brief · ${escapeHtml(organisation)}</p>
<h2 style="margin:6px 0 4px;font-size:20px">Hi ${escapeHtml(first)}, here is what needs closing</h2>
${section("Overdue", "#b42318", overdue)}${section("Due soon", "#b54708", soon)}
${link ? `<p style="margin-top:20px"><a href="${escapeHtml(link)}" style="background:#0f172a;color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600">Open my actions</a></p>` : ""}
<p style="font-size:12px;color:#8a93a3;margin-top:24px">You are receiving this because you own these items in Titan Brief.</p></div>`;

  const text = [
    `Hi ${first}, here is what needs closing (${organisation}).`,
    ...overdue.map((i) => `OVERDUE: ${i.title} (${i.due}, ${i.priority})`),
    ...soon.map((i) => `DUE SOON: ${i.title} (${i.due}, ${i.priority})`),
    link ? `\nOpen: ${link}` : "",
  ].join("\n");

  return { subject, html, text };
}

export async function GET(request: Request) {
  let serverKeys: boolean;
  try {
    ({ serverKeys } = await guard(request, "email"));
  } catch (error) {
    return errorResponse(error);
  }
  return NextResponse.json({ emailConfigured: serverKeys && Boolean(process.env.RESEND_API_KEY), restricted: allowedDomains().length > 0 });
}

export async function POST(request: Request) {
  let actor: Actor | null;
  let serverKeys: boolean;
  try {
    ({ actor, serverKeys } = await guard(request, "email"));
  } catch (error) {
    return errorResponse(error);
  }
  const key = serverKeys ? process.env.RESEND_API_KEY : undefined;
  if (!key) return NextResponse.json({ ok: false, configured: false, error: "Email is not configured on the server (RESEND_API_KEY)." }, { status: 200 });

  let body: { organisation?: string; appUrl?: string; recipients?: Recipient[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  const domains = allowedDomains();
  const organisation = clip(body.organisation || "Titan Brief", 80);
  const appUrl = clip(body.appUrl, 200);
  // In shared mode only colleagues can be emailed, whatever addresses the browser sends.
  const colleagues = actor
    ? new Set((await withTenant(await getDb(), actor, (tx) => tx.query<{ email: string }>("select lower(email) as email from membership where status = 'active'"))).map((m) => m.email))
    : null;
  const recipients = (Array.isArray(body.recipients) ? body.recipients : [])
    .slice(0, MAX_RECIPIENTS)
    .map((r) => ({
      email: clip(r?.email, 200).trim().toLowerCase(),
      name: clip(r?.name, 80),
      items: (Array.isArray(r?.items) ? r.items : []).slice(0, MAX_ITEMS).map((i) => ({
        title: clip(i?.title, 160),
        due: clip(i?.due, 40),
        priority: clip(i?.priority, 20),
        overdue: Boolean(i?.overdue),
      })),
    }))
    .filter((r) => EMAIL.test(r.email) && r.items.length > 0)
    .filter((r) => !colleagues || colleagues.has(r.email))
    .filter((r) => !domains.length || domains.includes(r.email.split("@")[1]));

  if (!recipients.length) return NextResponse.json({ ok: true, sent: 0, skipped: body.recipients?.length ?? 0 });

  const from = process.env.NOTIFY_FROM || "Titan Brief <onboarding@resend.dev>";
  const results = await Promise.all(
    recipients.map(async (r) => {
      const { subject, html, text } = render(r, organisation, appUrl);
      try {
        const response = await fetch(process.env.RESEND_API_URL || "https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [r.email], subject, html, text }),
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) return { email: r.email, ok: false, error: `${response.status} ${(await response.text()).slice(0, 160)}` };
        return { email: r.email, ok: true };
      } catch (error) {
        return { email: r.email, ok: false, error: error instanceof Error ? error.message : "send failed" };
      }
    }),
  );

  const failed = results.filter((r) => !r.ok);
  return NextResponse.json({ ok: failed.length === 0, sent: results.length - failed.length, failed });
}
