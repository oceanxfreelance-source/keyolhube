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

export function FinancialForm({ action, s: st, readOnly, council, owner }: { action: A; readOnly: boolean; council: boolean; owner: boolean; s: { financialYearStartMonth: number; financialYearStartDay: number; allowSelfApproval: boolean; approvalsRequired: boolean; budgetControlDefault: string; requestNumberFormat: string } }) {
  return (
    <ActionForm action={action} render={(s) => (
      <fieldset disabled={readOnly} className="grid sm:grid-cols-2 gap-4">
        <Field label="Financial year starts" htmlFor="f-month" hint="Not every organisation starts in January.">
          <div className="flex gap-2">
            <select name="financialYearStartDay" className="input w-20" defaultValue={st.financialYearStartDay} aria-label="Day">{Array.from({ length: 28 }, (_, i) => <option key={i + 1}>{i + 1}</option>)}</select>
            <select id="f-month" name="financialYearStartMonth" className="input" defaultValue={st.financialYearStartMonth}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          </div>
        </Field>
        <Field label="When a budget would be exceeded" htmlFor="f-ctrl" hint="Default for new budget lines; each line can override it.">
          <select id="f-ctrl" name="budgetControlDefault" className="input" defaultValue={st.budgetControlDefault}>
            <option value="warn">Warn, and require a budget-exception approval</option>
            <option value="block">Block the request (hard limit)</option>
          </select>
        </Field>
        <Field label="Purchase request numbers" error={fieldError(s, "requestNumberFormat")} htmlFor="f-num" hint="{YYYY} = year, {SEQ:4} = running number with 4 digits. Example: PR-2027-0001">
          <input id="f-num" name="requestNumberFormat" className="input" defaultValue={st.requestNumberFormat} />
        </Field>
        <Field label="Recognise spending" htmlFor="f-rec" hint={council ? "Councils: when the payment is recorded (invoices are processed in VIYA)." : "Companies: when a supplier invoice is approved."}>
          <input id="f-rec" className="input" disabled value={council ? "When payment is recorded" : "When the invoice is approved"} readOnly />
        </Field>
        {!council && (
          <div className="sm:col-span-2">
            <Field label="Approvals" htmlFor="f-approvals" error={fieldError(s, "approvals")}
              hint={owner ? "Switched off: requests, purchase orders and invoices are approved as soon as they are submitted, and the audit log records that approvals were off. Budget limits still apply." : "Only the owner can change this."}>
              <select id="f-approvals" name="approvals" className="input" defaultValue={st.approvalsRequired ? "required" : "off"} disabled={!owner}>
                <option value="required">Required: someone else approves requests, POs and invoices</option>
                <option value="off">Switched off: I decide myself (sole proprietors and small teams)</option>
              </select>
            </Field>
          </div>
        )}
        <label className="sm:col-span-2 flex items-start gap-2.5 text-[13px]">
          <input type="checkbox" name="allowSelfApproval" defaultChecked={st.allowSelfApproval} className="mt-0.5" />
          <span><span className="font-semibold">Allow people to approve their own requests</span><br /><span className="text-ink-3">Off by default. Recommended to keep off: separation of duties.</span></span>
        </label>
        {!readOnly && <div className="sm:col-span-2"><SubmitButton>Save financial settings</SubmitButton></div>}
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
