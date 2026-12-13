// Recognising spending against a purchase request's commitment (invoices, council VIYA payments).
import { eq } from "drizzle-orm";
import { schema, type Tx } from "@/db";
import { m, sub } from "@/lib/money";
import type { OrgContext } from "@/modules/access/context";
import { recognise } from "./engine";
import { postLedger } from "./service";

/**
 * Turn `amount` of a request's commitment into expenditure (releasing at most what is still committed),
 * optionally also recording it as paid. Returns the amount of commitment released.
 */
export async function recogniseOnRequest(tx: Tx, ctx: Pick<OrgContext, "org" | "user">, requestId: string, amount: string, src: { type: string; id: string; memo: string }, opts: { paid?: boolean } = {}) {
  const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, requestId)).for("update");
  if (!r?.budgetLineId) return "0.00";
  const entries = recognise(amount, r.committedAmount);
  const released = m(entries.find((e) => e.entryType === "commitment_release")?.amount ?? "0").abs().toFixed(2);
  await postLedger(tx, ctx, r.budgetLineId, [
    ...entries.map((e) => ({ ...e, sourceType: src.type, sourceId: src.id, memo: src.memo })),
    ...(opts.paid ? [{ entryType: "payment" as const, amount: m(amount).toFixed(2), sourceType: src.type, sourceId: src.id, memo: src.memo }] : []),
  ]);
  await tx.update(schema.purchaseRequests).set({ committedAmount: sub(r.committedAmount, released), updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
  return released;
}

/** Record a payment against expenditure that was already recognised (business invoices). */
export async function payOnRequest(tx: Tx, ctx: Pick<OrgContext, "org" | "user">, requestId: string, amount: string, src: { type: string; id: string; memo: string }) {
  const [r] = await tx.select({ line: schema.purchaseRequests.budgetLineId }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, requestId));
  if (!r?.line) return;
  await postLedger(tx, ctx, r.line, [{ entryType: "payment", amount, sourceType: src.type, sourceId: src.id, memo: src.memo }]);
}

/** Change a request's commitment to a new amount (e.g. the PO total differs from the estimate). */
export async function adjustCommitment(tx: Tx, ctx: Pick<OrgContext, "org" | "user">, requestId: string, newAmount: string, src: { type: string; id: string; memo: string }) {
  const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, requestId)).for("update");
  if (!r?.budgetLineId) return;
  const delta = sub(newAmount, r.committedAmount);
  if (m(delta).eq(0)) return;
  await postLedger(tx, ctx, r.budgetLineId, [{ entryType: m(delta).gt(0) ? "commitment" : "commitment_release", amount: delta, sourceType: src.type, sourceId: src.id, memo: src.memo }]);
  await tx.update(schema.purchaseRequests).set({ committedAmount: m(newAmount).toFixed(2), updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
}
