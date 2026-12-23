import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listHolidays, listLeaveTypes, todayIn } from "@/modules/hr/service";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, formatDate, Notice } from "@/ui/core";
import { GenericForm, type FieldDef } from "@/ui/GenericForm";
import { holidayAction, leaveTypeAction, removeHolidayAction } from "../../leave/actions";

type T = Awaited<ReturnType<typeof listLeaveTypes>>[number];
const typeFields = (t?: T): FieldDef[] => [
  { name: "code", label: "Code", defaultValue: t?.code, placeholder: "e.g. STUDY" },
  { name: "name", label: "Name", defaultValue: t?.name },
  { name: "daysPerYear", label: "Days per year (0 = no limit)", defaultValue: t ? String(Number(t.daysPerYear)) : "" },
  { name: "minServiceMonths", label: "Available after (months of service)", type: "number", defaultValue: String(t?.minServiceMonths ?? 0) },
  { name: "gender", label: "Applies to", type: "select", defaultValue: t?.gender ?? "", options: [{ value: "", label: "Everyone" }, { value: "female", label: "Women only" }, { value: "male", label: "Men only" }] },
  { name: "paid", label: "Paid leave", type: "checkbox", defaultChecked: t?.paid ?? true },
  { name: "requiresDocument", label: "Needs a document (e.g. medical certificate)", type: "checkbox", defaultChecked: t?.requiresDocument ?? false },
  ...(t ? [{ name: "active", label: "Active", type: "checkbox" as const, defaultChecked: t.active }] : [{ name: "active", type: "hidden" as const, value: "on" }]),
];

export default async function LeaveSettings({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ year?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!ctx.features.has("hr") || !can(ctx, "leave.manage")) notFound();
  const year = Number((await searchParams).year) || Number(todayIn(ctx.org.timeZone).slice(0, 4));
  const [types, holidays] = await Promise.all([listLeaveTypes(ctx), listHolidays(ctx, year)]);
  const ro = !!ctx.support;
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Notice title="Maldives defaults">Annual leave 30 days after 12 months of service, sick leave 30 days, family responsibility leave 10 days, maternity leave 60 days and paternity leave 3 days are set up from the Employment Act. Check them against the current Act and your contracts, and change them here if needed.</Notice>
        <Card title="Leave types" pad={false}>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Code</th><th>Name</th><th className="text-right">Days / year</th><th>After</th><th>Rules</th><th></th></tr></thead>
            <tbody>{types.map((t) => (
              <tr key={t.id} className="align-top"><td className="num font-medium">{t.code}</td><td>{t.name}</td><td className="text-right num">{Number(t.daysPerYear) || "No limit"}</td><td className="text-[12.5px]">{t.minServiceMonths ? `${t.minServiceMonths} months` : "Day one"}</td>
                <td className="space-x-1">{!t.paid && <Badge>Unpaid</Badge>}{t.requiresDocument && <Badge tone="blue">Certificate</Badge>}{t.gender && <Badge tone="navy">{t.gender === "female" ? "Women" : "Men"}</Badge>}{!t.active && <Badge tone="red">Inactive</Badge>}</td>
                <td>{!ro && <details><summary className="cursor-pointer text-[12.5px] link">Edit</summary><div className="mt-3 w-[min(560px,80vw)]"><GenericForm idPrefix={`lt-${t.code.toLowerCase()}`} action={leaveTypeAction.bind(null, ctx.org.slug, t.id)} submit="Save" fields={typeFields(t)} /></div></details>}</td></tr>
            ))}</tbody></table></div>
        </Card>
        {!ro && <Card title="Add a leave type"><GenericForm idPrefix="lt-new" resetOnSuccess action={leaveTypeAction.bind(null, ctx.org.slug, null)} submit="Add leave type" fields={typeFields()} /></Card>}
      </div>
      <Card title={`Public holidays ${year}`} description="Not counted as leave days. Add the official dates each year, including Islamic holidays once announced.">
        <ul className="divide-y divide-line mb-4">{holidays.length === 0 ? <li className="py-2 text-[13px] text-ink-3">None added for {year}.</li> : holidays.map((h) => (
          <li key={h.id} className="py-2 flex items-center justify-between gap-3 text-[13px]"><span><span className="num">{formatDate(h.holidayDate, ctx.org.timeZone)}</span> · {h.name}</span>{!ro && <ActionButton className="text-[12px] link" label="Remove" confirm={`Remove ${h.name}?`} action={removeHolidayAction.bind(null, ctx.org.slug, h.id)} />}</li>))}</ul>
        {!ro && <GenericForm idPrefix="hol" cols={1} resetOnSuccess action={holidayAction.bind(null, ctx.org.slug)} submit="Add holiday" fields={[{ name: "holidayDate", label: "Date", type: "date" }, { name: "name", label: "Name", placeholder: "e.g. Independence Day" }]} />}
      </Card>
    </div>
  );
}
