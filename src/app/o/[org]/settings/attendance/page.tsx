import Link from "next/link";
import { notFound } from "next/navigation";
import { MonitorSmartphone, Printer, Wifi } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { CHECKIN_METHOD_LABEL, getCheckinSettings } from "@/modules/attendance/service";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, Notice } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { addNetworkAction, checkinRulesAction, removeNetworkAction, renewQrAction } from "../../attendance/actions";

export default async function AttendanceSettings({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!ctx.features.has("attendance") || !(can(ctx, "attendance.manage") || can(ctx, "settings.manage"))) notFound();
  const s = await getCheckinSettings(ctx);
  const here = s.networks.find((n) => n.ip === s.currentNetwork);
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Card title="How staff check in" description="Staff always check in at the office. They swipe on their phone when it is on the office Wi-Fi, or scan the QR code on the office screen.">
          <GenericForm idPrefix="cr" cols={1} action={checkinRulesAction.bind(null, ctx.org.slug)} submit="Save check-in rule" fields={[
            { name: "method", label: "Check-in method", type: "select", defaultValue: s.method, options: Object.entries(CHECKIN_METHOD_LABEL).map(([value, label]) => ({ value, label })) },
            { name: "allowPrinted", label: "Also accept a printed QR poster (less secure: a photo of a poster keeps working until you replace it)", type: "checkbox", defaultChecked: s.allowPrinted },
          ]} />
        </Card>
        <Card title="Office Wi-Fi networks" description="The office is recognised by the internet connection its Wi-Fi uses. Open this page on a phone or laptop connected to the office Wi-Fi, then add it. Add each office or building separately.">
          {s.networks.length === 0 ? <p className="text-[13px] text-ink-3 mb-4">No office network yet.</p> : (
            <ul className="divide-y divide-line mb-4 -mt-1">{s.networks.map((n) => (
              <li key={n.ip} className="flex items-center gap-3 py-2.5"><Wifi size={16} className="text-accent" /><div className="flex-1"><div className="font-medium text-[13.5px]">{n.label} {n.ip === s.currentNetwork && <Badge tone="green">You are here</Badge>}</div><div className="text-[12px] text-ink-3 num">{n.ip}</div></div>
                <ActionButton label="Remove" confirm={`Remove ${n.label}? Staff on this network will no longer be able to swipe in.`} action={removeNetworkAction.bind(null, ctx.org.slug, n.ip)} /></li>))}</ul>
          )}
          {here ? <Notice tone="green">The network you are on now is registered as “{here.label}”.</Notice> : s.currentNetwork ? (
            <GenericForm idPrefix="net" cols={2} resetOnSuccess action={addNetworkAction.bind(null, ctx.org.slug)} submit="Add this network" fields={[
              { name: "label", label: "Name for this network", placeholder: "e.g. Head office Wi-Fi", hint: `You are connected through ${s.currentNetwork}. Only add it if you are on the office Wi-Fi now.` },
            ]} />
          ) : <Notice tone="amber">Your internet address could not be read here, so a network cannot be added from this device.</Notice>}
        </Card>
      </div>
      <div className="space-y-6">
        <Card title="Office QR code">
          <div className="space-y-2">
            <Link className="btn w-full justify-start" href={`/kiosk/${ctx.org.slug}`} target="_blank"><MonitorSmartphone size={15} /> Open the office screen</Link>
            <Link className="btn w-full justify-start" href={`/kiosk/${ctx.org.slug}?print=1`} target="_blank"><Printer size={15} /> Printable poster (code no. {s.printedVersion})</Link>
          </div>
          <p className="text-[12.5px] text-ink-3 mt-3">Open the office screen on a tablet or TV at the entrance, signed in as HR. Its code changes every 30 seconds.</p>
          {s.allowPrinted && <div className="mt-4"><ActionButton className="btn btn-sm" label="Replace printed code" confirm="Make a new printed code? The current poster stops working immediately." action={renewQrAction.bind(null, ctx.org.slug)} /></div>}
        </Card>
        <Notice title="Good to know">A phone on mobile data is not on the office network, so staff should switch mobile data off or use the QR code. If your office internet provider changes your internet address, add the network again. Every check-in records which way it was made.</Notice>
      </div>
    </div>
  );
}
