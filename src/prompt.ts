import schema from "../prompts/lead-schema.json";
import systemTemplate from "../prompts/system-prompt.md";
import userTemplate from "../prompts/user-message.md";
import type { ClientConfig, LeadInput } from "./types";

export const LEAD_SCHEMA = schema;

/** {{key}} -> value, missing -> "". Identical to render() in tests/test_prompt.py. */
export function render(template: string, values: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
    values[key] == null ? "" : String(values[key]),
  );
}

export function localTime(ms: number, timeZone: string): string {
  return new Date(ms).toLocaleString("en-US", { timeZone, weekday: "long", hour: "numeric", minute: "2-digit" });
}

export function buildPrompt(client: ClientConfig, lead: LeadInput, receivedAt: number) {
  return {
    system: render(systemTemplate, client.business),
    user: render(userTemplate, { ...lead, local_time: localTime(receivedAt, client.business.timezone) }),
  };
}
