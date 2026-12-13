// Three-way match: purchase order ↔ goods received ↔ supplier invoice. Pure, unit tested.
// The result only describes facts. A discrepancy is never approved automatically: a person must
// approve it with a written reason.
import { add, cmp, m } from "@/lib/money";
import type { MatchIssue } from "@/db/schema";

export type PoLineFacts = { id: string; lineNo: number; quantity: string; unitPrice: string; receivedQty: string };
export type InvoiceLineFacts = { lineNo: number; poLineId: string | null; quantity: string; unitPrice: string };

export function threeWayMatch(input: {
  poLines: PoLineFacts[];
  invoiceLines: InvoiceLineFacts[];
  /** Quantities already invoiced per PO line on other (non-cancelled, non-rejected) invoices. */
  previouslyInvoiced: Map<string, string>;
  poTotal: string; previouslyInvoicedTotal: string; invoiceTotal: string;
}): { status: "matched" | "discrepancy"; issues: MatchIssue[] } {
  const issues: MatchIssue[] = [];
  const q = (v: string) => String(Number(v));
  const thisInvoice = new Map<string, string>();
  for (const l of input.invoiceLines) {
    if (!l.poLineId) { issues.push({ code: "unlinked", line: l.lineNo, message: `Line ${l.lineNo} is not on the purchase order.` }); continue; }
    const pl = input.poLines.find((p) => p.id === l.poLineId);
    if (!pl) { issues.push({ code: "unlinked", line: l.lineNo, message: `Line ${l.lineNo} refers to an unknown PO line.` }); continue; }
    if (cmp(l.unitPrice, pl.unitPrice) !== 0) issues.push({ code: "price", line: l.lineNo, message: `Line ${l.lineNo}: price ${l.unitPrice} differs from the PO price ${pl.unitPrice}.` });
    thisInvoice.set(pl.id, m(thisInvoice.get(pl.id) ?? "0").plus(m(l.quantity)).toFixed(3));
  }
  for (const [id, qtyNow] of thisInvoice) {
    const pl = input.poLines.find((p) => p.id === id)!;
    const cumulative = m(input.previouslyInvoiced.get(id) ?? "0").plus(m(qtyNow));
    if (cumulative.gt(m(pl.quantity))) issues.push({ code: "over_ordered", line: pl.lineNo, message: `PO line ${pl.lineNo}: ${q(cumulative.toFixed(3))} invoiced in total, but only ${q(pl.quantity)} ordered.` });
    else if (cumulative.gt(m(pl.receivedQty))) issues.push({ code: "not_received", line: pl.lineNo, message: `PO line ${pl.lineNo}: ${q(cumulative.toFixed(3))} invoiced in total, but only ${q(pl.receivedQty)} received.` });
  }
  const cumulativeTotal = add(input.previouslyInvoicedTotal, input.invoiceTotal);
  if (cmp(cumulativeTotal, input.poTotal) > 0) issues.push({ code: "over_po_total", message: `Invoiced in total ${cumulativeTotal}, more than the PO total ${m(input.poTotal).toFixed(2)}.` });
  return { status: issues.length ? "discrepancy" : "matched", issues };
}
