"use client";
import { useState } from "react";
import { Clock, HandCoins, Send } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/ui/forms";
import { cx } from "@/ui/core";
import { claimOvertimeAction, decideAdvanceAction, decideOvertimeAction, requestAdvanceAction } from "./actions";

const Err = ({ s, f }: { s: Parameters<typeof fieldError>[0]; f: string }) => fieldError(s, f) ? <span className="block text-[12px] text-danger mt-1">{fieldError(s, f)}</span> : null;
type Who = { me: { id: string; name: string } | null; team: { id: string; name: string }[] };
const WhoSelect = ({ me, team }: Who) => team.length > 0 ? <label className="block"><span className="label">For</span>
  <select name="employeeId" className="input" defaultValue={me?.id ?? team[0]!.id}>{me && <option value={me.id}>Me ({me.name})</option>}{team.map((t) => <option key={t.id} value={t.id}>{t.name} (my team)</option>)}</select></label> : null;

export function NewRequest({ slug, who, today, currency, overtime, advance }: { slug: string; who: Who; today: string; currency: string; overtime: boolean; advance: boolean }) {
  const [kind, setKind] = useState<"overtime" | "advance">(overtime ? "overtime" : "advance");
  const [amount, setAmount] = useState(""); const [months, setMonths] = useState(1);
  const each = Number(amount) > 0 ? (Math.floor((Number(amount) / months) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }) : null;
  return (
    <div className="space-y-4">
      {overtime && advance && <div role="tablist" className="grid grid-cols-2 gap-2">
        {([["overtime", "Claim overtime", Clock, "bg-warning-soft text-warning"], ["advance", "Salary advance", HandCoins, "bg-success-soft text-success"]] as const).map(([k, l, I, t]) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={cx("press flex items-center gap-2.5 rounded-2xl border p-3 text-left", kind === k ? "border-accent ring-1 ring-accent bg-accent-soft/40" : "border-line")}>
            <span className={cx("size-9 rounded-xl grid place-items-center", t)}><I size={18} /></span><span className="font-semibold text-[13.5px]">{l}</span></button>))}
      </div>}
      {kind === "overtime" ? <ActionForm key="ot" action={claimOvertimeAction.bind(null, slug)} resetOnSuccess render={(s) => (
        <div className="space-y-3">
          <WhoSelect {...who} />
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Day worked</span><input type="date" name="workDate" max={today} defaultValue={today} className="input" /><Err s={s} f="workDate" /></label>
            <label className="block"><span className="label">Extra hours</span><input name="hours" inputMode="decimal" className="input" placeholder="e.g. 2.5" /><Err s={s} f="hours" /></label>
          </div>
          <label className="block"><span className="label">What was the extra work?</span><textarea name="reason" rows={2} maxLength={500} className="input py-2" placeholder="e.g. Stayed to finish the month-end stock count" /><Err s={s} f="reason" /></label>
          <p className="text-[12px] text-ink-3">Approved hours are added to that day&apos;s attendance and paid with the month&apos;s salary. Fridays and public holidays are paid at the holiday rate.</p>
          <SubmitButton className="btn btn-primary w-full justify-center h-11" pendingText="Sending…"><Send size={16} /> Send for approval</SubmitButton>
        </div>)} />
      : <ActionForm key="adv" action={requestAdvanceAction.bind(null, slug)} resetOnSuccess render={(s) => (
        <div className="space-y-3">
          <WhoSelect {...who} />
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Amount ({currency})</span><input name="amount" inputMode="decimal" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 5000" /><Err s={s} f="amount" /></label>
            <label className="block"><span className="label">Repay over</span><select name="months" className="input" value={months} onChange={(e) => setMonths(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} month{n > 1 ? "s" : ""}</option>)}</select></label>
          </div>
          {each && <div className="rounded-xl bg-surface-2 px-3 py-2 text-[13px]">About <b className="num">{currency} {each}</b> deducted from each payslip{months > 1 ? ` for ${months} months` : ""}.</div>}
          <label className="block"><span className="label">What is it for?</span><textarea name="reason" rows={2} maxLength={500} className="input py-2" placeholder="e.g. Medical bills for my mother" /><Err s={s} f="reason" /></label>
          <SubmitButton className="btn btn-primary w-full justify-center h-11" pendingText="Sending…"><Send size={16} /> Send for approval</SubmitButton>
        </div>)} />}
    </div>
  );
}

export function DecideOvertime({ slug, id, hours }: { slug: string; id: string; hours: string }) {
  const [reject, setReject] = useState(false);
  return (
    <ActionForm action={decideOvertimeAction.bind(null, slug, id)} render={(s) => (
      <div className="flex flex-wrap items-end gap-2">
        {reject ? <>
          <input type="hidden" name="decision" value="reject" />
          <label className="flex-1 min-w-[180px]"><span className="label">Why not?</span><input name="note" className="input" maxLength={300} placeholder="e.g. Not agreed in advance" /><Err s={s} f="note" /></label>
          <SubmitButton className="btn btn-danger btn-sm">Not approved</SubmitButton><button type="button" className="btn btn-sm" onClick={() => setReject(false)}>Back</button>
        </> : <>
          <input type="hidden" name="decision" value="approve" />
          <label className="w-28"><span className="label">Hours</span><input name="approvedHours" defaultValue={String(Number(hours))} inputMode="decimal" className="input" /><Err s={s} f="approvedHours" /></label>
          <SubmitButton className="btn btn-primary btn-sm">Approve</SubmitButton><button type="button" className="btn btn-sm" onClick={() => setReject(true)}>Reject</button>
        </>}
      </div>)} />
  );
}

export function DecideAdvance({ slug, id, months, firstMonths }: { slug: string; id: string; months: number; firstMonths: { value: string; label: string }[] }) {
  const [reject, setReject] = useState(false);
  return (
    <ActionForm action={decideAdvanceAction.bind(null, slug, id)} render={(s) => (
      <div className="flex flex-wrap items-end gap-2">
        {reject ? <>
          <input type="hidden" name="decision" value="reject" />
          <label className="flex-1 min-w-[180px]"><span className="label">Why not?</span><input name="note" className="input" maxLength={300} placeholder="e.g. An earlier advance is still being repaid" /><Err s={s} f="note" /></label>
          <SubmitButton className="btn btn-danger btn-sm">Not approved</SubmitButton><button type="button" className="btn btn-sm" onClick={() => setReject(false)}>Back</button>
        </> : <>
          <input type="hidden" name="decision" value="approve" />
          <label><span className="label">Months</span><select name="months" defaultValue={months} className="input">{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label><span className="label">First repayment</span><select name="firstMonth" className="input" defaultValue={firstMonths[0]?.value}>{firstMonths.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</select><Err s={s} f="firstMonth" /></label>
          <SubmitButton className="btn btn-primary btn-sm">Approve</SubmitButton><button type="button" className="btn btn-sm" onClick={() => setReject(true)}>Reject</button>
        </>}
      </div>)} />
  );
}
