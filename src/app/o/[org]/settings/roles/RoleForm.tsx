"use client";
import { ActionForm, fieldError, SubmitButton, type ActionResult } from "@/ui/forms";
import { Field } from "@/ui/core";

type Perm = { key: string; description: string; available: boolean };
export function RoleForm({ action, groups, role, locked }: {
  action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; locked?: boolean;
  groups: [string, Perm[]][]; role?: { name: string; description: string | null; permissions: string[] };
}) {
  return (
    <ActionForm action={action} resetOnSuccess={!role} render={(s) => (
      <fieldset disabled={locked} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Role name" error={fieldError(s, "name")} htmlFor={`r-name-${role?.name ?? "new"}`}><input id={`r-name-${role?.name ?? "new"}`} name="name" className="input" defaultValue={role?.name} required /></Field>
          <Field label="Description" htmlFor={`r-desc-${role?.name ?? "new"}`}><input id={`r-desc-${role?.name ?? "new"}`} name="description" className="input" defaultValue={role?.description ?? ""} /></Field>
        </div>
        <div className="grid md:grid-cols-2 gap-x-6 gap-y-4">
          {groups.map(([module, perms]) => (
            <div key={module}>
              <div className="text-[11.5px] font-semibold uppercase tracking-wide text-ink-3 mb-1.5">{module}</div>
              <div className="space-y-1">
                {perms.map((p) => (
                  <label key={p.key} className={`flex items-start gap-2 text-[13px] ${p.available ? "" : "opacity-50"}`} title={p.available ? p.key : "Not included in your organisation's edition or plan"}>
                    <input type="checkbox" name="permissions" value={p.key} defaultChecked={role?.permissions.includes(p.key)} className="mt-0.5" />
                    <span>{p.description}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        {!locked && <SubmitButton>{role ? "Save role" : "Create role"}</SubmitButton>}
      </fieldset>
    )} />
  );
}
