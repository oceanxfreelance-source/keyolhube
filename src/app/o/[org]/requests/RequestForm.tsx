"use client";
// Purchase request editor with item lines. Totals shown here are a preview; the server recomputes them.
import { useActionState, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Big from "big.js";
import { Field } from "@/ui/core";
import { FormMessage, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";

type Opt = { value: string; label: string };
type Item = { description: string; quantity: string; unit: string; unitPrice: string };
export type RequestFormValue = { title: string; description: string; departmentId: string; activityCodeId: string; projectId: string; category: string; priority: string; requiredDate: string; justification: string; notes: string; items: Item[] };

function lineTotal(i: Item) { try { return new Big(i.quantity.replace(/,/g, "") || "0").times(new Big(i.unitPrice.replace(/,/g, "") || "0")).round(2); } catch { return null; } }

export function RequestForm({ action, initial, currency, departments, codes, projects, budgetsOn, canSubmit = true, approvalsRequired = true }: {
  action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; initial: RequestFormValue; currency: string; departments: Opt[]; codes: Opt[]; projects: Opt[]; budgetsOn: boolean; canSubmit?: boolean; approvalsRequired?: boolean;
}) {
  const [v, setV] = useState<RequestFormValue>(initial);
  const [state, formAction] = useActionState(action, null);
  const set = (k: keyof RequestFormValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const setItem = (i: number, k: keyof Item, val: string) => setV({ ...v, items: v.items.map((it, j) => (j === i ? { ...it, [k]: val } : it)) });
  const total = useMemo(() => v.items.reduce((s, i) => { const t = lineTotal(i); return t ? s.plus(t) : s; }, new Big(0)), [v.items]);
  const err = (n: string) => fieldError(state, n);
  const fmt = (b: Big) => Number(b.toFixed(2)).toLocaleString("en", { minimumFractionDigits: 2 });
  return (
    <form action={formAction} noValidate className="space-y-6">
      <input type="hidden" name="payload" value={JSON.stringify(v)} />
      <div className="card p-5 grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Title" htmlFor="rq-title" error={err("title")}><input id="rq-title" className="input" value={v.title} onChange={set("title")} maxLength={200} /></Field></div>
        <Field label="Department" htmlFor="rq-dept" error={err("departmentId")}><select id="rq-dept" className="input" value={v.departmentId} onChange={set("departmentId")}><option value="">My department</option>{departments.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
        <Field label="Activity code" htmlFor="rq-code" error={err("activityCodeId")} hint={budgetsOn ? "Used to check the budget" : undefined}><select id="rq-code" className="input" value={v.activityCodeId} onChange={set("activityCodeId")}><option value="">Choose…</option>{codes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
        {projects.length > 0 && <Field label="Project" htmlFor="rq-proj"><select id="rq-proj" className="input" value={v.projectId} onChange={set("projectId")}><option value="">None</option>{projects.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>}
        <Field label="Category" htmlFor="rq-cat" error={err("category")}><input id="rq-cat" className="input" value={v.category} onChange={set("category")} placeholder="e.g. Office supplies" /></Field>
        <Field label="Priority" htmlFor="rq-pri"><select id="rq-pri" className="input" value={v.priority} onChange={set("priority")}>{["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{p[0]!.toUpperCase() + p.slice(1)}</option>)}</select></Field>
        <Field label="Needed by" htmlFor="rq-date" error={err("requiredDate")}><input id="rq-date" type="date" className="input" value={v.requiredDate} onChange={set("requiredDate")} /></Field>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="rq-desc"><textarea id="rq-desc" rows={2} className="input" value={v.description} onChange={set("description")} /></Field></div>
        <div className="sm:col-span-2"><Field label="Justification" htmlFor="rq-just" hint="Why is this purchase needed?"><textarea id="rq-just" rows={2} className="input" value={v.justification} onChange={set("justification")} /></Field></div>
      </div>
      <div className="card">
        <div className="px-5 py-3 border-b border-line flex items-center justify-between"><h2 className="font-semibold">Items</h2>{err("items") && <span className="text-danger text-[13px]">{err("items")}</span>}</div>
        <div className="overflow-x-auto"><table className="table">
          <thead><tr><th className="w-8">#</th><th>Description</th><th className="w-24">Qty</th><th className="w-24">Unit</th><th className="w-36 text-right">Unit price</th><th className="w-36 text-right">Total</th><th className="w-10" /></tr></thead>
          <tbody>{v.items.map((it, i) => { const t = lineTotal(it); return (
            <tr key={i}>
              <td className="text-ink-3">{i + 1}</td>
              <td><input aria-label={`Item ${i + 1} description`} className="input" value={it.description} onChange={(e) => setItem(i, "description", e.target.value)} /></td>
              <td><input aria-label={`Item ${i + 1} quantity`} inputMode="decimal" className="input num text-right" value={it.quantity} onChange={(e) => setItem(i, "quantity", e.target.value)} /></td>
              <td><input aria-label={`Item ${i + 1} unit`} className="input" value={it.unit} onChange={(e) => setItem(i, "unit", e.target.value)} /></td>
              <td><input aria-label={`Item ${i + 1} unit price`} inputMode="decimal" className="input num text-right" value={it.unitPrice} onChange={(e) => setItem(i, "unitPrice", e.target.value)} placeholder="0.00" /></td>
              <td className="text-right num">{t ? fmt(t) : <span className="text-danger">invalid</span>}</td>
              <td>{v.items.length > 1 && <button type="button" className="btn btn-sm btn-ghost" aria-label={`Remove item ${i + 1}`} onClick={() => setV({ ...v, items: v.items.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>}</td>
            </tr>); })}</tbody>
          <tfoot><tr><td colSpan={5} className="text-right font-semibold">Estimated total ({currency})</td><td className="text-right num font-semibold">{fmt(total)}</td><td /></tr></tfoot>
        </table></div>
        <div className="px-5 py-3"><button type="button" className="btn btn-sm" onClick={() => setV({ ...v, items: [...v.items, { description: "", quantity: "1", unit: "each", unitPrice: "" }] })}><Plus size={14} /> Add item</button></div>
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton className="btn" pendingText="Saving…"><span>Save draft</span></SubmitButton>
        {canSubmit && <button type="submit" name="intent" value="submit" className="btn btn-primary">{approvalsRequired ? "Save and submit for approval" : "Save and approve"}</button>}
      </div>
      <FormMessage state={state} />
    </form>
  );
}
