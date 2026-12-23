import Link from "next/link";
import { redirect } from "next/navigation";
import { UnauthenticatedError } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { checkinOptions, myAttendanceToday } from "@/modules/attendance/service";
import { Card, formatDate, Notice } from "@/ui/core";
import { CheckinSwipe } from "../CheckinCard";

export const metadata = { title: "Check in" };
export const dynamic = "force-dynamic";

// Older office QR codes were links to this page. Codes are now read only by the scanner inside
// OceanX HR, so this page simply opens that scanner; any code in the link is ignored.
export default async function Scan({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ k?: string }> }) {
  const { org } = await params, { k } = await searchParams;
  const ctx = await loadOrgContext(org).catch((e) => {
    if (e instanceof UnauthenticatedError) redirect(`/sign-in?next=${encodeURIComponent(`/o/${org}/attendance/scan${k ? `?k=${encodeURIComponent(k)}` : ""}`)}`);
    throw e;
  });
  const [me, opt] = await Promise.all([myAttendanceToday(ctx), checkinOptions(ctx)]);
  return (
    <div className="max-w-md mx-auto pt-4">
      <Card title={me.me ? `Hello, ${me.me.name.split(" ")[0]}` : "Check in"} description={formatDate(me.today, ctx.org.timeZone)}>
        {!me.me ? <Notice>Your account is not linked to an employee record yet. Ask HR to link it.</Notice>
          : <CheckinSwipe slug={ctx.org.slug} record={me.record} onWifi={opt.onWifi} needsQr={opt.needsQr} method={opt.method} />}
        <p className="mt-5 text-[12.5px]"><Link className="link" href={`/o/${ctx.org.slug}/attendance`}>Open my attendance</Link></p>
      </Card>
    </div>
  );
}
