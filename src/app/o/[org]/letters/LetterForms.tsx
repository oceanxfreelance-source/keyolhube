"use client";
import { useState } from "react";
import { Check, FileSignature, FileText, Landmark, Languages, Send } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/ui/forms";
import { cx } from "@/ui/core";
import { declineLetterAction, issueLetterAction, requestLetterAction } from "./actions";

type Kind = "job" | "bank" | "service_dv";
const KIND: Record<Kind, { title: string; sub: string; icon: typeof FileText; tone: string }> = {
  service_dv: { title: "Service letter (ވަޒީފާ ލިޔުން)", sub: "In Dhivehi, with your posts and duties. For applying for a job.", icon: Languages, tone: "bg-[#e6f6f3] text-[#0f766e]" },
  job: { title: "Employment letter", sub: "In English. Confirms your job and start date, without salary.", icon: FileText, tone: "bg-accent-soft text-accent" },
  bank: { title: "Salary letter", sub: "In English. Shows your salary, for a loan or bank account.", icon: Landmark, tone: "bg-[#efeaff] text-[#5b3fd6]" },
};

export function RequestLetterForm({ slug, kinds, me, team }: { slug: string; kinds: Kind[]; me: { id: string; name: string } | null; team: { id: string; name: string }[] }) {
  const [kind, setKind] = useState<Kind>(kinds[0]!);
  return (
    <ActionForm action={requestLetterAction.bind(null, slug)} render={(s) => (
      <div className="space-y-4">
        {team.length > 0 && <label className="block"><span className="label">Letter for</span>
          <select name="employeeId" className="input" defaultValue={me?.id ?? team[0]!.id}>
            {me && <option value={me.id}>Me ({me.name})</option>}
            {team.map((t) => <option key={t.id} value={t.id}>{t.name} (my team)</option>)}
          </select></label>}
        <div role="radiogroup" aria-label="Which letter" className="space-y-2">
          {kinds.map((k) => { const K = KIND[k], on = kind === k; return (
            <label key={k} className={cx("press flex items-center gap-3 rounded-2xl border p-3 cursor-pointer transition-colors", on ? "border-accent bg-accent-soft/40 ring-1 ring-accent" : "border-line hover:border-line-strong")}>
              <input type="radio" name="kind" value={k} checked={on} onChange={() => setKind(k)} className="sr-only" />
              <span className={cx("size-10 rounded-xl grid place-items-center shrink-0", K.tone)}><K.icon size={19} /></span>
              <span className="flex-1 min-w-0"><span className="block font-semibold text-[14px] leading-tight">{K.title}</span><span className="block text-[12px] text-ink-3 mt-0.5">{K.sub}</span></span>
              <span className={cx("size-5 rounded-full border grid place-items-center", on ? "bg-accent border-accent text-white" : "border-line-strong")}>{on && <Check size={12} strokeWidth={3} />}</span>
            </label>); })}
        </div>
        {kind !== "service_dv" && <label className="block"><span className="label">Addressed to <span className="font-normal text-ink-3">(optional)</span></span>
          <textarea name="addressedTo" rows={2} maxLength={200} className="input py-2" placeholder={kind === "bank" ? "e.g. The Manager\nBank of Maldives" : "e.g. The HR Manager\nMaldives Ports Limited"} />
          <span className="hint">Leave empty for “To whom it may concern”.</span></label>}
        <label className="block"><span className="label">Note for HR <span className="font-normal text-ink-3">(optional)</span></span>
          <input name="note" maxLength={500} className="input" placeholder="e.g. Needed by Thursday for a job application" />{fieldError(s, "note") && <span className="text-[12px] text-danger">{fieldError(s, "note")}</span>}</label>
        <SubmitButton className="btn btn-primary w-full justify-center h-11" pendingText="Sending…"><Send size={16} /> Ask HR for this letter</SubmitButton>
      </div>)} />
  );
}

export function IssueLetterForm({ slug, id, kind, previewHref, lastRef }: { slug: string; id: string; kind: Kind; previewHref: string; lastRef: string | null }) {
  const [declining, setDeclining] = useState(false);
  if (declining) return (
    <ActionForm action={declineLetterAction.bind(null, slug, id)} render={(s) => (
      <div className="space-y-2">
        <label className="block"><span className="label">Why is it declined?</span><input name="reason" className="input" maxLength={300} placeholder="e.g. Please update your ID card copy first" />
          {fieldError(s, "reason") && <span className="text-[12px] text-danger">{fieldError(s, "reason")}</span>}</label>
        <div className="flex gap-2"><SubmitButton className="btn btn-danger btn-sm">Decline</SubmitButton><button type="button" className="btn btn-sm" onClick={() => setDeclining(false)}>Back</button></div>
      </div>)} />
  );
  return (
    <ActionForm action={issueLetterAction.bind(null, slug, id)} render={(s) => (
      <div className="space-y-3">
        {kind === "service_dv" && <label className="block"><span className="label">Letter number from GEMS</span>
          <input name="reference" className="input" maxLength={80} placeholder={lastRef ? `Last used: ${lastRef}` : "e.g. (XX)000-AS/INDIV/2026/1"} />
          {fieldError(s, "reference") && <span className="text-[12px] text-danger">{fieldError(s, "reference")}</span>}</label>}
        <details className="text-[13px]"><summary className="cursor-pointer link">Upload the signed and stamped copy instead</summary>
          <div className="mt-2 space-y-1.5">
            <input type="file" name="signed" accept="application/pdf" className="block text-[13px]" aria-label="Signed copy (PDF)" />
            <p className="hint">Print the letter, sign and stamp it, scan it to PDF and upload it here. {kind !== "service_dv" && "You can also type its reference above."}</p>
            {kind !== "service_dv" && <input name="reference" className="input" maxLength={80} placeholder="Reference (optional)" />}
          </div></details>
        <div className="flex flex-wrap gap-2">
          <SubmitButton className="btn btn-primary btn-sm" pendingText="Issuing…"><FileSignature size={14} /> Issue letter</SubmitButton>
          <a className="btn btn-sm" href={previewHref} target="_blank" rel="noopener" onClick={(e) => { if (kind === "service_dv") { const f = (e.currentTarget.closest("form") as HTMLFormElement | null)?.querySelector<HTMLInputElement>('input[name=reference]'); if (!f?.value) { e.preventDefault(); f?.focus(); return; } e.currentTarget.href = `${previewHref}?ref=${encodeURIComponent(f.value)}`; } }}>Print to sign</a>
          <button type="button" className="btn btn-sm" onClick={() => setDeclining(true)}>Decline</button>
        </div>
      </div>)} />
  );
}
