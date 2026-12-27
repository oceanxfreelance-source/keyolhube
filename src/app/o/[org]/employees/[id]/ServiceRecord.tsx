"use client";
// Council service record: the employee's name and address in Dhivehi, every post held with its duties,
// and the Dhivehi service letter (letter number from GEMS).
import { useState } from "react";
import { FileText, Pencil, Plus } from "lucide-react";
import { ActionForm, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";
import { ActionButton } from "@/ui/ConfirmButton";
import { cx } from "@/ui/core";
import { deletePostAction, dhivehiDetailsAction, postAction } from "./service-actions";

type Post = { id: string; titleDv: string; appointment: "permanent" | "temporary"; startDate: string; endDate: string | null; dutiesDv: string };
const dv = "input font-thaana text-[15px] leading-relaxed";
const slash = (d: string) => d.split("-").reverse().join("/");

function Err({ s, n }: { s: ActionResult; n: string }) { const e = fieldError(s, n); return e ? <p className="text-[12px] text-danger mt-1">{e}</p> : null; }

function PostForm({ slug, employeeId, post, onDone }: { slug: string; employeeId: string; post?: Post; onDone?: () => void }) {
  const p = post;
  return (
    <ActionForm action={postAction.bind(null, slug, employeeId, p?.id ?? null)} resetOnSuccess={!p} render={(s) => { if (s?.ok && onDone) setTimeout(onDone, 600); return (
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2"><span className="label">Post (in Dhivehi)</span>
          <input name="titleDv" dir="rtl" lang="dv" className={dv} defaultValue={p?.titleDv} placeholder="އެސިސްޓަންޓް ކައުންސިލް އޮފިސަރ" maxLength={120} /><Err s={s} n="titleDv" /></label>
        <label className="block"><span className="label">Category</span>
          <select name="appointment" className="input" defaultValue={p?.appointment ?? "permanent"}><option value="permanent">Permanent (ދާއިމީ)</option><option value="temporary">Temporary (ވަގުތީ)</option></select></label>
        <div />
        <label className="block"><span className="label">Started</span><input type="date" name="startDate" className="input" defaultValue={p?.startDate} /><Err s={s} n="startDate" /></label>
        <label className="block"><span className="label">Transferred or left <span className="font-normal text-ink-3">(empty if current)</span></span><input type="date" name="endDate" className="input" defaultValue={p?.endDate ?? ""} /><Err s={s} n="endDate" /></label>
        <label className="block sm:col-span-2"><span className="label">Main duties and responsibilities <span className="font-normal text-ink-3">(one per line, in Dhivehi)</span></span>
          <textarea name="dutiesDv" dir="rtl" lang="dv" rows={6} className={cx(dv, "py-2")} defaultValue={p?.dutiesDv} placeholder={"ކައުންސިލްގެ އިދާރާގެ މަސައްކަތްތައް ރޭވުމާއި ހިންގުން\nރައްޔިތުންނަށް ދޭ ޚިދުމަތްތައް ފޯރުކޮށްދިނުން"} /><Err s={s} n="dutiesDv" />
          <span className="hint">Each line becomes a “-” point in the letter.</span></label>
        <div className="sm:col-span-2 flex gap-2"><SubmitButton className="btn btn-primary">{p ? "Save post" : "Add post"}</SubmitButton>{onDone && <button type="button" className="btn" onClick={onDone}>Cancel</button>}</div>
      </div>); }} />
  );
}

export function ServiceRecord({ slug, employeeId, nameDv, addressDv, posts, lastRef, missingDob }: { slug: string; employeeId: string; nameDv: string | null; addressDv: string | null; posts: Post[]; lastRef: string | null; missingDob: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(posts.length === 0);
  const ready = !!nameDv && posts.length > 0;
  return (
    <div className="space-y-5">
      <ActionForm action={dhivehiDetailsAction.bind(null, slug, employeeId)} render={(s) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Full name (in Dhivehi)</span><input name="fullNameDv" dir="rtl" lang="dv" className={dv} defaultValue={nameDv ?? ""} maxLength={120} placeholder="އަޙްމަދު ޢަލީ" /><Err s={s} n="fullNameDv" /></label>
          <label className="block"><span className="label">Permanent address (in Dhivehi)</span><input name="addressDv" dir="rtl" lang="dv" className={dv} defaultValue={addressDv ?? ""} maxLength={200} placeholder="ގޭގެ ނަން، ލ. މާބައިދޫ" /><Err s={s} n="addressDv" /></label>
          <div className="sm:col-span-2"><SubmitButton className="btn btn-sm">Save Dhivehi details</SubmitButton></div>
        </div>)} />

      <div>
        <div className="flex items-center justify-between mb-2"><span className="text-[13px] font-semibold">Posts held at the council</span>
          {!adding && <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}><Plus size={14} /> Add post</button>}</div>
        {posts.length === 0 && !adding && <p className="text-[13px] text-ink-3">No posts yet.</p>}
        <ul className="space-y-2">{posts.map((p) => (
          <li key={p.id} className="rounded-xl border border-line p-3">
            {editing === p.id ? <PostForm slug={slug} employeeId={employeeId} post={p} onDone={() => setEditing(null)} /> : <>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div dir="rtl" lang="dv" className="font-thaana text-[15px] font-medium text-right">{p.titleDv}</div>
                  <div className="text-[12px] text-ink-3 mt-0.5">{p.appointment === "permanent" ? "Permanent" : "Temporary"} · {slash(p.startDate)} to {p.endDate ? slash(p.endDate) : "now"} · {p.dutiesDv ? p.dutiesDv.split("\n").length : 0} duties</div>
                </div>
                <button type="button" className="btn btn-sm" onClick={() => setEditing(p.id)} aria-label="Edit post"><Pencil size={13} /></button>
                <ActionButton className="btn btn-sm" label="Remove" confirm="Remove this post from the service record?" action={deletePostAction.bind(null, slug, p.id)} />
              </div>
            </>}
          </li>))}</ul>
        {adding && <div className="rounded-xl border border-dashed border-line-strong p-3 mt-2"><PostForm slug={slug} employeeId={employeeId} onDone={posts.length ? () => setAdding(false) : undefined} /></div>}
      </div>

      <form method="get" action={`/api/orgs/${slug}/employees/${employeeId}/service-letter`} target="_blank" className="rounded-xl bg-surface-2 p-3 space-y-2.5">
        <div className="text-[13px] font-semibold">Service letter (ވަޒީފާ އަދާކުރަމުންދާކަމުގެ ލިޔުން)</div>
        <label className="block"><span className="label">Letter number from GEMS</span>
          <input name="ref" className="input" required maxLength={80} placeholder={lastRef ? `Last used: ${lastRef}` : "e.g. (XX)000-AS/INDIV/2026/1"} /></label>
        {!ready && <p className="text-[12px] text-warning">Add their name in Dhivehi and at least one post first.</p>}
        {missingDob && <p className="text-[12px] text-ink-3">Date of birth is not recorded; the letter will show “-”. Add it in Edit details.</p>}
        <button className="btn btn-primary w-full justify-center" type="submit" disabled={!ready}><FileText size={15} /> Make letter</button>
      </form>
    </div>
  );
}
