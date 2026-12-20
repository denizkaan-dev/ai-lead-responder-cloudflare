import { isSet } from "./notify";
import type { AppEnv, ClientConfig, LeadRow } from "./types";

/** full = owner (token), public = demo visitor (contact details masked), null = no access */
export type Access = "full" | "public" | null;

export function access(request: Request, env: AppEnv, client: ClientConfig): Access {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (isSet(env.DASHBOARD_TOKEN) && token && sameString(token, env.DASHBOARD_TOKEN)) return "full";
  return client.delivery.public_demo ? "public" : null;
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** What a demo visitor may see: no full names, emails, phone numbers or street addresses. */
export function maskLead(lead: LeadRow): LeadRow {
  // Columns can be NULL in the database even though new leads always store strings.
  const [first = "", last = ""] = (lead.name ?? "").trim().split(/\s+/);
  const [user = "", domain = ""] = (lead.email ?? "").split("@");
  const digits = (lead.phone ?? "").replace(/\D/g, "");
  const town = (lead.address ?? "").split(",").pop()?.trim() ?? "";
  return {
    ...lead,
    name: last ? `${first} ${last[0]}.` : first,
    email: domain ? `${user.slice(0, 1)}•••@${domain}` : "",
    phone: digits.length >= 4 ? `•••-${digits.slice(-4)}` : "",
    address: /\d/.test(town) ? "•••" : town,
    error: null,
  };
}
