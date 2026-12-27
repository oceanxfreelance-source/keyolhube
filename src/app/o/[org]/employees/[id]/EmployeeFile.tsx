"use client";
// The employee's personal file, by section, with a checklist of key documents. Files open through the
// permission-checked file route; only HR can add or remove.
import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleDashed, FileText, Paperclip, Plus, Sparkles, Upload } from "lucide-react";
import { attachAction, removeAttachmentAction } from "@/app/o/[org]/attachments-actions";
import { EMPLOYEE_FILE, FILE_TYPE, isCore } from "@/modules/hr/file-catalog";
import { ActionButton } from "@/ui/ConfirmButton";
import { cx } from "@/ui/core";
import { ActionForm, SubmitButton } from "@/ui/forms";

export type FileRow = { id: string; fileId: string; kind: string; label: string | null; name: string; size: number; by: string | null; at: string };

export function EmployeeFile({ slug, employeeId, rows, canEdit, maldivian, hasPhoto, hasSettlement }: { slug: string; employeeId: string; rows: FileRow[]; canEdit: boolean; maldivian: boolean; hasPhoto: boolean; hasSettlement: boolean }) {
  const other = rows.filter((r) => !FILE_TYPE.has(r.kind));
  const sections = [...EMPLOYEE_FILE, ...(other.length ? [{ key: "other", title: "Other", types: [] }] : [])];
  const [tab, setTab] = useState("personal");
  const [kind, setKind] = useState("cv");
  const [adding, setAdding] = useState(false);
  const byKind = (k: string) => rows.filter((r) => r.kind === k);
  const core = EMPLOYEE_FILE.flatMap((s) => s.types).filter((t) => isCore(t.core, maldivian));
  const coreDone = core.filter((t) => byKind(t.key).length > 0).length;
  const count = (key: string) => key === "other" ? other.length : rows.filter((r) => FILE_TYPE.get(r.kind)?.section === key).length;
  const sec = sections.find((s) => s.key === tab)!;
  const add = (k: string) => { setKind(k); setAdding(true); setTimeout(() => document.getElementById("ef-file")?.focus(), 50); };
  const fileLink = (r: FileRow) => (
    <li key={r.id} className="flex items-center gap-2 text-[13px] py-1">
      <Paperclip size={13} className="text-ink-3 shrink-0" />
      <a className="link truncate min-w-0" href={`/api/orgs/${slug}/files/${r.fileId}`} target="_blank" rel="noopener">{r.label || r.name}</a>
      <span className="text-[11.5px] text-ink-3 whitespace-nowrap">{new Date(r.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}{r.by ? ` · ${r.by}` : ""}</span>
      {canEdit && <span className="ml-auto"><ActionButton label="Remove" className="btn btn-sm btn-ghost" confirm="Remove this document from the file?" action={removeAttachmentAction.bind(null, slug, r.id)} /></span>}
    </li>);

  return (
    <section className="card overflow-hidden rise" aria-label="Employee file">
      <div className="px-5 pt-4 pb-3 flex items-start gap-4 flex-wrap">
        <div className="flex-1 min-w-[200px]">
          <h2 className="font-semibold text-[15px]">Employee file</h2>
          <p className="text-[12.5px] text-ink-3">Every document for this person, kept in one place instead of a paper file.</p>
        </div>
        <div className="min-w-[180px]">
          <div className="flex justify-between text-[12px]"><span className="text-ink-3">Key documents</span><span className="font-medium num">{coreDone} of {core.length}</span></div>
          <div className="mt-1 h-1.5 rounded-full bg-surface-2 overflow-hidden"><div className={cx("grow-x h-full rounded-full", coreDone === core.length ? "bg-success" : "bg-warning")} style={{ width: `${(coreDone / Math.max(1, core.length)) * 100}%` }} /></div>
        </div>
        {canEdit && <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding((v) => !v)}><Upload size={14} /> Add document</button>}
      </div>

      {canEdit && adding && <div className="mx-5 mb-4 rounded-xl border border-accent/30 bg-accent-soft/40 p-3">
        <ActionForm action={attachAction.bind(null, slug, "employee", employeeId)} resetOnSuccess render={() => (
          <div className="grid gap-2 sm:grid-cols-[1.2fr_1fr_1fr_auto] items-end">
            <label className="text-[12px] text-ink-2">Document<select name="kind" className="input mt-1" value={kind} onChange={(e) => setKind(e.target.value)}>
              {EMPLOYEE_FILE.map((s) => <optgroup key={s.key} label={s.title}>{s.types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</optgroup>)}
              <option value="other">Other</option></select></label>
            <label className="text-[12px] text-ink-2">File (PDF or photo, 4 MB)<input id="ef-file" type="file" name="file" required accept="application/pdf,image/png,image/jpeg,image/webp" className="block mt-1.5 text-[12.5px] w-full" /></label>
            <label className="text-[12px] text-ink-2">Note (optional)<input name="label" className="input mt-1" maxLength={200} placeholder="e.g. Degree, 2019" /></label>
            <SubmitButton className="btn btn-primary" pendingText="Saving…">Save</SubmitButton>
          </div>)} />
      </div>}

      <nav className="flex gap-1 px-4 border-b border-line overflow-x-auto" aria-label="File sections">
        {sections.map((s) => { const n = count(s.key); return (
          <button key={s.key} type="button" onClick={() => setTab(s.key)} aria-current={tab === s.key ? "page" : undefined}
            className={cx("px-3 py-2.5 text-[13px] border-b-2 -mb-px whitespace-nowrap", tab === s.key ? "border-accent text-ink font-medium" : "border-transparent text-ink-2 hover:text-ink")}>
            {s.title}{n > 0 && <span className="ml-1.5 text-[11px] px-1.5 rounded-full bg-surface-2 num">{n}</span>}</button>); })}
      </nav>

      <div className="p-4">
        {"inSystem" in sec && sec.inSystem && sec.inSystem.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{sec.inSystem.map((x) => {
          const done = x.label === "Employee photograph" ? hasPhoto : x.label === "Final settlement" ? hasSettlement : true;
          const body = <><Sparkles size={13} /> {x.label}{x.label === "Employee photograph" || x.label === "Final settlement" ? (done ? ": on record" : ": not yet") : ": kept in the system"}</>;
          const cls = cx("inline-flex items-center gap-1.5 text-[12px] px-2.5 h-7 rounded-full", done ? "bg-success-soft text-success" : "bg-surface-2 text-ink-3");
          return x.path ? <Link key={x.label} href={`/o/${slug}${x.path}`} className={cls}>{body}</Link> : <span key={x.label} className={cls}>{body}</span>; })}</div>}
        {sec.key === "other" ? <ul>{other.map(fileLink)}</ul> : (
          <ul className="divide-y divide-line">{sec.types.map((t) => { const fs = byKind(t.key); const key = isCore(t.core, maldivian); return (
            <li key={t.key} className="py-2.5">
              <div className="flex items-center gap-2.5">
                {fs.length ? <CheckCircle2 size={17} className="text-success shrink-0" /> : key ? <CircleDashed size={17} className="text-warning shrink-0" /> : <FileText size={17} className="text-ink-3 shrink-0" />}
                <span className={cx("text-[13.5px] flex-1", fs.length ? "font-medium" : "text-ink-2")}>{t.label}</span>
                {!fs.length && key && <span className="text-[11px] px-2 h-5 inline-flex items-center rounded-full bg-warning-soft text-warning">Key document missing</span>}
                {canEdit && <button type="button" className="btn btn-sm btn-ghost" onClick={() => add(t.key)} aria-label={`Add ${t.label}`}><Plus size={14} /></button>}
              </div>
              {fs.length > 0 && <ul className="ml-7 mt-1">{fs.map(fileLink)}</ul>}
            </li>); })}</ul>)}
      </div>
    </section>
  );
}
