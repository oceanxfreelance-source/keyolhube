"use client";
import { ActionForm, SubmitButton, type ActionResult } from "@/ui/forms";
import { Field } from "@/ui/core";

export function PlanForm({ action, plan, features }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; plan: { id: string; name: string; maxUsers: number | null; active: boolean; features: string[] }; features: { key: string; label: string; allowed: boolean }[] }) {
  return (
    <ActionForm action={action} render={() => (
      <div className="space-y-4">
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Name" htmlFor={`pn-${plan.id}`}><input id={`pn-${plan.id}`} name="name" className="input" defaultValue={plan.name} /></Field>
          <Field label="Maximum users" hint="Empty = unlimited" htmlFor={`pu-${plan.id}`}><input id={`pu-${plan.id}`} name="maxUsers" type="number" min={1} className="input" defaultValue={plan.maxUsers ?? ""} /></Field>
          <label className="flex items-center gap-2 text-[13px] mt-6"><input type="checkbox" name="active" defaultChecked={plan.active} /> Available for new organisations</label>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5">
          {features.map((f) => (
            <label key={f.key} className={`flex items-center gap-2 text-[13px] ${f.allowed ? "" : "opacity-40"}`}>
              <input type="checkbox" name="features" value={f.key} defaultChecked={plan.features.includes(f.key)} disabled={!f.allowed} />{f.label}
            </label>
          ))}
        </div>
        <SubmitButton>Save plan</SubmitButton>
      </div>
    )} />
  );
}
