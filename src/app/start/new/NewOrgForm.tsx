"use client";
import { useState } from "react";
import { Building, Building2, Landmark, UserRound } from "lucide-react";
import { ActionForm, fieldError, SubmitButton, type ActionResult } from "@/ui/forms";
import { cx, Field } from "@/ui/core";

const TYPES = [
  { v: "council", label: "Council", icon: Landmark, text: "Island and atoll councils. Works alongside VIYA: OceanX manages internal requests, budgets, approvals and tracking; official POs and payment vouchers stay in VIYA." },
  { v: "business", label: "Private company", icon: Building2, text: "Resorts, hotels, offices, construction. The complete procurement lifecycle in OceanX, including purchase orders, receiving, invoices and payments." },
  { v: "sole_trader", label: "Sole proprietorship", icon: UserRound, text: "One-person and family businesses. Everything a company gets; approvals start switched off so you are not waiting on yourself. Switch them on any time in Settings." },
  { v: "other", label: "Other organisation", icon: Building, text: "NGOs and others. Core budgets, requests and approvals; other modules are enabled for you by OceanX as needed." },
] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function NewOrgForm({ action }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult> }) {
  const [type, setType] = useState<string>("");
  return (
    <ActionForm action={action} render={(s) => (
      <div className="space-y-6">
        <fieldset>
          <legend className="label">What kind of organisation is this?</legend>
          <div className="grid gap-3 mt-1">
            {TYPES.map((t) => (
              <label key={t.v} className={cx("card p-4 flex gap-3 cursor-pointer transition-colors", type === t.v ? "border-accent ring-2 ring-accent/20" : "hover:border-line-strong")}>
                <input type="radio" name="type" value={t.v} className="sr-only" onChange={() => setType(t.v)} required />
                <t.icon size={22} className={cx("shrink-0 mt-0.5", type === t.v ? "text-accent" : "text-ink-3")} />
                <span><span className="font-semibold block">{t.label}</span><span className="text-[12.5px] text-ink-2">{t.text}</span></span>
              </label>
            ))}
          </div>
          {fieldError(s, "type") && <p className="text-[12px] text-danger mt-1">{fieldError(s, "type")}</p>}
          <p className="hint mt-2">The type decides which modules and documents you get. It can only be changed later by OceanX support.</p>
        </fieldset>
        <Field label="Organisation name" error={fieldError(s, "name")} htmlFor="o-name"><input id="o-name" name="name" className="input h-10" placeholder={type === "council" ? "e.g. Thinadhoo Council" : "e.g. Blue Lagoon Resort Pvt Ltd"} required /></Field>
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Currency" error={fieldError(s, "baseCurrency")} htmlFor="o-cur"><input id="o-cur" name="baseCurrency" className="input uppercase" defaultValue="MVR" maxLength={3} /></Field>
          <Field label="Country" htmlFor="o-cty"><input id="o-cty" name="country" className="input uppercase" defaultValue="MV" maxLength={2} /></Field>
          <Field label="Financial year starts" htmlFor="o-fy"><select id="o-fy" name="financialYearStartMonth" className="input" defaultValue="1">{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field>
        </div>
        <input type="hidden" name="timeZone" value="Indian/Maldives" />
        <SubmitButton className="btn btn-primary h-10 w-full" pendingText="Creating…">Create organisation</SubmitButton>
        <p className="hint text-center">You become the owner. You can change the time zone and other details in Settings.</p>
      </div>
    )} />
  );
}
