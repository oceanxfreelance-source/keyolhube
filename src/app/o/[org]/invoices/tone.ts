import type { InvoiceStatus } from "@/db/schema";
export function invoiceTone(s: InvoiceStatus) {
  return ({ received: "pending", approved: "approved", partially_paid: "pending", paid: "approved", rejected: "rejected", cancelled: "cancelled" } as const)[s];
}
