import { redirect, notFound } from "next/navigation";
import { ForbiddenError, NotFoundError, UnauthenticatedError } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { officeQrCode } from "@/modules/attendance/service";
import { QR_WINDOW_SECONDS } from "@/modules/attendance/proof";
import { qrSvg } from "@/modules/attendance/qr";
import { QR_PREFIX } from "@/modules/attendance/proof";
import { AutoRefresh } from "@/ui/AutoRefresh";
import { BrandLockup } from "@/ui/Brand";

export const metadata = { title: "Office check-in" };
export const dynamic = "force-dynamic";

// Full-screen page for a tablet or TV at the office entrance (rotating code), or a printable poster
// (?print=1). Opened by HR; staff scan it with the scanner inside OceanX HR (not the phone camera app).
export default async function Kiosk({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ print?: string }> }) {
  const { org } = await params, printed = (await searchParams).print === "1";
  const ctx = await loadOrgContext(org).catch((e) => {
    if (e instanceof UnauthenticatedError) redirect(`/sign-in?next=${encodeURIComponent(`/kiosk/${org}${printed ? "?print=1" : ""}`)}`);
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const q = await officeQrCode(ctx, printed ? "printed" : "rotating").catch((e) => { if (e instanceof ForbiddenError) redirect(`/o/${ctx.org.slug}/attendance`); throw e; });
  // Only the code, not a link: it can be read by the scanner inside OceanX HR and nothing else.
  const svg = await qrSvg(`${QR_PREFIX}${q.code}`);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: ctx.org.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  return (
    <main className="min-h-screen bg-white text-[#0b1b2e] flex flex-col items-center justify-center p-8 print:p-0">
      {!printed && <AutoRefresh seconds={QR_WINDOW_SECONDS} />}
      <div className="mb-6 print:mb-4"><BrandLockup /></div>
      <h1 className="text-[34px] font-bold tracking-tight text-center">{ctx.org.name}</h1>
      <p className="text-[19px] text-[#475569] mt-1 mb-8 text-center">Open OceanX HR on your phone → Attendance → <b>Scan office QR</b></p>
      <div className="w-[min(70vh,80vw)] max-w-[520px] aspect-square rounded-3xl border-[10px] border-[#0b1b2e] p-4 [&_svg]:w-full [&_svg]:h-full" dangerouslySetInnerHTML={{ __html: svg }} />
      {printed ? (
        <p className="mt-6 text-[15px] text-[#475569] text-center max-w-md">{q.allowPrinted ? `Printed code no. ${q.version}. If this poster is copied, HR can replace it in Settings → Attendance.` : "Printed codes are switched off in Settings → Attendance, so this poster will not work until HR allows printed codes."}</p>
      ) : (
        <div className="mt-6 text-center">
          <div className="text-[44px] font-semibold tabular-nums">{time}</div>
          <p className="text-[14px] text-[#64748b]">The code changes every {QR_WINDOW_SECONDS} seconds, so a photo of it will not work later.</p>
        </div>
      )}
      {q.method === "wifi" && <p className="mt-4 text-[14px] text-[#b45309]">The current rule is “Office Wi-Fi only”, so scanning this code is not accepted. Change it in Settings → Attendance.</p>}
    </main>
  );
}
