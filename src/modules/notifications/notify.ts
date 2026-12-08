// In-app notifications, written in the same transaction as the event they describe.
import { inArray } from "drizzle-orm";
import { schema, type Tx } from "@/db";

export async function notifyMembers(tx: Tx, orgId: string, memberIds: string[], n: { type: string; title: string; body?: string; link?: string }) {
  if (!memberIds.length) return;
  const users = await tx.select({ userId: schema.organisationMembers.userId }).from(schema.organisationMembers).where(inArray(schema.organisationMembers.id, [...new Set(memberIds)]));
  await notifyUsers(tx, orgId, users.map((u) => u.userId), n);
}
export async function notifyUsers(tx: Tx, orgId: string, userIds: string[], n: { type: string; title: string; body?: string; link?: string }) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  await tx.insert(schema.notifications).values(ids.map((userId) => ({ orgId, userId, type: n.type, title: n.title, body: n.body ?? null, link: n.link ?? null })));
}
