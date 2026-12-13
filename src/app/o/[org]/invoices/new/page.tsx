import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { invoiceablePo } from "@/modules/invoices/service";
import { Card, EmptyState, Notice, PageHeader } from "@/ui/core";
import { enterInvoiceAction } from "../actions";
import { InvoiceForm } from "../InvoiceForm";

export const metadata = { title: "Enter invoice" };

export default async function NewInvoice({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ po?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (ctx.org.type === "council" || !ctx.features.has("invoices")) notFound();
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Enter supplier invoice" crumbs={[{ label: "Invoices", href: `${base}/invoices` }, { label: "Enter invoice" }]} />;
  if (!sp.po || !/^[0-9a-f-]{36}$/.test(sp.po) || !can(ctx, "invoices.manage") || ctx.support) return <>{header}<Card><EmptyState title="Open an issued purchase order and choose “Enter invoice”." /></Card></>;
  const d = await invoiceablePo(ctx, sp.po);
  const header2 = <PageHeader title={`Enter invoice · ${d.po.number}`} description={`Supplier: ${d.supplier}`} crumbs={[{ label: "Invoices", href: `${base}/invoices` }, { label: "Enter invoice" }]} />;
  if (!["issued", "partially_received", "received", "closed"].includes(d.po.status)) return <>{header2}<Notice tone="amber">Invoices can only be entered against a purchase order that has been issued to the supplier.</Notice></>;
  return <>{header2}<Card><InvoiceForm action={enterInvoiceAction.bind(null, ctx.org.slug)} poId={d.po.id} currency={d.po.currency} lines={d.lines.map((l) => ({ id: l.id, description: l.description, unit: l.unit, quantity: l.quantity, unitPrice: l.unitPrice, receivedQty: l.receivedQty, invoiced: l.invoiced }))} /></Card></>;
}
