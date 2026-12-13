import { notFound, redirect } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getDoc, KIND_LABEL, salesFormOptions, salesVisible } from "@/modules/sales/service";
import { Card, PageHeader } from "@/ui/core";
import { saveDocAction } from "../../actions";
import { SalesForm } from "../../SalesForm";

export default async function EditSalesDoc({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (!salesVisible(ctx) || !can(ctx, "sales.manage") || ctx.support) notFound();
  const d = await getDoc(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const base = `/o/${ctx.org.slug}`;
  if (d.doc.status !== "draft") redirect(`${base}/sales/${id}`);
  const o = await salesFormOptions(ctx);
  const customers = o.customers.some((c) => c.id === d.customer.id) ? o.customers : [...o.customers, { id: d.customer.id, code: d.customer.code, name: d.customer.name, terms: d.customer.paymentTermsDays }];
  const label = `${KIND_LABEL[d.doc.kind]} ${d.doc.number ?? "(draft)"}`;
  return (
    <>
      <PageHeader title={`Edit ${label.toLowerCase()}`} crumbs={[{ label: "Sales", href: `${base}/sales` }, { label, href: `${base}/sales/${id}` }, { label: "Edit" }]}
        description={d.doc.kind === "credit_note" ? "Keep only what you are crediting: remove lines, lower quantities or prices. It cannot be more than the invoice's unpaid balance." : undefined} />
      <Card>
        <SalesForm action={saveDocAction.bind(null, ctx.org.slug, d.doc.kind === "quote" ? "quote" : "invoice", id)} kind={d.doc.kind} currency={d.doc.currency} submit="Save changes" lockCustomer={d.doc.kind === "credit_note"}
          customers={customers} products={o.products} rates={o.rates} gstRegistered={o.gstRegistered}
          initial={{ customerId: d.doc.customerId, issueDate: d.doc.issueDate, dueDate: d.doc.dueDate ?? "", validUntil: d.doc.validUntil ?? "", reference: d.doc.reference ?? "", notes: d.doc.notes ?? "", internalNotes: d.doc.internalNotes ?? "",
            lines: d.lines.map((l) => ({ productId: l.productId ?? "", description: l.description, quantity: String(Number(l.quantity)), unit: l.unit, unitPrice: l.unitPrice, discountPct: Number(l.discountPct) ? String(Number(l.discountPct)) : "", taxRateId: l.taxRateId ?? "" })) }} />
      </Card>
    </>
  );
}
