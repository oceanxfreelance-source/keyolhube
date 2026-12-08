"use client";
import { useState, useTransition } from "react";
import { Copy, Check } from "lucide-react";
import { ActionForm, fieldError, SubmitButton, type ActionResult } from "@/ui/forms";
import { Field } from "@/ui/core";

type A = (p: ActionResult, fd: FormData) => Promise<ActionResult>;
type Role = { id: string; name: string; key: string; description: string | null };
type Dept = { id: string; code: string; name: string };

function RolePicker({ roles, selected, canOwner }: { roles: Role[]; selected: string[]; canOwner: boolean }) {
  return (
    <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
      {roles.map((r) => (
        <label key={r.id} className="flex items-start gap-2 text-[13px]" title={r.description ?? undefined}>
          <input type="checkbox" name="roleIds" value={r.id} defaultChecked={selected.includes(r.id)} disabled={r.key === "owner" && !canOwner} className="mt-0.5" />
          <span>{r.name}</span>
        </label>
      ))}
    </div>
  );
}

export function InviteForm({ action, roles, depts, canOwner }: { action: A; roles: Role[]; depts: Dept[]; canOwner: boolean }) {
  return (
    <ActionForm action={action} resetOnSuccess render={(s) => (
      <div className="space-y-4">
        <Field label="Email address" error={fieldError(s, "email")} htmlFor="inv-email"><input id="inv-email" name="email" type="email" className="input" placeholder="name@organisation.mv" required /></Field>
        <div><div className="label">Roles</div><RolePicker roles={roles} selected={roles.filter((r) => r.key === "employee").map((r) => r.id)} canOwner={canOwner} />{fieldError(s, "roleIds") && <p className="text-[12px] text-danger mt-1">{fieldError(s, "roleIds")}</p>}</div>
        <Field label="Department" htmlFor="inv-dept"><select id="inv-dept" name="departmentId" className="input"><option value="">None</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}</select></Field>
        <SubmitButton pendingText="Creating…">Create invitation</SubmitButton>
        {s?.ok && s.data?.link && <CopyLink link={s.data.link} />}
      </div>
    )} />
  );
}

export function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2 mt-2">
      <input className="input font-mono text-[12px]" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invitation link" />
      <button type="button" className="btn" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

export function MemberEditForm({ action, roles, depts, member, canOwner }: { action: A; roles: Role[]; depts: Dept[]; canOwner: boolean; member: { roleIds: string[]; departmentId: string | null; jobTitle: string | null } }) {
  return (
    <ActionForm action={action} render={(s) => (
      <div className="space-y-4 pt-3">
        <div><div className="label">Roles</div><RolePicker roles={roles} selected={member.roleIds} canOwner={canOwner} />{fieldError(s, "roleIds") && <p className="text-[12px] text-danger mt-1">{fieldError(s, "roleIds")}</p>}</div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Department" htmlFor="m-dept"><select id="m-dept" name="departmentId" className="input" defaultValue={member.departmentId ?? ""}><option value="">None</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}</select></Field>
          <Field label="Job title" htmlFor="m-title"><input id="m-title" name="jobTitle" className="input" defaultValue={member.jobTitle ?? ""} /></Field>
        </div>
        <SubmitButton>Save access</SubmitButton>
      </div>
    )} />
  );
}

export function ConfirmButton({ label, confirm, action, className = "btn btn-sm" }: { label: string; confirm: string; action: () => Promise<ActionResult>; className?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={className} disabled={pending} onClick={() => { if (window.confirm(confirm)) start(async () => { const r = await action(); setMsg(r?.ok ? null : r?.message ?? null); }); }}>{pending ? "…" : label}</button>
      {msg && <span className="text-[12px] text-danger" role="alert">{msg}</span>}
    </span>
  );
}
