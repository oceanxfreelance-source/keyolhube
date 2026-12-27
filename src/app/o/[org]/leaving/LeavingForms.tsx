"use client";
import { useState } from "react";
import { Plus, Send } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/ui/forms";
import { cx } from "@/ui/core";
import { addTaskAction, decideResignationAction, interviewAction, resignAction, startExitAction } from "./actions";

const Err = ({ s, f }: { s: Parameters<typeof fieldError>[0]; f: string }) => fieldError(s, f) ? <span className="block text-[12px] text-danger mt-1">{fieldError(s, f)}</span> : null;

export function ResignForm({ slug, minDate, suggested }: { slug: string; minDate: string; suggested: string }) {
  const [sure, setSure] = useState(false);
  return (
    <ActionForm action={resignAction.bind(null, slug)} render={(s) => (
      <div className="space-y-3">
        <label className="block"><span className="label">Your last working day</span><input type="date" name="proposedLastDay" min={minDate} defaultValue={suggested} className="input" /><Err s={s} f="proposedLastDay" />
          <span className="hint">Check the notice period in your contract. HR confirms the final date.</span></label>
        <label className="block"><span className="label">Resignation letter</span>
          <textarea name="reason" rows={6} maxLength={2000} className="input py-2" placeholder={"Dear HR,\n\nI am writing to resign from my position as ... My last working day will be ...\n\nThank you for the opportunities ..."} /><Err s={s} f="reason" /></label>
        <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-0.5" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I understand this sends my resignation to HR and my supervisor.</label>
        <SubmitButton className={cx("btn btn-danger w-full justify-center h-11", !sure && "opacity-50 pointer-events-none")} pendingText="Sending…"><Send size={16} /> Send my resignation</SubmitButton>
      </div>)} />
  );
}

export function StartExitForm({ slug, employeeId, today }: { slug: string; employeeId: string; today: string }) {
  return (
    <ActionForm action={startExitAction.bind(null, slug, employeeId)} render={(s) => (
      <div className="space-y-3">
        <label className="block"><span className="label">Type</span><select name="kind" className="input" defaultValue="resignation">
          <option value="resignation">Resignation (given on paper or by email)</option><option value="termination">Termination</option><option value="contract_end">End of contract</option><option value="retirement">Retirement</option></select></label>
        <label className="block"><span className="label">Last working day</span><input type="date" name="lastWorkingDay" defaultValue={today} className="input" /><Err s={s} f="lastWorkingDay" /></label>
        <label className="block"><span className="label">Reason</span><textarea name="reason" rows={2} maxLength={2000} className="input py-2" /><Err s={s} f="reason" /></label>
        <SubmitButton className="btn btn-danger w-full justify-center" pendingText="Starting…">Start leaving and clearance</SubmitButton>
      </div>)} />
  );
}

export function DecideForm({ slug, id, proposed }: { slug: string; id: string; proposed: string }) {
  const [decline, setDecline] = useState(false);
  return (
    <ActionForm action={decideResignationAction.bind(null, slug, id)} render={(s) => decline ? (
      <div className="space-y-2">
        <input type="hidden" name="decision" value="decline" />
        <label className="block"><span className="label">Why is it not accepted?</span><input name="note" className="input" maxLength={500} /><Err s={s} f="note" /></label>
        <div className="flex gap-2"><SubmitButton className="btn btn-danger btn-sm">Decline</SubmitButton><button type="button" className="btn btn-sm" onClick={() => setDecline(false)}>Back</button></div>
      </div>) : (
      <div className="grid sm:grid-cols-[1fr_1.4fr_auto_auto] gap-2 items-end">
        <input type="hidden" name="decision" value="accept" />
        <label><span className="label">Agreed last working day</span><input type="date" name="lastWorkingDay" defaultValue={proposed} className="input" /><Err s={s} f="lastWorkingDay" /></label>
        <label><span className="label">Note <span className="font-normal text-ink-3">(optional)</span></span><input name="note" className="input" maxLength={500} placeholder="e.g. Thank you for your service" /></label>
        <SubmitButton className="btn btn-primary">Accept</SubmitButton><button type="button" className="btn" onClick={() => setDecline(true)}>Decline</button>
      </div>)} />
  );
}

export function AddTaskForm({ slug, exitId }: { slug: string; exitId: string }) {
  return (
    <ActionForm action={addTaskAction.bind(null, slug, exitId)} resetOnSuccess render={(s) => (
      <div className="flex gap-2 items-start">
        <input type="hidden" name="area" value="property" />
        <div className="flex-1"><input name="title" className="input" maxLength={120} placeholder="Add an item to return, e.g. Laptop, Uniform, Phone" aria-label="Item" /><Err s={s} f="title" /></div>
        <SubmitButton className="btn"><Plus size={15} /> Add</SubmitButton>
      </div>)} />
  );
}

const REASONS = ["Better pay or benefits", "Career growth", "Studies", "Moving island or abroad", "Family or personal", "Health", "Workload or hours", "Management or team", "Other"];
const Choice = ({ name, label }: { name: string; label: string }) => (
  <fieldset><legend className="label">{label}</legend><div className="flex gap-2">{[["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"]].map(([v, l]) => (
    <label key={v} className="flex-1"><input type="radio" name={name} value={v} className="peer sr-only" /><span className="press block text-center rounded-xl border border-line py-2 text-[13.5px] peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:text-accent peer-checked:font-medium cursor-pointer">{l}</span></label>))}</div></fieldset>);

export function InterviewForm({ slug, id }: { slug: string; id: string }) {
  return (
    <ActionForm action={interviewAction.bind(null, slug, id)} render={(s) => (
      <div className="space-y-4">
        <label className="block"><span className="label">Main reason for leaving</span><select name="reason" className="input" defaultValue=""><option value="" disabled>Choose…</option>{REASONS.map((r) => <option key={r}>{r}</option>)}</select><Err s={s} f="reason" /></label>
        <label className="block"><span className="label">What did you like about working here?</span><textarea name="liked" rows={2} maxLength={1000} className="input py-2" /></label>
        <label className="block"><span className="label">What could we do better?</span><textarea name="improve" rows={2} maxLength={1000} className="input py-2" /></label>
        <Choice name="recommend" label="Would you recommend working here to a friend?" /><Err s={s} f="recommend" />
        <Choice name="returnLater" label="Would you come back to work here in future?" /><Err s={s} f="returnLater" />
        <p className="text-[12px] text-ink-3">Only HR sees your answers.</p>
        <SubmitButton className="btn btn-primary w-full justify-center h-11" pendingText="Sending…"><Send size={16} /> Send to HR</SubmitButton>
      </div>)} />
  );
}
