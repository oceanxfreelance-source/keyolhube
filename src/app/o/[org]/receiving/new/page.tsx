import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { receivable } from "@/modules/orders/service";
import { Card, EmptyState, PageHeader } from "@/ui/core";
import { receiptAction } from "../../purchase-orders/actions";
import { ReceiptForm } from "../ReceiptForm";

export default async function NewReceipt({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ po?: string; request?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Record goods received" crumbs={[{ label: "Goods receiving", href: `${base}/receiving` }, { label: "New receipt" }]} />;
  const uuidRe = /^[0-9a-f-]{36}$/;
  const target = sp.po && uuidRe.test(sp.po) ? { poId: sp.po } : sp.request && uuidRe.test(sp.request) ? { requestId: sp.request } : null;
  if (!target || !can(ctx, "receiving.record") || ctx.support) return <>{header}<Card><EmptyState title="Choose a purchase order or request to receive against." /></Card></>;
  const rows = await receivable(ctx, target);
  const back = target.poId ? `${base}/purchase-orders/${target.poId}` : `${base}/requests/${target.requestId}`;
  return <>{header}<Card><ReceiptForm action={receiptAction.bind(null, ctx.org.slug, target, back)} rows={rows} /></Card></>;
}
