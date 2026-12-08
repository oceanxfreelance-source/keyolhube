"use client";
// A form described by data, for the many simple create/edit forms in the product.
import { ActionForm, fieldError, SubmitButton, type ActionResult } from "./forms";
import { Field } from "./core";

export type FieldDef =
  | { name: string; label: string; type?: "text" | "email" | "date" | "number" | "money"; hint?: string; defaultValue?: string | null; required?: boolean; placeholder?: string; full?: boolean; maxLength?: number }
  | { name: string; label: string; type: "textarea"; hint?: string; defaultValue?: string | null; full?: boolean; required?: boolean; placeholder?: string }
  | { name: string; label: string; type: "select"; options: { value: string; label: string }[]; hint?: string; defaultValue?: string | null; full?: boolean; required?: boolean }
  | { name: string; label: string; type: "checkbox"; defaultChecked?: boolean; full?: boolean; hint?: string }
  | { name: string; type: "hidden"; value: string; label?: string };

export function GenericForm({ action, fields, submit, resetOnSuccess, cols = 2, idPrefix = "f", danger }: {
  action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; fields: FieldDef[]; submit: string; resetOnSuccess?: boolean; cols?: 1 | 2 | 3; idPrefix?: string; danger?: boolean;
}) {
  const grid = cols === 1 ? "" : cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2";
  return (
    <ActionForm action={action} resetOnSuccess={resetOnSuccess} render={(s) => (
      <div className={`grid gap-4 ${grid}`}>
        {fields.map((f) => {
          if (f.type === "hidden") return <input key={f.name} type="hidden" name={f.name} value={f.value} />;
          const id = `${idPrefix}-${f.name}`;
          const span = f.full ? (cols === 3 ? "sm:col-span-3" : "sm:col-span-2") : "";
          if (f.type === "checkbox") return <label key={f.name} className={`flex items-center gap-2 text-[13px] ${span}`}><input id={id} type="checkbox" name={f.name} defaultChecked={f.defaultChecked} /> {f.label}</label>;
          const err = fieldError(s, f.name);
          let input;
          if (f.type === "textarea") input = <textarea id={id} name={f.name} rows={3} className="input" defaultValue={f.defaultValue ?? ""} placeholder={f.placeholder} aria-invalid={!!err} />;
          else if (f.type === "select") input = <select id={id} name={f.name} className="input" defaultValue={f.defaultValue ?? ""} aria-invalid={!!err}>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
          else input = <input id={id} name={f.name} type={f.type === "money" ? "text" : (f.type ?? "text")} inputMode={f.type === "money" ? "decimal" : undefined} className={`input ${f.type === "money" ? "num text-right" : ""}`} defaultValue={f.defaultValue ?? ""} placeholder={f.placeholder ?? (f.type === "money" ? "0.00" : undefined)} maxLength={"maxLength" in f ? f.maxLength : undefined} aria-invalid={!!err} />;
          return <div key={f.name} className={span}><Field label={f.label} hint={f.hint} error={err} htmlFor={id}>{input}</Field></div>;
        })}
        <div className={cols === 1 ? "" : cols === 3 ? "sm:col-span-3" : "sm:col-span-2"}><SubmitButton className={danger ? "btn btn-danger" : "btn btn-primary"}>{submit}</SubmitButton></div>
      </div>
    )} />
  );
}
