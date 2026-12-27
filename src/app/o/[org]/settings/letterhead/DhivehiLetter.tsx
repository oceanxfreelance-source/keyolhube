"use client";
import { ActionForm, SubmitButton, type ActionResult } from "@/ui/forms";
import { ActionButton } from "@/ui/ConfirmButton";
import { dhivehiFontAction, dhivehiLetterAction, removeDhivehiFontAction } from "./actions";

const dv = "input font-thaana text-[15px]";
export function DhivehiLetterSettings({ slug, name, title, offset, hijri, font }: { slug: string; name: string | null; title: string | null; offset: number; hijri: Record<string, string>; font: string | null }) {
  return (
    <div className="space-y-5">
      <ActionForm action={dhivehiLetterAction.bind(null, slug)} render={(_s: ActionResult) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Signed by (name in Dhivehi)</span><input name="dvSignatoryName" dir="rtl" lang="dv" className={dv} defaultValue={name ?? ""} maxLength={120} placeholder="އަޙްމަދު ޢަލީ" /></label>
          <label className="block"><span className="label">Their post (in Dhivehi)</span><input name="dvSignatoryTitle" dir="rtl" lang="dv" className={dv} defaultValue={title ?? ""} maxLength={120} placeholder="ސެކްރެޓަރީ ޖެނެރަލް" /></label>
          <label className="block sm:col-span-2"><span className="label">Hijri date</span>
            <select name="dvHijriOffset" className="input" defaultValue={String(offset)}>
              {["-2", "-1", "0", "1", "2"].map((o) => <option key={o} value={o}>{`\u2067${hijri[o]}\u2069`}{o === "0" ? " (Umm al-Qura)" : ` (${Number(o) > 0 ? "+" : ""}${o} day${Math.abs(Number(o)) > 1 ? "s" : ""})`}</option>)}
            </select>
            <span className="hint">Choose the one that matches today&apos;s Hijri date in the Maldives. It is usually one day behind Umm al-Qura.</span></label>
          <div className="sm:col-span-2"><SubmitButton className="btn btn-primary">Save</SubmitButton></div>
        </div>)} />
      <div className="pt-4 border-t border-line">
        <div className="text-[13px] font-semibold">Font</div>
        <p className="text-[12.5px] text-ink-3 mt-0.5 mb-2.5">{font ? <>Dhivehi letters use <b className="text-ink">{font}</b>.</> : <>Letters use the built-in Noto Sans Thaana. To print in the font your office uses, such as Faruma, upload its .ttf file (from C:\Windows\Fonts on a computer that has it).</>}</p>
        <ActionForm action={dhivehiFontAction.bind(null, slug)} resetOnSuccess render={() => (
          <div className="flex flex-wrap items-center gap-3">
            <input type="file" name="font" accept=".ttf,.otf" className="text-[13px] text-ink-2 file:mr-3 file:h-9 file:px-3.5 file:rounded-md file:border file:border-solid file:border-line-strong file:bg-surface file:text-ink file:font-medium file:cursor-pointer" aria-label="Font file" required />
            <SubmitButton className="btn" pendingText="Uploading…">{font ? "Replace font" : "Upload font"}</SubmitButton>
          </div>)} />
        {font && <div className="mt-2"><ActionButton className="btn btn-sm" label="Use the built-in font" confirm="Stop using the uploaded font?" action={removeDhivehiFontAction.bind(null, slug)} /></div>}
      </div>
    </div>
  );
}
