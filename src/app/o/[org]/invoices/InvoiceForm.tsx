"use client";
import { useActionState, useState } from "react";
import Big from "big.js";
import { Field } from "@/ui/core";
import { FormMessage, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";

type PoLine = { id: string; description: string; unit: string; quantity: string; unitPrice: string; receivedQty: string; invoiced: string };
const n = (q: string) => String(Number(q));
const safe = (s: string) => { try { return new Big(s || "0"); } catch { return new Big(0); } };

export function InvoiceForm({ action, poId, lines, currency }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; poId: string; lines: PoLine[]; currency: string }) {
  const [v, setV] = useState({
    poId, supplierInvoiceNo: "", invoiceDate: new Date().toISOString().slice(0, 10), dueDate: "", taxAmount: "0", notes: "",
    lines: lines.map((l) => { const left = Big(l.receivedQty).minus(l.invoiced); return { poLineId: l.id, description: l.description, quantity: left.gt(0) ? n(left.toString()) : "", unitPrice: l.unitPrice }; }),
  });
  const [state, formAction] = useActionState(action, null);
  const setL = (i: number, k: "quantity" | "unitPrice", val: string) => setV({ ...v, lines: v.lines.map((l, j) => (j === i ? { ...l, [k]: val } : l)) });
  const used = v.lines.filter((l) => l.quantity.trim() !== "");
  const subtotal = used.reduce((s, l) => s.plus(safe(l.quantity).times(safe(l.unitPrice))), new Big(0));
  const total = subtotal.plus(safe(v.taxAmount));
  return (
    <form action={formAction} noValidate className="space-y-4">
      <input type="hidden" name="payload" value={JSON.stringify({ ...v, lines: used })} />
      <div className="grid sm:grid-cols-4 gap-3">
        <Field label="Supplier's invoice number" htmlFor="inv-no" error={fieldError(state, "supplierInvoiceNo")}><input id="inv-no" className="input" value={v.supplierInvoiceNo} onChange={(e) => setV({ ...v, supplierInvoiceNo: e.target.value })} /></Field>
        <Field label="Invoice date" htmlFor="inv-date" error={fieldError(state, "invoiceDate")}><input id="inv-date" type="date" className="input" value={v.invoiceDate} onChange={(e) => setV({ ...v, invoiceDate: e.target.value })} /></Field>
        <Field label="Due date" htmlFor="inv-due" error={fieldError(state, "dueDate")}><input id="inv-due" type="date" className="input" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
        <Field label="Tax amount" htmlFor="inv-tax" error={fieldError(state, "taxAmount")}><input id="inv-tax" inputMode="decimal" className="input num" value={v.taxAmount} onChange={(e) => setV({ ...v, taxAmount: e.target.value })} /></Field>
      </div>
      <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>PO line</th><th className="text-right">Ordered</th><th className="text-right">Received</th><th className="text-right">Already invoiced</th><th className="w-28">Qty billed</th><th className="w-32">Unit price billed</th><th className="text-right">Line total</th></tr></thead>
        <tbody>{lines.map((l, i) => { const priceDiff = v.lines[i]!.unitPrice && !safe(v.lines[i]!.unitPrice).eq(l.unitPrice); return (
          <tr key={l.id}><td>{l.description}<div className="text-[12px] text-ink-3">PO price {l.unitPrice}</div></td><td className="text-right num">{n(l.quantity)} {l.unit}</td><td className="text-right num">{n(l.receivedQty)}</td><td className="text-right num">{n(l.invoiced)}</td>
            <td><input aria-label={`Quantity billed: ${l.description}`} inputMode="decimal" className="input num text-right" value={v.lines[i]!.quantity} onChange={(e) => setL(i, "quantity", e.target.value)} /></td>
            <td><input aria-label={`Unit price billed: ${l.description}`} inputMode="decimal" className={`input num text-right ${priceDiff ? "border-amber-500" : ""}`} value={v.lines[i]!.unitPrice} onChange={(e) => setL(i, "unitPrice", e.target.value)} /></td>
            <td className="text-right num">{v.lines[i]!.quantity ? safe(v.lines[i]!.quantity).times(safe(v.lines[i]!.unitPrice)).toFixed(2) : "—"}</td></tr>); })}</tbody>
        <tfoot><tr><td colSpan={6} className="text-right">Subtotal</td><td className="text-right num">{subtotal.toFixed(2)}</td></tr><tr><td colSpan={6} className="text-right font-semibold">Total</td><td className="text-right num font-semibold">{currency} {total.toFixed(2)}</td></tr></tfoot>
      </table></div>
      {fieldError(state, "lines") && <p className="text-[12.5px] text-red-600">{fieldError(state, "lines")}</p>}
      <Field label="Notes" htmlFor="inv-notes"><textarea id="inv-notes" rows={2} className="input" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      <p className="text-[12.5px] text-ink-3">Copy the figures exactly as they appear on the supplier&rsquo;s invoice. Quantities start at what has been received but not yet invoiced. The system compares them with the PO and the goods received; differences are flagged, never approved automatically.</p>
      <SubmitButton>Enter invoice</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
