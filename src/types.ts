export interface AppEnv {
  DB: D1Database;
  ANTHROPIC_API_KEY?: string;
  RESEND_API_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  DASHBOARD_TOKEN?: string;
  /** "1" = fake Claude's answer (local development only). */
  MOCK_AI?: string;
}

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** One business = one JSON file in config/. */
export interface ClientConfig {
  slug: string;
  ai: { model: string; effort: Effort; max_tokens: number };
  business: { company_name: string; city: string; timezone: string; phone: string; [key: string]: string };
  delivery: {
    safe_mode: boolean;
    /** Anyone can open the dashboard for this client, with contact details masked. Demo only. */
    public_demo: boolean;
    daily_reply_cap: number;
    from_name: string;
    from_email: string;
    reply_to_email: string;
    owner_email: string;
    telegram_chat_id: string;
  };
}

export const CATEGORIES = [
  "emergency",
  "service_request",
  "quote_request",
  "existing_customer",
  "spam",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Claude's structured answer; shape fixed by prompts/lead-schema.json. */
export interface AiResult {
  category: Category;
  urgency: 1 | 2 | 3;
  name: string;
  phone: string;
  address: string;
  problem: string;
  summary: string;
  language: string;
  reply_subject: string;
  reply_text: string;
}

export interface LeadInput {
  name: string;
  email: string;
  phone: string;
  address: string;
  message: string;
  source: string;
}

export type LeadStatus =
  | "received"
  | "processing"
  | "classified"
  | "replied"
  | "awaiting_approval"
  | "sending"
  | "not_replied"
  | "spam"
  | "failed";

export interface LeadRow extends LeadInput {
  id: string;
  client: string;
  status: LeadStatus;
  attempts: number;
  attempt_at: number | null;
  received_at: number;
  classified_at: number | null;
  replied_at: number | null;
  alerted_at: number | null;
  category: Category | null;
  urgency: number | null;
  problem: string | null;
  summary: string | null;
  language: string | null;
  reply_subject: string | null;
  reply_text: string | null;
  reply_status: string | null;
  alert_status: string | null;
  error: string | null;
}
