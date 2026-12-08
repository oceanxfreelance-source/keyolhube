// Server-side audit recording. Called inside the same transaction as the change it describes:
// if the audit insert fails, the change is rolled back. The table is append-only in the database.
import type { Tx } from "@/db";
import { schema } from "@/db";

export type AuditEntry = {
  orgId: string | null;
  actorUserId: string | null;
  actorKind?: "member" | "platform_staff" | "system";
  action: string;
  subjectType: string;
  subjectId?: string | null;
  before?: unknown;
  after?: unknown;
  comment?: string | null;
  ip?: string | null;
  userAgent?: string | null;
};

export async function audit(tx: Tx, e: AuditEntry) {
  await tx.insert(schema.auditLogs).values({
    orgId: e.orgId,
    actorUserId: e.actorUserId,
    actorKind: e.actorKind ?? "member",
    action: e.action,
    subjectType: e.subjectType,
    subjectId: e.subjectId ?? null,
    before: e.before === undefined ? null : (e.before as object),
    after: e.after === undefined ? null : (e.after as object),
    comment: e.comment ?? null,
    ip: e.ip ?? null,
    userAgent: e.userAgent ?? null,
    hash: "", // computed by the database trigger (hash chain)
  });
}

/** Only the fields that changed, for compact before/after records. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { b[k] = before[k]; a[k] = after[k]; }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}
