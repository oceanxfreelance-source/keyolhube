// Audit log viewer and export (read-only; the table cannot be changed by anyone through the app).
import { and, desc, eq, gte, ilike, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import type { OrgContext } from "@/modules/access/context";
import { requirePermission } from "@/modules/access/guards";

export type AuditFilter = { q?: string; action?: string; from?: string; to?: string; before?: number };

function where(f: AuditFilter) {
  const c: SQL[] = [];
  if (f.action) c.push(eq(schema.auditLogs.action, f.action));
  if (f.q) c.push(or(ilike(schema.users.name, `%${f.q}%`), ilike(schema.users.email, `%${f.q}%`), ilike(schema.auditLogs.action, `%${f.q}%`), ilike(schema.auditLogs.subjectType, `%${f.q}%`))!);
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) c.push(gte(schema.auditLogs.at, new Date(`${f.from}T00:00:00Z`)));
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) c.push(lte(schema.auditLogs.at, new Date(`${f.to}T23:59:59.999Z`)));
  if (f.before) c.push(lt(schema.auditLogs.seq, f.before));
  return c.length ? and(...c) : undefined;
}

export async function listAudit(ctx: OrgContext, f: AuditFilter, limit = 50) {
  requirePermission(ctx, "audit.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const rows = await tx.select({ log: schema.auditLogs, actorName: schema.users.name, actorEmail: schema.users.email })
      .from(schema.auditLogs).leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.actorUserId))
      .where(where(f)).orderBy(desc(schema.auditLogs.seq)).limit(limit + 1);
    const actions = await tx.execute(sql`select distinct action from audit_logs order by action`);
    return { rows: rows.slice(0, limit), more: rows.length > limit, actions: (actions.rows as { action: string }[]).map((r) => r.action) };
  });
}

const csvCell = (v: unknown) => {
  const s = v == null ? "" : typeof v === "string" ? v : JSON.stringify(v);
  // Neutralise spreadsheet formulas (CSV injection) and quote.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export async function exportAuditCsv(ctx: OrgContext, f: AuditFilter) {
  requirePermission(ctx, "audit.export");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const rows = await tx.select({ log: schema.auditLogs, actorName: schema.users.name, actorEmail: schema.users.email })
      .from(schema.auditLogs).leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.actorUserId))
      .where(where(f)).orderBy(desc(schema.auditLogs.seq)).limit(50000);
    const head = ["sequence", "time_utc", "actor", "actor_email", "actor_kind", "action", "record_type", "record_id", "before", "after", "comment", "ip", "hash"];
    const lines = rows.map(({ log, actorName, actorEmail }) => [log.seq, log.at.toISOString(), actorName, actorEmail, log.actorKind, log.action, log.subjectType, log.subjectId, log.before, log.after, log.comment, log.ip, log.hash].map(csvCell).join(","));
    return [head.join(","), ...lines].join("\r\n");
  });
}
