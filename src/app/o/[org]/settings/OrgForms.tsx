"use client";
import { ActionForm, fieldError, SubmitButton, type ActionResult } from "@/ui/forms";
import { Field } from "@/ui/core";

type A = (p: ActionResult, fd: FormData) => Promise<ActionResult>;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const TZS = ["Indian/Maldives", "Asia/Colombo", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Kuala_Lumpur", "Europe/London", "UTC"];

export function ProfileForm({ action, org, readOnly }: { action: A; readOnly: boolean; org: { name: string; registrationNo: string | null; address: string | null; phone: string | null; email: string | null; baseCurrency: string; timeZone: string; country: string } }) {
  return (
    <ActionForm action={action} render={(s) => (
      <fieldset disabled={readOnly} className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2"><Field label="Organisation name" error={fieldError(s, "name")} htmlFor="p-name"><input id="p-name" name="name" className="input" defaultValue={org.name} required /></Field></div>
        <Field label="Registration number" htmlFor="p-reg" hint="Optional"><input id="p-reg" name="registrationNo" className="input" defaultValue={org.registrationNo ?? ""} /></Field>
        <Field label="Email" error={fieldError(s, "email")} htmlFor="p-email"><input id="p-email" name="email" type="email" className="input" defaultValue={org.email ?? ""} /></Field>
        <Field label="Phone" htmlFor="p-phone"><input id="p-phone" name="phone" className="input" defaultValue={org.phone ?? ""} /></Field>
        <Field label="Country" error={fieldError(s, "country")} hint="2-letter code, e.g. MV" htmlFor="p-country"><input id="p-country" name="country" className="input uppercase" maxLength={2} defaultValue={org.country} /></Field>
        <div className="sm:col-span-2"><Field label="Address" htmlFor="p-address"><textarea id="p-address" name="address" rows={2} className="input" defaultValue={org.address ?? ""} /></Field></div>
        <Field label="Base currency" error={fieldError(s, "baseCurrency")} hint="ISO code, e.g. MVR or USD. Amounts always show their currency." htmlFor="p-cur"><input id="p-cur" name="baseCurrency" className="input uppercase" maxLength={3} defaultValue={org.baseCurrency} /></Field>
        <Field label="Time zone" error={fieldError(s, "timeZone")} htmlFor="p-tz">
          <select id="p-tz" name="timeZone" className="input" defaultValue={org.timeZone}>{[...new Set([org.timeZone, ...TZS])].map((t) => <option key={t}>{t}</option>)}</select>
        </Field>
        {!readOnly && <div className="sm:col-span-2"><SubmitButton>Save profile</SubmitButton></div>}
      </fieldset>
    )} />
  );
}

export function FinancialForm({ action, s: st, readOnly, owner }: { action: A; readOnly: boolean; council?: boolean; owner: boolean; s: { financialYearStartMonth: number; financialYearStartDay: number; allowSelfApproval: boolean; approvalsRequired: boolean; budgetControlDefault: string; requestNumberFormat: string } }) {
  return (
    <ActionForm action={action} render={(s) => (
      <fieldset disabled={readOnly} className="grid sm:grid-cols-2 gap-4">
        <Field label="Financial year starts" htmlFor="f-month" hint="Not every organisation starts in January.">
          <div className="flex gap-2">
            <select name="financialYearStartDay" className="input w-20" defaultValue={st.financialYearStartDay} aria-label="Day">{Array.from({ length: 28 }, (_, i) => <option key={i + 1}>{i + 1}</option>)}</select>
            <select id="f-month" name="financialYearStartMonth" className="input" defaultValue={st.financialYearStartMonth}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          </div>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Payroll approval" htmlFor="f-approvals" error={fieldError(s, "approvals")}
            hint={owner ? "Recommended: a second person checks payroll before anyone is paid. Switch off only if you run payroll alone; the audit log records it." : "Only the owner can change this."}>
            <select id="f-approvals" name="approvals" className="input" defaultValue={st.approvalsRequired ? "required" : "off"} disabled={!owner}>
              <option value="required">Required: someone other than the preparer approves payroll</option>
              <option value="off">Switched off: the preparer can approve (one-person HR)</option>
            </select>
          </Field>
        </div>
        {!readOnly && <div className="sm:col-span-2"><SubmitButton>Save settings</SubmitButton></div>}
      </fieldset>
    )} />
  );
}

export function LogoForm({ action }: { action: A }) {
  return (
    <ActionForm action={action} resetOnSuccess render={() => (
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" className="text-[13px] text-ink-2 file:mr-3 file:h-9 file:px-3.5 file:rounded-md file:border file:border-solid file:border-line-strong file:bg-surface file:text-ink file:font-medium file:cursor-pointer" aria-label="Logo image" required />
        <SubmitButton className="btn" pendingText="Uploading…">Upload logo</SubmitButton>
        <p className="hint w-full">PNG, JPEG or WebP, up to 2 MB. The file type is checked from its content.</p>
      </div>
    )} />
  );
}

export function ImageUploadForm({ action, label, hint }: { action: A; label: string; hint: string }) {
  return (
    <ActionForm action={action} resetOnSuccess render={() => (
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" name="image" accept="image/png,image/jpeg" className="text-[13px] text-ink-2 file:mr-3 file:h-9 file:px-3.5 file:rounded-md file:border file:border-solid file:border-line-strong file:bg-surface file:text-ink file:font-medium file:cursor-pointer" aria-label={label} required />
        <SubmitButton className="btn" pendingText="Uploading…">{label}</SubmitButton>
        <p className="hint w-full">{hint}</p>
      </div>
    )} />
  );
}
