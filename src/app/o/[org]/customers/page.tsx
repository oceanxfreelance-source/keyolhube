import Link from "next/link";
import { notFound } from "next/navigation";
import { Users } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listCustomers, salesVisible } from "@/modules/sales/service";
import { Badge, Card, EmptyState, Money, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveCustomerAction } from "../sales/actions";
import { customerFields } from "./fields";

export const metadata = { title: "Customers" };

export default async function Customers({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string; all?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!salesVisible(ctx)) notFound();
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const rows = await listCustomers(ctx, { q: sp.q?.slice(0, 100), active: sp.all ? undefined : true });
  const manage = can(ctx, "sales.manage") && !ctx.support;
  return (
    <>
      <PageHeader title="Customers" description="Who you sell to, what they owe and how late it is." crumbs={[{ label: "Overview", href: base }, { label: "Customers" }]} />
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className={manage ? "lg:col-span-2" : "lg:col-span-3"}>
          <form method="get" className="flex gap-2 mb-3">
            <input name="q" defaultValue={sp.q} placeholder="Search name, code or email" className="input" aria-label="Search" />
            <label className="flex items-center gap-1.5 text-[13px] whitespace-nowrap"><input type="checkbox" name="all" value="1" defaultChecked={!!sp.all} /> Include inactive</label>
            <button className="btn">Filter</button>
          </form>
          <Card pad={false}>
            {rows.length === 0 ? <EmptyState icon={<Users size={20} />} title="No customers yet">{manage ? "Add your first customer on the right." : null}</EmptyState> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Code</th><th>Name</th><th>Contact</th><th>Terms</th><th className="text-right">Owes you</th><th className="text-right">Overdue</th></tr></thead>
                <tbody>{rows.map((c) => (
                  <tr key={c.id}><td className="font-medium"><Link className="link" href={`${base}/customers/${c.id}`}>{c.code}</Link></td><td>{c.name}{!c.active && <> <Badge>Inactive</Badge></>}</td>
                    <td className="text-[12.5px]">{c.contactPerson ?? ""}{c.email ? <><br />{c.email}</> : null}</td><td>{c.paymentTermsDays} days</td>
                    <td className="text-right"><Money v={c.outstanding} /></td><td className="text-right">{Number(c.overdue) > 0 ? <Money v={c.overdue} className="text-danger font-semibold" /> : "—"}</td></tr>))}</tbody></table></div>
            )}
          </Card>
        </div>
        {manage && <Card title="Add customer"><GenericForm idPrefix="cus" cols={1} action={saveCustomerAction.bind(null, ctx.org.slug, null)} submit="Add customer" fields={customerFields()} /></Card>}
      </div>
    </>
  );
}
