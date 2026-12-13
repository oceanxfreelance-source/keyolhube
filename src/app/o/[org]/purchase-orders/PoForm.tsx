"use client";
import { useActionState, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Big from "big.js";
import { Field } from "@/ui/core";
import { FormMessage, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";

type Line = { requestItemId: string; description: string; quantity: string; unit: string; unitPrice: string };
export type PoValue = { supplierId: string; deliveryDate: string; deliveryAddress: string; paymentTerms: string; terms: string; notes: string; taxAmount: string; lines: Line[] };
const lt = (l: Line) => { try { return new Big(l.quantity.replace(/,/g, "") || "0").times(new Big(l.unitPrice.replace(/,/g, "") || "0")).round(2); } catch { return null; } };

export function PoForm({ action, initial, suppliers, submit }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; initial: PoValue; suppliers: { value: string; label: string }[]; submit: string }) {
  const [v, setV] = useState(initial);
  const [state, formAction] = useActionState(action, null);
  const sub = useMemo(() => v.lines.reduce((s, l) => s.plus(lt(l) ?? 0), new Big(0)), [v.lines]);
  let tax = new Big(0); try { tax = new Big(v.taxAmount.replace(/,/g, "") || "0"); } catch { /* server validates */ }
  const set = (k: keyof PoValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const setLine = (n: number, k: keyof Line, val: string) => setV({ ...v, lines: v.lines.map((l, j) => (j === n ? { ...l, [k]: val } : l)) });
  const f = (b: Big) => Number(b.toFixed(2)).toLocaleString("en", { minimumFractionDigits: 2 });
  return (
    <form action={formAction} noValidate className="space-y-4">
      <input type="hidden" name="payload" value={JSON.stringify(v)} />
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Supplier" htmlFor="po-sup" error={fieldError(state, "supplierId")}><select id="po-sup" className="input" value={v.supplierId} onChange={set("supplierId")}><option value="">Choose…</option>{suppliers.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Field>
        <Field label="Required by" htmlFor="po-date" error={fieldError(state, "deliveryDate")}><input id="po-date" type="date" className="input" value={v.deliveryDate} onChange={set("deliveryDate")} /></Field>
        <Field label="Payment terms" htmlFor="po-terms"><input id="po-terms" className="input" value={v.paymentTerms} onChange={set("paymentTerms")} /></Field>
        <div className="sm:col-span-3"><Field label="Delivery address" htmlFor="po-addr"><textarea id="po-addr" rows={2} className="input" value={v.deliveryAddress} onChange={set("deliveryAddress")} /></Field></div>
      </div>
      <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Description</th><th className="w-24">Qty</th><th className="w-20">Unit</th><th className="w-32 text-right">Unit price</th><th className="w-32 text-right">Total</th><th className="w-10" /></tr></thead>
        <tbody>{v.lines.map((l, n) => { const t = lt(l); return (
          <tr key={n}><td><input aria-label={`PO line ${n + 1} description`} className="input" value={l.description} onChange={(e) => setLine(n, "description", e.target.value)} /></td>
            <td><input aria-label={`PO line ${n + 1} quantity`} inputMode="decimal" className="input num text-right" value={l.quantity} onChange={(e) => setLine(n, "quantity", e.target.value)} /></td>
            <td><input aria-label={`PO line ${n + 1} unit`} className="input" value={l.unit} onChange={(e) => setLine(n, "unit", e.target.value)} /></td>
            <td><input aria-label={`PO line ${n + 1} unit price`} inputMode="decimal" className="input num text-right" value={l.unitPrice} onChange={(e) => setLine(n, "unitPrice", e.target.value)} /></td>
            <td className="text-right num">{t ? f(t) : <span className="text-danger">invalid</span>}</td>
            <td>{v.lines.length > 1 && <button type="button" className="btn btn-sm btn-ghost" aria-label="Remove line" onClick={() => setV({ ...v, lines: v.lines.filter((_, j) => j !== n) })}><Trash2 size={14} /></button>}</td></tr>); })}</tbody>
        <tfoot>
          <tr><td colSpan={4} className="text-right">Subtotal</td><td className="text-right num">{f(sub)}</td><td /></tr>
          <tr><td colSpan={4} className="text-right"><label htmlFor="po-tax">Tax / GST</label></td><td><input id="po-tax" inputMode="decimal" className="input num text-right" value={v.taxAmount} onChange={set("taxAmount")} /></td><td /></tr>
          <tr><td colSpan={4} className="text-right font-semibold">Total</td><td className="text-right num font-semibold">{f(sub.plus(tax))}</td><td /></tr>
        </tfoot>
      </table></div>
      <button type="button" className="btn btn-sm" onClick={() => setV({ ...v, lines: [...v.lines, { requestItemId: "", description: "", quantity: "1", unit: "each", unitPrice: "" }] })}><Plus size={14} /> Add line</button>
      <Field label="Terms and conditions" htmlFor="po-tc"><textarea id="po-tc" rows={3} className="input" value={v.terms} onChange={set("terms")} /></Field>
      <Field label="Internal notes (not printed)" htmlFor="po-notes"><textarea id="po-notes" rows={2} className="input" value={v.notes} onChange={set("notes")} /></Field>
      <SubmitButton>{submit}</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
