import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { salesFormOptions, salesVisible } from "@/modules/sales/service";
import { Card, Notice, PageHeader } from "@/ui/core";
import { saveDocAction } from "../actions";
import { SalesForm } from "../SalesForm";

export const metadata = { title: "New sales document" };

export default async function NewSalesDoc({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ kind?: string; customer?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!salesVisible(ctx) || !can(ctx, "sales.manage") || ctx.support) notFound();
  const sp = await searchParams;
  const kind = sp.kind === "quote" ? "quote" : "invoice";
  const base = `/o/${ctx.org.slug}`;
  const o = await salesFormOptions(ctx);
  const defaultRate = o.gstRegistered ? (o.rates.find((r) => r.isDefault)?.id ?? "") : "";
  const title = kind === "quote" ? "New quote" : "New invoice";
  return (
    <>
      <PageHeader title={title} description={kind === "invoice" ? "Saved as a draft. It gets its permanent number when you issue it." : "Quotes are numbered straight away and can be turned into an invoice when accepted."}
        crumbs={[{ label: "Sales", href: `${base}/sales` }, { label: title }]} />
      {o.customers.length === 0 ? <Notice tone="amber" title="Add a customer first">Go to <a className="link" href={`${base}/customers`}>Customers</a> and add who you are selling to.</Notice> : (
        <Card>
          <SalesForm action={saveDocAction.bind(null, ctx.org.slug, kind, null)} kind={kind} currency={ctx.org.baseCurrency} submit={kind === "quote" ? "Save quote" : "Save draft invoice"}
            customers={o.customers} products={o.products} rates={o.rates} gstRegistered={o.gstRegistered}
            initial={{ customerId: o.customers.some((c) => c.id === sp.customer) ? sp.customer! : "", issueDate: new Date().toISOString().slice(0, 10), dueDate: "", validUntil: "", reference: "", notes: "", internalNotes: "",
              lines: [{ productId: "", description: "", quantity: "1", unit: "each", unitPrice: "", discountPct: "", taxRateId: defaultRate }] }} />
        </Card>
      )}
    </>
  );
}
