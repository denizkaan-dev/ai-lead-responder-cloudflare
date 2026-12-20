import { access, maskLead } from "./api";
import { CLIENTS } from "./clients";
import { insertLead, listLeads } from "./db";
import { HONEYPOT, readForm, toLead } from "./form";
import { approveLead, processLead, rescueStuckLeads } from "./pipeline";
import type { AppEnv } from "./types";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...CORS } });

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    const leadRoute = pathname.match(/^\/lead\/([a-z0-9-]+)\/?$/);
    if (leadRoute && request.method === "POST") return intake(request, env, ctx, leadRoute[1], url.origin);

    if (pathname === "/api/leads" && request.method === "GET") {
      const client = CLIENTS[url.searchParams.get("client") ?? ""];
      if (!client) return json({ error: "Unknown client" }, 404);
      const mode = access(request, env, client);
      if (!mode) return json({ error: "Unauthorized" }, 401);
      const leads = await listLeads(env.DB, client.slug);
      return json({
        client: { slug: client.slug, company_name: client.business.company_name, safe_mode: client.delivery.safe_mode },
        access: mode,
        now: Date.now(),
        leads: mode === "full" ? leads : leads.map(maskLead),
      });
    }

    const approveRoute = pathname.match(/^\/api\/leads\/([0-9a-f-]{36})\/approve$/);
    if (approveRoute && request.method === "POST") {
      const client = CLIENTS[url.searchParams.get("client") ?? ""];
      if (!client || access(request, env, client) !== "full") return json({ error: "Unauthorized" }, 401);
      const result = await approveLead(env, approveRoute[1]);
      return json(result, result.ok ? 200 : 409);
    }

    if (pathname === "/") return Response.redirect(`${url.origin}/demo/`, 302);
    return json({ error: "Not found" }, 404);
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    await rescueStuckLeads(env, ctx);
  },
} satisfies ExportedHandler<AppEnv>;

/** A contact form posted a lead: save it, answer the form right away, process in the background. */
async function intake(request: Request, env: AppEnv, ctx: ExecutionContext, slug: string, origin: string) {
  const client = CLIENTS[slug];
  if (!client) return json({ error: "Unknown client" }, 404);

  const fields = await readForm(request);
  const lead = toLead(fields);
  if (!lead.message && !lead.email && !lead.phone) return json({ error: "Empty form" }, 400);

  const id = crypto.randomUUID();
  const now = Date.now();
  const isBot = Boolean(fields[HONEYPOT]?.trim());
  await insertLead(env.DB, {
    id,
    client: slug,
    ...lead,
    received_at: now,
    attempts: 0,
    ...(isBot
      ? { status: "spam", category: "spam", urgency: 1, classified_at: now, summary: "Bot trap field was filled in", reply_status: "not sent (spam)" }
      : { status: "received" }),
  });
  if (!isBot) ctx.waitUntil(processLead(env, id, origin));

  // A plain HTML form (no JavaScript) gets a simple thank-you page instead of JSON.
  if ((request.headers.get("accept") ?? "").includes("text/html")) {
    const company = client.business.company_name.replace(/[<>&]/g, "");
    return new Response(
      `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Thanks</title>` +
        `<body style="font:18px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem">` +
        `<h1>Thanks, we've got it.</h1><p>${company} will reply by email within a minute.</p>`,
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
  return json({ ok: true, id }, 202);
}
