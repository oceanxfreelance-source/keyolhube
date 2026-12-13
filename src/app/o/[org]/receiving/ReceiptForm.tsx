"use client";
import { useActionState, useState } from "react";
import { Field } from "@/ui/core";
import { FormMessage, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";

type Row = { poLineId: string | null; requestItemId: string | null; description: string; unit: string; ordered: string; received: string; outstanding: string };
const n = (q: string) => String(Number(q));

export function ReceiptForm({ action, rows }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; rows: Row[] }) {
  const [v, setV] = useState({ receivedOn: new Date().toISOString().slice(0, 10), deliveryNoteNo: "", notes: "", lines: rows.map((r) => ({ poLineId: r.poLineId ?? "", requestItemId: r.requestItemId ?? "", quantityReceived: "", quantityRejected: "", conditionNote: "" })) });
  const [state, formAction] = useActionState(action, null);
  const setL = (i: number, k: "quantityReceived" | "quantityRejected" | "conditionNote", val: string) => setV({ ...v, lines: v.lines.map((l, j) => (j === i ? { ...l, [k]: val } : l)) });
  return (
    <form action={formAction} noValidate className="space-y-4">
      <input type="hidden" name="payload" value={JSON.stringify(v)} />
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Received on" htmlFor="gr-date" error={fieldError(state, "receivedOn")}><input id="gr-date" type="date" className="input" value={v.receivedOn} onChange={(e) => setV({ ...v, receivedOn: e.target.value })} /></Field>
        <Field label="Delivery note number" htmlFor="gr-dn"><input id="gr-dn" className="input" value={v.deliveryNoteNo} onChange={(e) => setV({ ...v, deliveryNoteNo: e.target.value })} /></Field>
      </div>
      <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Item</th><th className="text-right">Ordered</th><th className="text-right">Already received</th><th className="text-right">Outstanding</th><th className="w-28">Received now</th><th className="w-28">Rejected</th><th>Condition / note</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}><td>{r.description}</td><td className="text-right num">{n(r.ordered)} {r.unit}</td><td className="text-right num">{n(r.received)}</td><td className="text-right num font-medium">{n(r.outstanding)}</td>
            <td><input aria-label={`Received now: ${r.description}`} inputMode="decimal" className="input num text-right" value={v.lines[i]!.quantityReceived} disabled={Number(r.outstanding) <= 0} onChange={(e) => setL(i, "quantityReceived", e.target.value)} /></td>
            <td><input aria-label={`Rejected: ${r.description}`} inputMode="decimal" className="input num text-right" value={v.lines[i]!.quantityRejected} onChange={(e) => setL(i, "quantityRejected", e.target.value)} /></td>
            <td><input aria-label={`Condition: ${r.description}`} className="input" value={v.lines[i]!.conditionNote} onChange={(e) => setL(i, "conditionNote", e.target.value)} /></td></tr>))}</tbody>
      </table></div>
      <Field label="Notes" htmlFor="gr-notes"><textarea id="gr-notes" rows={2} className="input" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      <p className="text-[12.5px] text-ink-3">Receipts cannot be edited afterwards. Count carefully; partial deliveries are fine.</p>
      <SubmitButton>Record goods received</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
