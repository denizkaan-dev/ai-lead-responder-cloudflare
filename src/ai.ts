import Anthropic from "@anthropic-ai/sdk";
import { buildPrompt, LEAD_SCHEMA } from "./prompt";
import { CATEGORIES, type AiResult, type AppEnv, type Category, type ClientConfig, type LeadInput } from "./types";

/** Ask Claude to classify one lead and draft the reply. Throws on any failure. */
export async function classify(
  env: AppEnv,
  client: ClientConfig,
  lead: LeadInput,
  receivedAt: number,
): Promise<AiResult> {
  if (env.MOCK_AI === "1") return mockClassify(lead);
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");

  // Short timeout and one retry: the whole lead must finish well inside a minute.
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 15_000, maxRetries: 1 });
  const { system, user } = buildPrompt(client, lead, receivedAt);
  const response = await anthropic.messages.create({
    model: client.ai.model,
    max_tokens: client.ai.max_tokens,
    output_config: {
      effort: client.ai.effort,
      format: { type: "json_schema", schema: LEAD_SCHEMA },
    },
    system,
    messages: [{ role: "user", content: user }],
  });

  if (response.stop_reason !== "end_turn") {
    throw new Error(`Claude stopped early (stop_reason: ${response.stop_reason})`);
  }
  const block = response.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("Claude's answer had no text");
  return checkResult(JSON.parse(block.text));
}

export function describeError(error: unknown): string {
  if (error instanceof Anthropic.RateLimitError) return "Claude API rate limit reached";
  if (error instanceof Anthropic.APIConnectionError) return "Could not reach the Claude API";
  if (error instanceof Anthropic.APIError) return `Claude API error ${error.status ?? ""}: ${error.message}`.slice(0, 300);
  if (error instanceof Error) return error.message.slice(0, 300);
  return String(error).slice(0, 300);
}

/** The schema already constrains the output; this guards against anything unexpected. */
function checkResult(data: unknown): AiResult {
  const r = data as Partial<AiResult>;
  const strings = ["name", "phone", "address", "problem", "summary", "language", "reply_subject", "reply_text"] as const;
  if (!r || !CATEGORIES.includes(r.category as Category) || ![1, 2, 3].includes(r.urgency as number)) {
    throw new Error("Claude's answer did not match the lead schema");
  }
  for (const key of strings) {
    if (typeof r[key] !== "string") throw new Error(`Claude's answer is missing "${key}"`);
  }
  return r as AiResult;
}

/** Local development only (MOCK_AI=1): keyword rules plus a short delay, no API call. */
async function mockClassify(lead: LeadInput): Promise<AiResult> {
  await new Promise((resolve) => setTimeout(resolve, 900 + Math.random() * 1200));
  const text = lead.message.toLowerCase();
  const first = lead.name.split(/\s+/)[0] || "there";
  let category: Category = "service_request";
  let urgency: 1 | 2 | 3 = 2;
  if (/seo|guarantee|backlink|free website audit/.test(text)) [category, urgency] = ["spam", 1];
  else if (/gas|rotten egg|carbon monoxide|stopped working|no heat|leak/.test(text)) [category, urgency] = ["emergency", 3];
  else if (/quote|estimate|replac|how much|cost/.test(text)) [category, urgency] = ["quote_request", 1];
  else if (/invoice|charged|bill|refund/.test(text)) [category, urgency] = ["existing_customer", 2];
  const language = /hola|calefacci|pueden|gracias/.test(text) ? "es" : "en";
  return {
    category,
    urgency,
    name: lead.name,
    phone: lead.phone,
    address: lead.address,
    problem: lead.message.slice(0, 40),
    summary: `[mock] ${category.replace("_", " ")}: ${lead.message.slice(0, 60)}`,
    language,
    reply_subject: category === "spam" ? "" : "We got your message",
    reply_text: category === "spam" ? "" : `[MOCK REPLY] Hi ${first}, thanks for reaching out. Set ANTHROPIC_API_KEY for real replies.`,
  };
}
