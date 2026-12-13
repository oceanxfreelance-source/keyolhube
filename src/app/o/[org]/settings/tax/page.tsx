import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { salesVisible, taxSettings } from "@/modules/sales/service";
import { Badge, Card, Notice } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { taxRateAction, taxSettingsAction } from "../../sales/actions";

export const metadata = { title: "Tax settings" };
const KIND = [{ value: "standard", label: "Standard (taxed)" }, { value: "zero", label: "Zero-rated (0%)" }, { value: "exempt", label: "Exempt" }];

export default async function TaxSettings({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!salesVisible(ctx) || !can(ctx, "settings.manage")) notFound();
  const t = await taxSettings(ctx);
  const ro = !!ctx.support, slug = ctx.org.slug;
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Card title="Tax registration" description="Used on your invoices. Register with MIRA before charging GST.">
          {ro ? <p className="text-[13px]">Read only.</p> : <GenericForm idPrefix="tax" action={taxSettingsAction.bind(null, slug)} submit="Save tax settings" fields={[
            { name: "taxTin", label: "Your TIN", defaultValue: t.taxTin, placeholder: "e.g. 1012345GST501" },
            { name: "defaultTaxRateId", label: "Default tax rate on new lines", type: "select", options: t.rates.filter((r) => r.active).map((r) => ({ value: r.id, label: r.name })), defaultValue: t.rates.find((r) => r.isDefault)?.id ?? "" },
            { name: "gstRegistered", label: "We are registered for GST (invoices become \"Tax invoice\" and can charge GST/TGST)", type: "checkbox", defaultChecked: t.gstRegistered, full: true },
            { name: "invoiceFooter", label: "Footer printed on invoices and statements", type: "textarea", defaultValue: t.invoiceFooter, placeholder: "e.g. Please pay to BML account 7730000123456 (Reef Light Electrical). Thank you!", full: true },
          ]} />}
        </Card>
        <Card title="Tax rates" pad={false} description="Each invoice line keeps the rate it was issued with, so changing a rate never alters past invoices.">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Code</th><th>Name</th><th className="text-right">Rate</th><th>Type</th><th>Status</th>{!ro && <th />}</tr></thead>
            <tbody>{t.rates.map((r) => (
              <tr key={r.id} className="align-top"><td className="font-medium">{r.code}</td><td>{r.name}{r.isDefault && <> <Badge tone="blue">Default</Badge></>}</td><td className="text-right num">{Number(r.rate)}%</td>
                <td>{KIND.find((k) => k.value === r.kind)?.label}</td><td>{r.active ? <Badge tone="green">Active</Badge> : <Badge>Off</Badge>}</td>
                {!ro && <td><details><summary className="link text-[12.5px] cursor-pointer">Edit</summary><div className="mt-2 w-72"><GenericForm idPrefix={`tr-${r.code}`} cols={1} action={taxRateAction.bind(null, slug, r.id)} submit="Save rate" fields={[
                  { name: "code", label: "Code", defaultValue: r.code }, { name: "name", label: "Name", defaultValue: r.name }, { name: "rate", label: "Rate %", defaultValue: String(Number(r.rate)) },
                  { name: "kind", label: "Type", type: "select", options: KIND, defaultValue: r.kind }, { name: "active", label: "Active", type: "checkbox", defaultChecked: r.active }]} /></div></details></td>}</tr>))}</tbody></table></div>
        </Card>
      </div>
      <div className="space-y-6">
        <Notice title="Maldives rates (checked December 2026)">General GST is 8% and Tourism GST (TGST) is 17%, as published by MIRA. If MIRA changes a rate, edit it here; past invoices keep their rate.</Notice>
        {!ro && <Card title="Add a rate"><GenericForm idPrefix="newrate" cols={1} action={taxRateAction.bind(null, slug, null)} submit="Add rate" resetOnSuccess fields={[
          { name: "code", label: "Code", placeholder: "e.g. GST6" }, { name: "name", label: "Name", placeholder: "e.g. GST 6% (old rate)" }, { name: "rate", label: "Rate %" },
          { name: "kind", label: "Type", type: "select", options: KIND, defaultValue: "standard" }, { name: "active", type: "hidden", value: "on" }]} /></Card>}
      </div>
    </div>
  );
}
