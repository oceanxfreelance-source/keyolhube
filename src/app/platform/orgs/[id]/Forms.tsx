"use client";
import { ActionForm, fieldError, SubmitButton, type ActionResult } from "@/ui/forms";
import { Field } from "@/ui/core";

type A = (p: ActionResult, fd: FormData) => Promise<ActionResult>;

export function StatusForm({ action, suspend }: { action: A; suspend: boolean }) {
  return (
    <ActionForm action={action} render={() => (
      <div className="space-y-3">
        <Field label="Reason (recorded in both audit logs)" htmlFor="st-reason"><input id="st-reason" name="reason" className="input" required minLength={5} /></Field>
        <SubmitButton className={suspend ? "btn btn-danger" : "btn btn-primary"}>{suspend ? "Suspend organisation" : "Activate organisation"}</SubmitButton>
      </div>
    )} />
  );
}

export function SubscriptionForm({ action, plans, sub }: { action: A; plans: { id: string; name: string; edition: string }[]; sub: { planId: string; status: string; currentPeriodEnd: string | null; notes: string | null } }) {
  return (
    <ActionForm action={action} render={(s) => (
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Plan" error={fieldError(s, "planId")} htmlFor="sub-plan"><select id="sub-plan" name="planId" className="input" defaultValue={sub.planId}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.edition})</option>)}</select></Field>
        <Field label="Status" htmlFor="sub-status"><select id="sub-status" name="status" className="input" defaultValue={sub.status}>{["trial", "active", "past_due", "cancelled"].map((v) => <option key={v} value={v}>{v.replace("_", " ")}</option>)}</select></Field>
        <Field label="Current period ends" htmlFor="sub-end"><input id="sub-end" name="currentPeriodEnd" type="date" className="input" defaultValue={sub.currentPeriodEnd ?? ""} /></Field>
        <Field label="Notes" htmlFor="sub-notes"><input id="sub-notes" name="notes" className="input" defaultValue={sub.notes ?? ""} /></Field>
        <div className="sm:col-span-2"><SubmitButton>Save subscription</SubmitButton><p className="hint mt-2">No payment gateway is connected; this records the commercial arrangement and controls the features.</p></div>
      </div>
    )} />
  );
}

export function OverrideForm({ action, feature, mode, allowed }: { action: A; feature: string; mode: string; allowed: boolean }) {
  return (
    <ActionForm action={action} render={() => (
      <div className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="feature" value={feature} />
        <select name="mode" className="input h-8 w-36 text-[12.5px]" defaultValue={mode} aria-label="Override">
          <option value="plan">From plan</option>{allowed && <option value="on">Force on</option>}<option value="off">Force off</option>
        </select>
        <input name="reason" className="input h-8 w-44 text-[12.5px]" placeholder="Reason" aria-label="Reason" />
        <SubmitButton className="btn btn-sm">Apply</SubmitButton>
      </div>
    )} />
  );
}

export function GrantForm({ action }: { action: A }) {
  return (
    <ActionForm action={action} resetOnSuccess render={(s) => (
      <div className="grid sm:grid-cols-[1fr_120px_auto] gap-3 items-end">
        <Field label="Reason (the customer will see this)" error={fieldError(s, "reason")} htmlFor="g-reason"><input id="g-reason" name="reason" className="input" placeholder="e.g. Ticket 1042: help configuring departments" required /></Field>
        <Field label="Hours" htmlFor="g-hours"><input id="g-hours" name="hours" type="number" min={1} max={72} defaultValue={4} className="input" /></Field>
        <SubmitButton>Open read-only access</SubmitButton>
      </div>
    )} />
  );
}
