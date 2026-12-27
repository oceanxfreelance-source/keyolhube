import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { getLetterhead } from "@/modules/documents/letterhead";
import { ActionButton } from "@/ui/ConfirmButton";
import { Card, Notice } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { ImageUploadForm } from "../OrgForms";
import { DhivehiLetterSettings } from "./DhivehiLetter";
import { dhivehiFontName } from "@/modules/hr/council-letter";
import { dvHijriDate } from "@/modules/documents/thaana";
import { todayIn } from "@/modules/hr/service";
import { letterheadAction, letterheadImageAction, removeLetterheadImageAction } from "./actions";

export default async function LetterheadSettings({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!(can(ctx, "settings.manage") || can(ctx, "payroll.approve"))) notFound();
  const l = await getLetterhead(ctx);
  const council = ctx.org.type === "council";
  const font = council ? await dhivehiFontName(ctx) : null;
  const today = todayIn(ctx.org.timeZone);
  const hijri = Object.fromEntries([-2, -1, 0, 1, 2].map((o) => [String(o), dvHijriDate(today, o)]));
  const img = (id: string) => `/api/orgs/${ctx.org.slug}/files/${id}`;
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Card title="Letterhead" description="Upload your official letterhead once. The salary sheet, the letter to the bank, the pension schedule and every payslip are then printed on it, ready to sign.">
          {l.headerFileId ? (
            <div className="mb-4 rounded-lg border border-line p-3 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img(l.headerFileId)} alt="Letterhead" className="w-full max-h-40 object-contain" />
              <div className="mt-2 text-right"><ActionButton label="Remove" confirm="Remove the letterhead image? Documents will use your logo and name instead." action={removeLetterheadImageAction.bind(null, ctx.org.slug, "header")} /></div>
            </div>
          ) : <p className="text-[13px] text-ink-3 mb-4">No letterhead image yet, so documents show your logo, name and address.</p>}
          <ImageUploadForm action={letterheadImageAction.bind(null, ctx.org.slug, "header")} label={l.headerFileId ? "Replace letterhead" : "Upload letterhead"} hint="The top part of your letterhead as a PNG or JPG, wide format (for example a scan or the image from your Word template), up to 3 MB. Dhivehi text and emblems print exactly as in the image." />
          <div className="mt-6 pt-5 border-t border-line">
            <div className="text-[13px] font-medium mb-2">Footer (optional)</div>
            {l.footerFileId && <div className="mb-3 rounded-lg border border-line p-3 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img(l.footerFileId)} alt="Footer" className="w-full max-h-20 object-contain" />
              <div className="mt-2 text-right"><ActionButton label="Remove" action={removeLetterheadImageAction.bind(null, ctx.org.slug, "footer")} /></div></div>}
            <ImageUploadForm action={letterheadImageAction.bind(null, ctx.org.slug, "footer")} label={l.footerFileId ? "Replace footer" : "Upload footer"} hint="Address, phone and website strip shown at the bottom of every page." />
          </div>
        </Card>
        <Card title="Letter to the bank and signatures">
          <GenericForm idPrefix="lh" cols={2} action={letterheadAction.bind(null, ctx.org.slug)} submit="Save" fields={[
            { name: "bankLetterTo", label: "Addressed to (one line each)", type: "textarea", defaultValue: l.bankLetterTo ?? "", placeholder: "The Manager\nBank of Maldives\nMalé, Republic of Maldives", full: true },
            { name: "debitAccount", label: "Our account to debit", defaultValue: l.debitAccount ?? "", placeholder: "e.g. 7701-123456-001" },
            { name: "letterRefPrefix", label: "Reference number starts with", defaultValue: l.letterRefPrefix ?? "", placeholder: "e.g. (IUL)438-HR/438/2026/", hint: "The payroll number is added after it." },
            { name: "preparedTitle", label: "First signature title", defaultValue: l.preparedTitle },
            { name: "approvedTitle", label: "Second signature title", defaultValue: l.approvedTitle, placeholder: "e.g. Council Secretary" },
          ]} />
        </Card>
        {council && <Card title="Dhivehi letters" description="For the service letter (ވަޒީފާ އަދާކުރަމުންދާކަމުގެ ލިޔުން) made from an employee's service record. The letter number is typed in each time from GEMS.">
          <DhivehiLetterSettings slug={ctx.org.slug} name={l.dvSignatoryName} title={l.dvSignatoryTitle} offset={l.dvHijriOffset} hijri={hijri} font={font} />
        </Card>}
      </div>
      <div className="space-y-6">
        <Card title="See it">
          <a className="btn w-full justify-start" href={`/api/orgs/${ctx.org.slug}/letterhead`} target="_blank" rel="noopener"><FileText size={15} /> Sample page on your letterhead</a>
          <p className="text-[12.5px] text-ink-3 mt-3">Each payroll&apos;s documents are under Payroll → the month → Official documents.</p>
        </Card>
        <Notice title="No more copying into Word">Documents come out as PDF on your letterhead with the names of who prepared and approved the payroll already filled in. Print, sign and send, or attach to an email.</Notice>
      </div>
    </div>
  );
}
