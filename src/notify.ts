import type { AppEnv, ClientConfig, LeadRow } from "./types";

/** False for empty values and for the YOUR_... placeholders in the example config. */
export const isSet = (value: string | undefined): value is string => !!value && !/YOUR[-_]/i.test(value);

export interface SendResult {
  ok: boolean;
  /** Nothing was sent because the service isn't configured (local development). */
  simulated?: boolean;
  error?: string;
}

export async function sendEmail(
  env: AppEnv,
  msg: { fromName: string; from: string; to: string; replyTo?: string; subject: string; text: string },
): Promise<SendResult> {
  if (!isSet(env.RESEND_API_KEY) || !isSet(msg.from)) return { ok: true, simulated: true };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${msg.fromName.replace(/["<>]/g, "")} <${msg.from}>`,
      to: [msg.to],
      subject: msg.subject,
      text: msg.text,
      ...(isSet(msg.replyTo) ? { reply_to: msg.replyTo } : {}),
    }),
  });
  if (response.ok) return { ok: true };
  return { ok: false, error: `Resend ${response.status}: ${(await response.text()).slice(0, 200)}` };
}

export async function sendTelegram(env: AppEnv, chatId: string, text: string): Promise<SendResult> {
  if (!isSet(env.TELEGRAM_BOT_TOKEN) || !isSet(chatId)) return { ok: true, simulated: true };
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  if (response.ok) return { ok: true };
  return { ok: false, error: `Telegram ${response.status}: ${(await response.text()).slice(0, 200)}` };
}

/** The customer reply, sent from our verified domain with Reply-To set to the business. */
export function sendReply(env: AppEnv, client: ClientConfig, to: string, subject: string, text: string) {
  return sendEmail(env, {
    fromName: client.delivery.from_name,
    from: client.delivery.from_email,
    to,
    replyTo: client.delivery.reply_to_email,
    subject,
    text,
  });
}

/** Telegram + email to the owner. Returns a short status for the dashboard. */
export async function alertOwner(env: AppEnv, client: ClientConfig, lead: LeadRow, dashboardUrl?: string): Promise<string> {
  const lines = [
    `🚨 Lead needs you: ${client.business.company_name}`,
    lead.summary ?? "",
    "",
    `Name: ${lead.name || "unknown"}`,
    `Phone: ${lead.phone || "none given"}`,
    `Address: ${lead.address || "none given"}`,
    `Category: ${lead.category ?? "unknown"}`,
    `Customer reply: ${lead.reply_status ?? ""}`,
  ];
  if (dashboardUrl) lines.push("", dashboardUrl);
  const text = lines.join("\n");

  const [telegram, email] = await Promise.all([
    sendTelegram(env, client.delivery.telegram_chat_id, text),
    sendEmail(env, {
      fromName: "Lead Responder",
      from: client.delivery.from_email,
      to: client.delivery.owner_email,
      subject: `🚨 ${lead.name || "New lead"}: ${lead.category ?? "needs review"}`,
      text: `${text}\n\nOriginal message:\n${lead.message}`,
    }),
  ]);

  const parts: string[] = [];
  for (const [channel, result] of [["telegram", telegram], ["email", email]] as const) {
    parts.push(result.ok ? (result.simulated ? `${channel} simulated` : `${channel} sent`) : `${channel} failed: ${result.error}`);
  }
  return parts.join(", ");
}
