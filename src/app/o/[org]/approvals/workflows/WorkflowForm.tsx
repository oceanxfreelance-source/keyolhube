"use client";
// Visual approval-workflow builder: conditions (when it applies) and ordered steps (who approves).
import { useActionState, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Field } from "@/ui/core";
import { FormMessage, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";

type Opt = { value: string; label: string };
type Step = { name: string; mode: "any" | "all"; type: "members" | "role" | "department_head" | "budget_owner"; memberIds: string[]; roleId: string };
export type WorkflowValue = { name: string; description: string; priority: string; active: boolean; minAmount: string; maxAmount: string; departmentIds: string[]; activityCodeIds: string[]; categories: string[]; priorities: string[]; budgetExceptionOnly: boolean; steps: Step[] };

function Multi({ id, label, options, value, onChange, hint }: { id: string; label: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void; hint?: string }) {
  return <Field label={label} htmlFor={id} hint={hint ?? "Leave empty for any. Ctrl/Cmd-click to pick several."}>
    <select id={id} multiple className="input h-24" value={value} onChange={(e) => onChange([...e.target.selectedOptions].map((o) => o.value))}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>;
}

export function WorkflowForm({ action, initial, members, roles, departments, codes, submit, idPrefix }: {
  action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; initial: WorkflowValue; members: Opt[]; roles: Opt[]; departments: Opt[]; codes: Opt[]; submit: string; idPrefix: string;
}) {
  const [v, setV] = useState(initial);
  const [state, formAction] = useActionState(action, null);
  const setStep = (i: number, s: Partial<Step>) => setV({ ...v, steps: v.steps.map((x, j) => (j === i ? { ...x, ...s } : x)) });
  const move = (i: number, d: -1 | 1) => { const s = [...v.steps]; const [x] = s.splice(i, 1); s.splice(i + d, 0, x!); setV({ ...v, steps: s }); };
  const p = idPrefix;
  return (
    <form action={formAction} noValidate className="space-y-5">
      <input type="hidden" name="payload" value={JSON.stringify(v)} />
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="sm:col-span-2"><Field label="Name" htmlFor={`${p}-name`} error={fieldError(state, "name")}><input id={`${p}-name`} className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field></div>
        <Field label="Order" htmlFor={`${p}-prio`} hint="Lower numbers are checked first"><input id={`${p}-prio`} className="input num" inputMode="numeric" value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })} /></Field>
      </div>
      <fieldset className="rounded-lg border border-line p-4 space-y-4"><legend className="px-1 text-[13px] font-semibold">When does this workflow apply?</legend>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Amount from (inclusive)" htmlFor={`${p}-min`} error={fieldError(state, "minAmount")}><input id={`${p}-min`} className="input num text-right" inputMode="decimal" value={v.minAmount} onChange={(e) => setV({ ...v, minAmount: e.target.value })} placeholder="Any" /></Field>
          <Field label="Amount below" htmlFor={`${p}-max`} error={fieldError(state, "maxAmount")}><input id={`${p}-max`} className="input num text-right" inputMode="decimal" value={v.maxAmount} onChange={(e) => setV({ ...v, maxAmount: e.target.value })} placeholder="Any" /></Field>
          {departments.length > 0 && <Multi id={`${p}-dep`} label="Departments" options={departments} value={v.departmentIds} onChange={(x) => setV({ ...v, departmentIds: x })} />}
          {codes.length > 0 && <Multi id={`${p}-codes`} label="Activity codes" options={codes} value={v.activityCodeIds} onChange={(x) => setV({ ...v, activityCodeIds: x })} />}
          <Field label="Categories" htmlFor={`${p}-cat`} hint="Comma separated. Empty for any."><input id={`${p}-cat`} className="input" value={v.categories.join(", ")} onChange={(e) => setV({ ...v, categories: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} /></Field>
          <Multi id={`${p}-pri`} label="Priorities" options={["low", "normal", "high", "urgent"].map((x) => ({ value: x, label: x }))} value={v.priorities} onChange={(x) => setV({ ...v, priorities: x })} />
        </div>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={v.budgetExceptionOnly} onChange={(e) => setV({ ...v, budgetExceptionOnly: e.target.checked })} /> Only for budget exceptions (requests above the available budget)</label>
      </fieldset>
      <fieldset className="rounded-lg border border-line p-4 space-y-3"><legend className="px-1 text-[13px] font-semibold">Approval steps, in order</legend>
        {v.steps.map((s, i) => (
          <div key={i} className="rounded-md bg-surface-2 p-3 grid sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-1 text-[13px] font-semibold text-ink-3 pb-2">#{i + 1}</div>
            <div className="sm:col-span-3"><Field label="Step name" htmlFor={`${p}-s${i}-n`}><input id={`${p}-s${i}-n`} className="input" value={s.name} onChange={(e) => setStep(i, { name: e.target.value })} /></Field></div>
            <div className="sm:col-span-3"><Field label="Approved by" htmlFor={`${p}-s${i}-t`}><select id={`${p}-s${i}-t`} className="input" value={s.type} onChange={(e) => setStep(i, { type: e.target.value as Step["type"] })}>
              <option value="department_head">Head of the request&rsquo;s department</option><option value="budget_owner">Owner of the budget line</option><option value="role">Anyone with a role</option><option value="members">Specific people</option></select></Field></div>
            <div className="sm:col-span-3">
              {s.type === "role" && <Field label="Role" htmlFor={`${p}-s${i}-r`}><select id={`${p}-s${i}-r`} className="input" value={s.roleId} onChange={(e) => setStep(i, { roleId: e.target.value })}><option value="">Choose…</option>{roles.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>}
              {s.type === "members" && <Field label="People" htmlFor={`${p}-s${i}-m`}><select id={`${p}-s${i}-m`} multiple className="input h-20" value={s.memberIds} onChange={(e) => setStep(i, { memberIds: [...e.target.selectedOptions].map((o) => o.value) })}>{members.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>}
              {(s.type === "role" || s.type === "members") && <Field label="If several people" htmlFor={`${p}-s${i}-mode`}><select id={`${p}-s${i}-mode`} className="input" value={s.mode} onChange={(e) => setStep(i, { mode: e.target.value as Step["mode"] })}><option value="any">Any one of them approves</option><option value="all">All of them must approve</option></select></Field>}
            </div>
            <div className="sm:col-span-2 flex gap-1 justify-end pb-1">
              <button type="button" className="btn btn-sm btn-ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move step up"><ArrowUp size={14} /></button>
              <button type="button" className="btn btn-sm btn-ghost" disabled={i === v.steps.length - 1} onClick={() => move(i, 1)} aria-label="Move step down"><ArrowDown size={14} /></button>
              <button type="button" className="btn btn-sm btn-ghost" disabled={v.steps.length === 1} onClick={() => setV({ ...v, steps: v.steps.filter((_, j) => j !== i) })} aria-label="Remove step"><Trash2 size={14} /></button>
            </div>
          </div>))}
        {v.steps.length < 8 && <button type="button" className="btn btn-sm" onClick={() => setV({ ...v, steps: [...v.steps, { name: `Step ${v.steps.length + 1}`, mode: "any", type: "role", memberIds: [], roleId: "" }] })}><Plus size={14} /> Add step</button>}
        <p className="text-[12.5px] text-ink-3">The requester is never asked to approve their own request. If nobody is left for a step, it goes to the organisation&rsquo;s owners.</p>
      </fieldset>
      <div className="flex items-center gap-4"><label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active</label><SubmitButton>{submit}</SubmitButton></div>
      <FormMessage state={state} />
    </form>
  );
}
