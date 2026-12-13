"use client";
// Quote, invoice and credit note editor. Totals here are a preview; the server recalculates
// every line with exact decimals and stores those figures.
import { useActionState, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Big from "big.js";
import { Field } from "@/ui/core";
import { FormMessage, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";
import type { SalesDocValue, SalesLineValue } from "@/modules/sales/service";

type Opt = { id: string; code: string; name: string };
type Product = Opt & { unit: string; unitPrice: string; taxRateId: string | null; description: string | null };
type Rate = { id: string; name: string; rate: string; isDefault: boolean };

const num = (s: string) => { try { return new Big((s || "0").replace(/,/g, "")); } catch { return null; } };
function calc(l: SalesLineValue, rates: Rate[]) {
  const q = num(l.quantity), p = num(l.unitPrice), d = num(l.discountPct || "0");
  if (!q || !p || !d) return null;
  const gross = q.times(p);
  const net = gross.minus(gross.times(d).div(100)).round(2, Big.roundHalfUp);
  const r = rates.find((x) => x.id === l.taxRateId);
  const tax = net.times(new Big(r?.rate ?? "0")).div(100).round(2, Big.roundHalfUp);
  return { net, tax };
}
const f = (b: Big) => Number(b.toFixed(2)).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function SalesForm({ action, initial, kind, customers, products, rates, gstRegistered, currency, submit, lockCustomer }: {
  action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; initial: SalesDocValue; kind: "quote" | "invoice" | "credit_note";
  customers: Opt[]; products: Product[]; rates: Rate[]; gstRegistered: boolean; currency: string; submit: string; lockCustomer?: boolean;
}) {
  const [v, setV] = useState(initial);
  const [state, formAction] = useActionState(action, null);
  const usable = gstRegistered ? rates : rates.filter((r) => new Big(r.rate).eq(0));
  const defaultRate = gstRegistered ? (rates.find((r) => r.isDefault)?.id ?? "") : "";
  const blank = (): SalesLineValue => ({ productId: "", description: "", quantity: "1", unit: "each", unitPrice: "", discountPct: "", taxRateId: defaultRate });
  const totals = useMemo(() => {
    let net = new Big(0), tax = new Big(0); let bad = false;
    for (const l of v.lines) { const c = calc(l, rates); if (!c) { bad = true; continue; } net = net.plus(c.net); tax = tax.plus(c.tax); }
    return { net, tax, bad };
  }, [v.lines, rates]);
  const set = (k: keyof SalesDocValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const setLine = (n: number, patch: Partial<SalesLineValue>) => setV({ ...v, lines: v.lines.map((l, j) => (j === n ? { ...l, ...patch } : l)) });
  const pick = (n: number, id: string) => {
    const p = products.find((x) => x.id === id);
    if (!p) return setLine(n, { productId: "" });
    const rate = p.taxRateId && usable.some((r) => r.id === p.taxRateId) ? p.taxRateId : defaultRate;
    setLine(n, { productId: p.id, description: p.description ? `${p.name} — ${p.description}` : p.name, unit: p.unit, unitPrice: p.unitPrice, taxRateId: rate });
  };
  return (
    <form action={formAction} noValidate className="space-y-5">
      <input type="hidden" name="payload" value={JSON.stringify(v)} />
      <div className="grid sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2"><Field label="Customer" htmlFor="sd-customer" error={fieldError(state, "customerId")}>
          <select id="sd-customer" className="input" value={v.customerId} onChange={set("customerId")} disabled={lockCustomer}>
            <option value="">Choose…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
          </select></Field></div>
        <Field label={kind === "quote" ? "Quote date" : kind === "credit_note" ? "Credit note date" : "Invoice date"} htmlFor="sd-date" error={fieldError(state, "issueDate")}><input id="sd-date" type="date" className="input" value={v.issueDate} onChange={set("issueDate")} /></Field>
        {kind === "invoice" && <Field label="Due date" htmlFor="sd-due" hint="Blank = customer's payment terms" error={fieldError(state, "dueDate")}><input id="sd-due" type="date" className="input" value={v.dueDate} onChange={set("dueDate")} /></Field>}
        {kind === "quote" && <Field label="Valid until" htmlFor="sd-valid" hint="Blank = 30 days" error={fieldError(state, "validUntil")}><input id="sd-valid" type="date" className="input" value={v.validUntil} onChange={set("validUntil")} /></Field>}
        <div className="sm:col-span-2"><Field label={kind === "credit_note" ? "Reason / original invoice" : "Customer reference (their PO no.)"} htmlFor="sd-ref"><input id="sd-ref" className="input" value={v.reference} onChange={set("reference")} /></Field></div>
      </div>
      {!gstRegistered && <p className="hint">You are not GST registered, so only zero-rated or exempt lines are possible. Register in Settings → Tax to charge GST.</p>}
      <div className="overflow-x-auto"><table className="table">
        <thead><tr><th className="min-w-[260px]">Item</th><th className="w-24">Qty</th><th className="w-20">Unit</th><th className="w-32 text-right">Price</th><th className="w-20 text-right">Disc %</th><th className="w-40">Tax</th><th className="w-32 text-right">Amount</th><th className="w-10" /></tr></thead>
        <tbody>{v.lines.map((l, n) => { const c = calc(l, rates); return (
          <tr key={n} className="align-top">
            <td className="space-y-1.5">
              {products.length > 0 && <select aria-label={`Line ${n + 1} product`} className="input" value={l.productId} onChange={(e) => pick(n, e.target.value)}><option value="">Custom line…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
              <input aria-label={`Line ${n + 1} description`} className="input" placeholder="Description" value={l.description} onChange={(e) => setLine(n, { description: e.target.value })} />
            </td>
            <td><input aria-label={`Line ${n + 1} quantity`} inputMode="decimal" className="input num text-right" value={l.quantity} onChange={(e) => setLine(n, { quantity: e.target.value })} /></td>
            <td><input aria-label={`Line ${n + 1} unit`} className="input" value={l.unit} onChange={(e) => setLine(n, { unit: e.target.value })} /></td>
            <td><input aria-label={`Line ${n + 1} price`} inputMode="decimal" className="input num text-right" value={l.unitPrice} onChange={(e) => setLine(n, { unitPrice: e.target.value })} /></td>
            <td><input aria-label={`Line ${n + 1} discount`} inputMode="decimal" className="input num text-right" value={l.discountPct} placeholder="0" onChange={(e) => setLine(n, { discountPct: e.target.value })} /></td>
            <td><select aria-label={`Line ${n + 1} tax`} className="input" value={l.taxRateId} onChange={(e) => setLine(n, { taxRateId: e.target.value })}><option value="">No tax</option>{usable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
            <td className="text-right num pt-3">{c ? <>{f(c.net)}{c.tax.gt(0) && <div className="text-[11.5px] text-ink-3">+ tax {f(c.tax)}</div>}</> : <span className="text-danger">check</span>}</td>
            <td>{v.lines.length > 1 && <button type="button" className="btn btn-sm btn-ghost" aria-label={`Remove line ${n + 1}`} onClick={() => setV({ ...v, lines: v.lines.filter((_, j) => j !== n) })}><Trash2 size={14} /></button>}</td>
          </tr>); })}</tbody>
        <tfoot>
          <tr><td colSpan={6} className="text-right">Subtotal</td><td className="text-right num">{f(totals.net)}</td><td /></tr>
          <tr><td colSpan={6} className="text-right">Tax</td><td className="text-right num">{f(totals.tax)}</td><td /></tr>
          <tr><td colSpan={6} className="text-right font-semibold">Total ({currency})</td><td className="text-right num font-semibold">{f(totals.net.plus(totals.tax))}</td><td /></tr>
        </tfoot>
      </table></div>
      <button type="button" className="btn btn-sm" onClick={() => setV({ ...v, lines: [...v.lines, blank()] })}><Plus size={14} /> Add line</button>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Notes printed on the document" htmlFor="sd-notes"><textarea id="sd-notes" rows={3} className="input" value={v.notes} onChange={set("notes")} placeholder="e.g. Bank: BML 7730000123456, account name …" /></Field>
        <Field label="Internal notes (not printed)" htmlFor="sd-inotes"><textarea id="sd-inotes" rows={3} className="input" value={v.internalNotes} onChange={set("internalNotes")} /></Field>
      </div>
      <div className="flex items-center gap-3"><SubmitButton>{submit}</SubmitButton>{totals.bad && <span className="hint">Some lines need a valid quantity or price.</span>}</div>
      <FormMessage state={state} />
    </form>
  );
}
