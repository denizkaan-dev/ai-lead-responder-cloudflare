import type { AiResult, ClientConfig, LeadInput, LeadStatus } from "./types";

export interface Decision {
  /** reply = send now, hold = wait for the owner's approval, skip = don't answer */
  action: "reply" | "hold" | "skip";
  status: LeadStatus;
  replyStatus: string;
  /** The owner should look at this lead now. */
  alertOwner: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * What happens to a lead after Claude has read it. Any lead a person still has to
 * handle (an emergency, no email to reply to, a failed AI step) alerts the owner,
 * so nothing goes cold. Spam is never answered and never alerts.
 */
export function decide(
  ai: AiResult | null,
  lead: LeadInput,
  client: ClientConfig,
  repliesLast24h: number,
): Decision {
  if (!ai) return { action: "skip", status: "failed", replyStatus: "not sent (needs manual review)", alertOwner: true };
  if (ai.category === "spam") return { action: "skip", status: "spam", replyStatus: "not sent (spam)", alertOwner: false };

  const urgent = ai.urgency === 3;
  if (!EMAIL.test(lead.email)) {
    return { action: "skip", status: "not_replied", replyStatus: "not sent (no email: call them)", alertOwner: true };
  }
  if (!ai.reply_text.trim()) {
    return { action: "skip", status: "not_replied", replyStatus: "not sent (needs manual review)", alertOwner: true };
  }
  if (repliesLast24h >= client.delivery.daily_reply_cap) {
    return { action: "skip", status: "not_replied", replyStatus: "not sent (daily reply cap reached)", alertOwner: true };
  }
  if (client.delivery.safe_mode) {
    return { action: "hold", status: "awaiting_approval", replyStatus: "awaiting owner approval", alertOwner: true };
  }
  return { action: "reply", status: "replied", replyStatus: "auto-sent", alertOwner: urgent };
}
