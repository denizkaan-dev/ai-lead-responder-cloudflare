import type { LeadRow, LeadStatus } from "./types";

const COLUMNS = new Set([
  "id", "client", "status", "attempts", "attempt_at", "received_at", "classified_at", "replied_at", "alerted_at",
  "name", "email", "phone", "address", "message", "source",
  "category", "urgency", "problem", "summary", "language", "reply_subject", "reply_text",
  "reply_status", "alert_status", "error",
]);

type Fields = Partial<LeadRow>;

function columns(fields: Fields): string[] {
  return Object.keys(fields).filter((key) => COLUMNS.has(key));
}

const value = (fields: Fields, key: string) => (fields as Record<string, unknown>)[key] ?? null;

export async function insertLead(db: D1Database, fields: Fields): Promise<void> {
  const keys = columns(fields);
  await db
    .prepare(`INSERT INTO leads (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
    .bind(...keys.map((k) => value(fields, k)))
    .run();
}

export async function updateLead(db: D1Database, id: string, fields: Fields): Promise<void> {
  const keys = columns(fields).filter((k) => k !== "id");
  if (keys.length === 0) return;
  await db
    .prepare(`UPDATE leads SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
    .bind(...keys.map((k) => value(fields, k)), id)
    .run();
}

/** Atomically move a lead from one status to another. False if someone else got there first. */
export async function claimLead(db: D1Database, id: string, from: LeadStatus, to: LeadStatus): Promise<boolean> {
  const result = await db.prepare("UPDATE leads SET status = ? WHERE id = ? AND status = ?").bind(to, id, from).run();
  return result.meta.changes === 1;
}

/** received -> processing, counting the attempt. False if the lead is already being handled. */
export async function startProcessing(db: D1Database, id: string, now: number): Promise<boolean> {
  const result = await db
    .prepare("UPDATE leads SET status = 'processing', attempts = attempts + 1, attempt_at = ? WHERE id = ? AND status = 'received'")
    .bind(now, id)
    .run();
  return result.meta.changes === 1;
}

export function getLead(db: D1Database, id: string): Promise<LeadRow | null> {
  return db.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first<LeadRow>();
}

export async function listLeads(db: D1Database, client: string, limit = 50): Promise<LeadRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM leads WHERE client = ? ORDER BY received_at DESC LIMIT ?")
    .bind(client, limit)
    .all<LeadRow>();
  return results;
}

export async function countRepliesSince(db: D1Database, client: string, since: number): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM leads WHERE client = ? AND replied_at >= ?")
    .bind(client, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Leads that should have finished by now: never started, or a run that died
 * (a Worker's background work is cut off after 30 seconds, so 90 means dead).
 */
export async function stuckLeads(db: D1Database, now: number): Promise<LeadRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM leads
       WHERE (status = 'received' AND received_at < ?)
          OR (status = 'processing' AND (attempt_at IS NULL OR attempt_at < ?))
       LIMIT 20`,
    )
    .bind(now - 60_000, now - 90_000)
    .all<LeadRow>();
  return results;
}
