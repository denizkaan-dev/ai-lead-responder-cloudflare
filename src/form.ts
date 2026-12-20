import type { LeadInput } from "./types";

// Field names used by common form plugins, first match wins.
const FIELDS: Record<keyof LeadInput, string[]> = {
  name: ["name", "full_name", "your-name"],
  email: ["email", "your-email"],
  phone: ["phone", "tel", "your-phone"],
  address: ["address", "city", "zip"],
  message: ["message", "comments", "your-message"],
  source: ["source"],
};

const MAX_LENGTH: Record<keyof LeadInput, number> = {
  name: 120,
  email: 200,
  phone: 40,
  address: 200,
  message: 4000,
  source: 60,
};

/** Hidden form field. People never fill it in; bots usually do. */
export const HONEYPOT = "company_website";

export async function readForm(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get("content-type") ?? "";
  const fields: Record<string, string> = {};
  if (type.includes("application/json")) {
    const data: unknown = await request.json().catch(() => null);
    if (data && typeof data === "object") {
      for (const [key, value] of Object.entries(data)) {
        if (typeof value === "string" || typeof value === "number") fields[key] = String(value);
      }
    }
  } else if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    const form = await request.formData();
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") fields[key] = value;
    }
  }
  return fields;
}

export function toLead(fields: Record<string, string>): LeadInput {
  const lead = {} as LeadInput;
  for (const key of Object.keys(FIELDS) as (keyof LeadInput)[]) {
    const value = FIELDS[key].map((name) => fields[name]?.trim()).find(Boolean) ?? "";
    lead[key] = value.slice(0, MAX_LENGTH[key]);
  }
  lead.source ||= "website contact form";
  return lead;
}
