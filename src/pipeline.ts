import { classify, describeError } from "./ai";
import { CLIENTS } from "./clients";
import { claimLead, countRepliesSince, getLead, startProcessing, stuckLeads, updateLead } from "./db";
import { decide } from "./decide";
import { alertOwner, sendReply } from "./notify";
import type { AiResult, AppEnv, LeadRow } from "./types";

export const MAX_ATTEMPTS = 3;
const DAY_MS = 86_400_000;

const dashboardLink = (origin: string | undefined, lead: LeadRow) =>
  origin ? `${origin}/dashboard/?client=${lead.client}#${lead.id}` : undefined;

/**
 * One lead, start to finish: Claude reads it, the customer gets the reply, the
 * owner gets an alert if a person has to act. Each step is saved as it happens,
 * which is what the dashboard shows live.
 */
export async function processLead(env: AppEnv, id: string, origin?: string): Promise<void> {
  if (!(await startProcessing(env.DB, id, Date.now()))) return;
  const row = await getLead(env.DB, id);
  const client = row ? CLIENTS[row.client] : undefined;
  if (!row || !client) return;

  let ai: AiResult | null = null;
  let error: string | null = null;
  try {
    ai = await classify(env, client, row, row.received_at);
  } catch (e) {
    error = describeError(e);
  }

  const repliesLast24h = await countRepliesSince(env.DB, client.slug, Date.now() - DAY_MS);
  const decision = decide(ai, row, client, repliesLast24h);
  const lead: LeadRow = {
    ...row,
    name: row.name || ai?.name || "",
    phone: row.phone || ai?.phone || "",
    address: row.address || ai?.address || "",
    category: ai?.category ?? null,
    urgency: ai?.urgency ?? 3,
    problem: ai?.problem ?? null,
    summary: ai?.summary ?? `NEEDS MANUAL REVIEW: ${error}`,
    language: ai?.language ?? null,
    reply_subject: ai?.reply_subject ?? null,
    reply_text: ai?.reply_text ?? null,
    classified_at: ai ? Date.now() : null,
    status: decision.action === "reply" ? "classified" : decision.status,
    reply_status: decision.replyStatus,
    error,
  };
  await updateLead(env.DB, id, lead);

  // The customer comes first: reply before alerting the owner.
  let alert = decision.alertOwner;
  if (decision.action === "reply") {
    const sent = await sendReply(env, client, lead.email, lead.reply_subject ?? "", lead.reply_text ?? "");
    if (sent.ok) {
      lead.status = "replied";
      lead.replied_at = Date.now();
      lead.reply_status = sent.simulated ? "simulated (email not configured)" : "auto-sent";
    } else {
      lead.status = "not_replied";
      lead.reply_status = "send failed";
      lead.error = sent.error ?? "send failed";
      alert = true;
    }
    await updateLead(env.DB, id, {
      status: lead.status,
      replied_at: lead.replied_at,
      reply_status: lead.reply_status,
      error: lead.error,
    });
  }

  if (alert) {
    const alertStatus = await alertOwner(env, client, lead, dashboardLink(origin, lead));
    await updateLead(env.DB, id, { alerted_at: Date.now(), alert_status: alertStatus });
  }
}

/** Safe mode: the owner pressed "Approve & send" on the dashboard. */
export async function approveLead(env: AppEnv, id: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await claimLead(env.DB, id, "awaiting_approval", "sending"))) {
    return { ok: false, error: "This lead is not waiting for approval." };
  }
  const row = await getLead(env.DB, id);
  const client = row ? CLIENTS[row.client] : undefined;
  if (!row || !client || !row.reply_text) {
    await updateLead(env.DB, id, { status: "awaiting_approval" });
    return { ok: false, error: "There is no drafted reply to send." };
  }
  const sent = await sendReply(env, client, row.email, row.reply_subject ?? "", row.reply_text);
  if (!sent.ok) {
    await updateLead(env.DB, id, { status: "awaiting_approval", error: sent.error ?? "send failed" });
    return { ok: false, error: sent.error };
  }
  await updateLead(env.DB, id, {
    status: "replied",
    replied_at: Date.now(),
    reply_status: sent.simulated ? "simulated (approved, email not configured)" : "sent after approval",
  });
  return { ok: true };
}

/** Cron, every minute: retry leads that got stuck; after 3 tries, hand them to the owner. */
export async function rescueStuckLeads(env: AppEnv, ctx: ExecutionContext): Promise<void> {
  for (const row of await stuckLeads(env.DB, Date.now())) {
    if (row.attempts >= MAX_ATTEMPTS) {
      ctx.waitUntil(giveUp(env, row));
    } else if (row.status === "received" || (await claimLead(env.DB, row.id, "processing", "received"))) {
      ctx.waitUntil(processLead(env, row.id));
    }
  }
}

async function giveUp(env: AppEnv, row: LeadRow): Promise<void> {
  if (!(await claimLead(env.DB, row.id, row.status, "failed"))) return;
  const client = CLIENTS[row.client];
  if (!client) return;
  const lead: LeadRow = {
    ...row,
    status: "failed",
    urgency: 3,
    summary: "NEEDS MANUAL REVIEW: the automatic reply could not be completed",
    reply_status: "not sent (needs manual review)",
    error: `Gave up after ${row.attempts} attempts`,
  };
  await updateLead(env.DB, row.id, lead);
  const alertStatus = await alertOwner(env, client, lead);
  await updateLead(env.DB, row.id, { alerted_at: Date.now(), alert_status: alertStatus });
}
