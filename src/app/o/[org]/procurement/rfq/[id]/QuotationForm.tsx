"use client";
import { useActionState, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Big from "big.js";
import { Field } from "@/ui/core";
import { FormMessage, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";

type Item = { requestItemId: string; description: string; quantity: string; unit: string; unitPrice: string };
const total = (i: Item) => { try { return new Big(i.quantity.replace(/,/g, "") || "0").times(new Big(i.unitPrice.replace(/,/g, "") || "0")).round(2); } catch { return null; } };

export function QuotationForm({ action, suppliers, items }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; suppliers: { value: string; label: string }[]; items: Item[] }) {
  const init = { supplierId: "", reference: "", quoteDate: new Date().toISOString().slice(0, 10), validUntil: "", deliveryDays: "", paymentTerms: "", warranty: "", notes: "", taxAmount: "", meetsRequirements: true, items };
  const [v, setV] = useState(init);
  const [state, formAction] = useActionState(async (p: ActionResult, fd: FormData) => { const r = await action(p, fd); if (r?.ok) setV(init); return r; }, null);
  const sub = useMemo(() => v.items.reduce((s, i) => s.plus(total(i) ?? 0), new Big(0)), [v.items]);
  let tax = new Big(0); try { tax = new Big(v.taxAmount.replace(/,/g, "") || "0"); } catch { /* shown as invalid by the server */ }
  const set = (k: keyof typeof init) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const setItem = (n: number, k: keyof Item, val: string) => setV({ ...v, items: v.items.map((it, j) => (j === n ? { ...it, [k]: val } : it)) });
  const f = (b: Big) => Number(b.toFixed(2)).toLocaleString("en", { minimumFractionDigits: 2 });
  const err = (n: string) => fieldError(state, n);
  return (
    <form action={formAction} noValidate className="space-y-4">
      <input type="hidden" name="payload" value={JSON.stringify(v)} />
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Supplier" htmlFor="q-sup" error={err("supplierId")}><select id="q-sup" className="input" value={v.supplierId} onChange={set("supplierId")}><option value="">Choose…</option>{suppliers.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Field>
        <Field label="Supplier's reference" htmlFor="q-ref"><input id="q-ref" className="input" value={v.reference} onChange={set("reference")} /></Field>
        <Field label="Quote date" htmlFor="q-date" error={err("quoteDate")}><input id="q-date" type="date" className="input" value={v.quoteDate} onChange={set("quoteDate")} /></Field>
        <Field label="Valid until" htmlFor="q-valid" error={err("validUntil")}><input id="q-valid" type="date" className="input" value={v.validUntil} onChange={set("validUntil")} /></Field>
        <Field label="Delivery (days)" htmlFor="q-del" error={err("deliveryDays")}><input id="q-del" inputMode="numeric" className="input num" value={v.deliveryDays} onChange={set("deliveryDays")} /></Field>
        <Field label="Payment terms" htmlFor="q-terms"><input id="q-terms" className="input" value={v.paymentTerms} onChange={set("paymentTerms")} /></Field>
        <Field label="Warranty" htmlFor="q-war"><input id="q-war" className="input" value={v.warranty} onChange={set("warranty")} /></Field>
      </div>
      <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Description</th><th className="w-24">Qty</th><th className="w-20">Unit</th><th className="w-32 text-right">Unit price</th><th className="w-32 text-right">Total</th><th className="w-10" /></tr></thead>
        <tbody>{v.items.map((it, n) => { const t = total(it); return (
          <tr key={n}><td><input aria-label={`Line ${n + 1} description`} className="input" value={it.description} onChange={(e) => setItem(n, "description", e.target.value)} /></td>
            <td><input aria-label={`Line ${n + 1} quantity`} inputMode="decimal" className="input num text-right" value={it.quantity} onChange={(e) => setItem(n, "quantity", e.target.value)} /></td>
            <td><input aria-label={`Line ${n + 1} unit`} className="input" value={it.unit} onChange={(e) => setItem(n, "unit", e.target.value)} /></td>
            <td><input aria-label={`Line ${n + 1} unit price`} inputMode="decimal" className="input num text-right" value={it.unitPrice} placeholder="0.00" onChange={(e) => setItem(n, "unitPrice", e.target.value)} /></td>
            <td className="text-right num">{t ? f(t) : <span className="text-danger">invalid</span>}</td>
            <td>{v.items.length > 1 && <button type="button" className="btn btn-sm btn-ghost" aria-label="Remove line" onClick={() => setV({ ...v, items: v.items.filter((_, j) => j !== n) })}><Trash2 size={14} /></button>}</td></tr>); })}</tbody>
        <tfoot>
          <tr><td colSpan={4} className="text-right">Subtotal</td><td className="text-right num">{f(sub)}</td><td /></tr>
          <tr><td colSpan={4} className="text-right"><label htmlFor="q-tax">Tax / GST</label></td><td><input id="q-tax" inputMode="decimal" className="input num text-right" value={v.taxAmount} placeholder="0.00" onChange={set("taxAmount")} /></td><td /></tr>
          <tr><td colSpan={4} className="text-right font-semibold">Total</td><td className="text-right num font-semibold">{f(sub.plus(tax))}</td><td /></tr>
        </tfoot>
      </table></div>
      <button type="button" className="btn btn-sm" onClick={() => setV({ ...v, items: [...v.items, { requestItemId: "", description: "", quantity: "1", unit: "each", unitPrice: "" }] })}><Plus size={14} /> Add line</button>
      <Field label="Notes" htmlFor="q-notes"><textarea id="q-notes" rows={2} className="input" value={v.notes} onChange={set("notes")} /></Field>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={v.meetsRequirements} onChange={(e) => setV({ ...v, meetsRequirements: e.target.checked })} /> Meets the requirements (specification, quantity, documents)</label>
      <SubmitButton>Record quotation</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
