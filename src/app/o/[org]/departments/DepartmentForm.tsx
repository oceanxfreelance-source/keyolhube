"use client";
import { ActionForm, fieldError, SubmitButton, type ActionResult } from "@/ui/forms";
import { Field } from "@/ui/core";

type Dept = { id: string; code: string; name: string; headMemberId: string | null; parentId: string | null; active: boolean };
export function DepartmentForm({ action, dept, members, departments }: {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  dept?: Dept; members: { id: string; name: string }[]; departments: { id: string; code: string; name: string }[];
}) {
  return (
    <ActionForm action={action} resetOnSuccess={!dept} render={(s) => (
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Code" hint="Short code, e.g. FIN or ADM" error={fieldError(s, "code")} htmlFor={`code-${dept?.id ?? "new"}`}>
          <input id={`code-${dept?.id ?? "new"}`} name="code" className="input uppercase" defaultValue={dept?.code} maxLength={32} required aria-invalid={!!fieldError(s, "code")} />
        </Field>
        <Field label="Name" error={fieldError(s, "name")} htmlFor={`name-${dept?.id ?? "new"}`}>
          <input id={`name-${dept?.id ?? "new"}`} name="name" className="input" defaultValue={dept?.name} maxLength={120} required aria-invalid={!!fieldError(s, "name")} />
        </Field>
        <Field label="Department head" hint="Used for department-head approvals later" htmlFor={`head-${dept?.id ?? "new"}`}>
          <select id={`head-${dept?.id ?? "new"}`} name="headMemberId" className="input" defaultValue={dept?.headMemberId ?? ""}>
            <option value="">Not set</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="Part of" htmlFor={`parent-${dept?.id ?? "new"}`}>
          <select id={`parent-${dept?.id ?? "new"}`} name="parentId" className="input" defaultValue={dept?.parentId ?? ""}>
            <option value="">None (top level)</option>
            {departments.filter((d) => d.id !== dept?.id).map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}
          </select>
        </Field>
        {dept && (
          <label className="flex items-center gap-2 text-[13px] sm:col-span-2"><input type="checkbox" name="active" defaultChecked={dept.active} /> Active</label>
        )}
        {dept && !dept.active && <input type="hidden" name="active" value="false" />}
        <div className="sm:col-span-2"><SubmitButton>{dept ? "Save changes" : "Add department"}</SubmitButton></div>
      </div>
    )} />
  );
}
