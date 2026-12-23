import Link from "next/link";
import { notFound } from "next/navigation";
import { MonitorSmartphone, Printer, Wifi } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { CHECKIN_METHOD_LABEL, getCheckinSettings } from "@/modules/attendance/service";
import { dayFigures } from "@/modules/attendance/rules";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, Notice } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { addNetworkAction, checkinRulesAction, officeHoursAction, removeNetworkAction, renewQrAction } from "../../attendance/actions";

export default async function AttendanceSettings({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!ctx.features.has("attendance") || !(can(ctx, "attendance.manage") || can(ctx, "settings.manage"))) notFound();
  const s = await getCheckinSettings(ctx);
  const here = s.networks.find((n) => n.ip === s.currentNetwork);
  const h = s.hours;
  // A worked example with the saved rules, so HR can see exactly what the numbers mean.
  const outAt = (() => { const end = Number(h.workEnd.slice(0, 2)) * 60 + Number(h.workEnd.slice(3, 5)) + 110; return `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`; })();
  const ex = dayFigures("2026-12-20", h.workStart, outAt, h);
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Card title="Office hours and overtime" description="Used to mark late arrival and early leave, and to work out overtime from check-in and check-out. Friday and Saturday are the weekend; every hour worked on a weekend or public holiday is overtime.">
          <GenericForm idPrefix="oh" cols={3} action={officeHoursAction.bind(null, ctx.org.slug)} submit="Save office hours" fields={[
            { name: "workStart", label: "Official start (24h)", defaultValue: h.workStart, placeholder: "08:00" },
            { name: "workEnd", label: "Official end (24h)", defaultValue: h.workEnd, placeholder: "14:00" },
            { name: "lateAfterMinutes", label: "Late after (minutes)", type: "number", defaultValue: String(h.lateAfterMinutes), hint: "Grace period after the start." },
            { name: "overtimeAfterHours", label: "Overtime starts after (hours worked)", defaultValue: String(Number(h.overtimeAfterHours)), hint: "On a working day. E.g. 6 for 08:00–14:00, 8 for a full day." },
            { name: "overtimeMinMinutes", label: "Minimum overtime (minutes)", type: "number", defaultValue: String(h.overtimeMinMinutes), hint: "Less than this counts as no overtime." },
            { name: "overtimeRoundMinutes", label: "Round overtime down to", type: "select", defaultValue: String(h.overtimeRoundMinutes), options: [1, 5, 10, 15, 30, 60].map((v) => ({ value: String(v), label: v === 1 ? "The minute" : v === 60 ? "Whole hours" : `${v} minutes` })) },
            { name: "autoOvertime", label: "Calculate overtime automatically from check-in and check-out (HR can still change it)", type: "checkbox", defaultChecked: s.autoOvertime, full: true },
          ]} />
          <div className="mt-4"><Notice>Example with these rules: in at {h.workStart}, out at {outAt} on a Sunday = {(ex.workedMinutes / 60).toFixed(2).replace(/\.?0+$/, "")} hours worked, <b>{Number(ex.overtimeHours)} hours overtime</b>. Overtime rates are in Settings → Payroll rules and can be changed for each employee on their record.</Notice></div>
        </Card>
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
        <Notice title="Good to know">The QR code works on any connection, including mobile data, because the code itself proves the person is at the office: it changes every 30 seconds. Wi-Fi swipe only works on the office Wi-Fi, so a phone on mobile data must use the QR code. If your office internet provider changes your internet address, add the network again. Every check-in records which way it was made.</Notice>
      </div>
    </div>
  );
}
