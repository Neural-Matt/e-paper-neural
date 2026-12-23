import "server-only";
import nodemailer from "nodemailer";

export interface Email { to: string; subject: string; text: string; html?: string; idempotencyKey?: string }

export function emailProvider(): "smtp" | "resend" | null {
  if (process.env.SMTP_URL) return "smtp";
  if (process.env.RESEND_API_KEY) return "resend";
  return null;
}

/** Sends through SMTP or Resend. Throws when nothing is configured, so callers never report a message that was not sent. */
export async function sendEmail(mail: Email): Promise<void> {
  const from = process.env.NOTIFY_FROM || "Titan Brief <onboarding@resend.dev>";
  const provider = emailProvider();
  if (!provider) throw new Error("Email is not configured (set SMTP_URL or RESEND_API_KEY).");
  if (provider === "smtp") {
    await nodemailer.createTransport(process.env.SMTP_URL).sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
    return;
  }
  const response = await fetch(process.env.RESEND_API_URL || "https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", ...(mail.idempotencyKey ? { "Idempotency-Key": mail.idempotencyKey } : {}) },
    body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
}
