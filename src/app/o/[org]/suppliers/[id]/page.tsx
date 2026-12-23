import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { attachmentsFor } from "@/modules/attachments/service";
import { getSupplier } from "@/modules/suppliers/service";
import { supplierScorecard } from "@/modules/suppliers/performance";
import { METRICS } from "@/modules/suppliers/score";
import { gradeLabel, GradeBadge, MeasureBars, Stars } from "../ScoreParts";
import { Attachments } from "@/ui/Attachments";
import { Badge, Card, formatDate, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { bankAction, revealAction, saveSupplierAction, statusAction } from "../actions";
import { supplierFields } from "../fields";
import { RevealBank } from "./Reveal";

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ org: string; id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { org, id } = await params;
  const sp = await searchParams;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`;
  const { supplier: s, quotes } = await getSupplier(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const manage = can(ctx, "suppliers.manage") && !ctx.support;
  const bank = can(ctx, "suppliers.bank_details");
  const files = await attachmentsFor(ctx, "supplier", s.id);
  const { period, card, problems, reviews } = await supplierScorecard(ctx, s.id, sp);
  const help = Object.fromEntries(METRICS.map((m) => [m.key, m.help]));
  const council = ctx.org.type === "council";
  const measures = council ? card.measures.filter((m) => ["price", "response", "ratings"].includes(m.key)) : card.measures;
  const KIND = { late: { label: "Late delivery", tone: "amber" }, rejected: { label: "Goods rejected", tone: "red" }, discrepancy: { label: "Invoice mismatch", tone: "amber" } } as const;
  return (
    <>
      <PageHeader title={`${s.code} · ${s.name}`} description={[s.legalName, s.category].filter(Boolean).join(" · ") || undefined} crumbs={[{ label: "Suppliers", href: `${base}/suppliers` }, { label: s.code }]}
        actions={<StatusBadge status={s.status === "blocked" ? "suspended" : s.status} label={s.status} />} />
      {s.status !== "active" && s.statusReason && <div className="mb-4"><Notice tone={s.status === "blocked" ? "red" : "amber"} title={s.status === "blocked" ? "Blocked supplier" : "Inactive supplier"}>{s.statusReason}</Notice></div>}
      <section id="scorecard" className="mb-6 scroll-mt-20">
        <Card title="Performance scorecard" description={`${period.from} to ${period.to}. Calculated from recorded purchases and staff ratings.`}
          actions={<form method="get" className="flex items-center gap-1.5"><input type="date" name="from" defaultValue={period.from} aria-label="From" className="input h-8 w-36 text-[12.5px]" /><input type="date" name="to" defaultValue={period.to} aria-label="To" className="input h-8 w-36 text-[12.5px]" /><button className="btn h-8">Show</button></form>}>
          <div className="grid lg:grid-cols-[220px_1fr_1fr] gap-8 items-start">
            <div>
              <GradeBadge grade={card.grade} score={card.score} size="lg" />
              {card.grade && <p className="mt-2 text-[13px] font-medium">{gradeLabel(card.grade)}</p>}
              <dl className="mt-4 space-y-1.5 text-[12.5px]">
                {!council && <div className="flex justify-between gap-3"><dt className="text-ink-3">Purchase orders</dt><dd className="num">{card.orders}</dd></div>}
                {!council && <div className="flex justify-between gap-3"><dt className="text-ink-3">Spend</dt><dd><Money v={card.spend} /></dd></div>}
                <div className="flex justify-between gap-3"><dt className="text-ink-3">Quotes selected</dt><dd className="num">{card.wins}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-3">Lowest quote</dt><dd className="num">{card.lowestQuotes} of {card.raw.priceSamples}</dd></div>
                {!council && card.daysLateAvg != null && <div className="flex justify-between gap-3"><dt className="text-ink-3">Average days late</dt><dd className="num">{card.daysLateAvg}</dd></div>}
                <div className="flex justify-between gap-3"><dt className="text-ink-3">Staff rating</dt><dd><Stars value={card.raw.ratingAvg} /></dd></div>
              </dl>
            </div>
            <MeasureBars measures={measures} help={help} />
            <div>
              <h3 className="text-[13px] font-semibold mb-2">{council ? "Recent ratings" : "What lowered the score"}</h3>
              {!council && (problems.length === 0 ? <p className="text-[13px] text-ink-3">No late deliveries, rejected goods or invoice mismatches in this period.</p> : (
                <ul className="space-y-2.5">{problems.slice(0, 8).map((p, i) => (
                  <li key={i} className="text-[12.5px]"><div className="flex items-center gap-2"><Badge tone={KIND[p.kind].tone}>{KIND[p.kind].label}</Badge>{p.href ? <Link className="link num" href={p.href}>{p.ref}</Link> : <span className="num">{p.ref}</span>}</div><p className="mt-1 text-ink-2">{p.detail}</p></li>
                ))}</ul>
              ))}
              {council && (reviews.length === 0 ? <p className="text-[13px] text-ink-3">No ratings yet. Rate a supplier from the request page once it has been selected.</p> : null)}
            </div>
          </div>
        </Card>
      </section>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Details">
            {manage ? <GenericForm idPrefix="sup" action={saveSupplierAction.bind(null, ctx.org.slug, s.id)} submit="Save" fields={supplierFields(s)} /> : (
              <dl className="grid sm:grid-cols-2 gap-3 text-[13.5px]">{([["Registration", s.registrationNo], ["Tax / GST", s.taxNo], ["Contact", s.contactPerson], ["Email", s.email], ["Phone", s.phone], ["Payment terms", s.paymentTerms], ["Address", s.address]] as const).map(([k, v]) => <div key={k}><dt className="text-ink-3 text-[12px]">{k}</dt><dd>{v ?? "—"}</dd></div>)}</dl>
            )}
          </Card>
          <Card title="Staff ratings" description="Given after a purchase. Ratings cannot be edited or deleted." pad={false}>
            {reviews.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No ratings yet. {council ? "Rate the supplier from a request once it has been selected." : "Rate the supplier from a purchase order once it has been issued."}</p> : (
              <ul className="divide-y divide-line">{reviews.map((r) => (
                <li key={r.id} className="p-4 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{r.reviewer}</span><span className="text-[12px] text-ink-3">{r.po ?? r.request ?? ""} · {formatDate(r.created_at, ctx.org.timeZone)}</span></div>
                  <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-ink-2"><span>Quality <Stars value={r.quality} size={12} /></span><span>Delivery <Stars value={r.delivery} size={12} /></span><span>Service <Stars value={r.service} size={12} /></span></div>
                  {r.comment && <p className="mt-1.5 text-ink-2">{r.comment}</p>}
                </li>
              ))}</ul>
            )}
          </Card>
          <Card title="Quotation history" pad={false}>
            {quotes.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No quotations yet.</p> : (
              <table className="table"><thead><tr><th>RFQ</th><th>Date</th><th className="text-right">Total</th><th>Result</th></tr></thead>
                <tbody>{quotes.map(({ q, rfq, rfqId }) => <tr key={q.id}><td>{can(ctx, "procurement.process") || can(ctx, "quotations.decide") ? <Link className="link" href={`${base}/procurement/rfq/${rfqId}`}>{rfq}</Link> : rfq}</td><td>{formatDate(q.quoteDate, ctx.org.timeZone)}</td><td className="text-right"><Money v={q.total} c={q.currency} /></td><td><StatusBadge status={q.status === "selected" ? "approved" : q.status === "not_selected" ? "cancelled" : "pending"} label={q.status.replace("_", " ")} /></td></tr>)}</tbody></table>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Bank details" description="Encrypted at rest. Viewing the full details is recorded in the audit log.">
            <p className="text-[13px] mb-3">{s.hasBankDetails ? <>Account <span className="num">{s.bankAccountHint}</span></> : "Not recorded."}</p>
            {bank && s.hasBankDetails && <RevealBank action={revealAction.bind(null, ctx.org.slug, s.id)} />}
            {bank && !ctx.support && <details className="mt-3"><summary className="cursor-pointer text-[13px] link">{s.hasBankDetails ? "Replace bank details" : "Add bank details"}</summary><div className="mt-3">
              <GenericForm idPrefix="bank" cols={1} resetOnSuccess action={bankAction.bind(null, ctx.org.slug, s.id)} submit="Save bank details" fields={[{ name: "bankName", label: "Bank" }, { name: "accountName", label: "Account name" }, { name: "accountNumber", label: "Account number" }, { name: "swift", label: "SWIFT (optional)" }]} />
            </div></details>}
          </Card>
          {manage && <Card title="Status">
            {s.status !== "active" && <GenericForm idPrefix="act" cols={1} action={statusAction.bind(null, ctx.org.slug, s.id, "active")} submit="Reactivate" fields={[{ name: "reason", label: "Note (optional)" }]} />}
            {s.status === "active" && <div className="space-y-4">
              <GenericForm idPrefix="ina" cols={1} action={statusAction.bind(null, ctx.org.slug, s.id, "inactive")} submit="Mark inactive" fields={[{ name: "reason", label: "Reason" }]} />
              <GenericForm idPrefix="blk" cols={1} danger action={statusAction.bind(null, ctx.org.slug, s.id, "blocked")} submit="Block supplier" fields={[{ name: "reason", label: "Reason for blocking" }]} />
            </div>}
          </Card>}
          <Attachments slug={ctx.org.slug} type="supplier" subjectId={s.id} rows={files} canUpload={manage} title="Documents" kinds={[{ value: "registration", label: "Registration certificate" }, { value: "tax", label: "Tax / GST certificate" }, { value: "contract", label: "Contract" }, { value: "other", label: "Other" }]} />
        </div>
      </div>
    </>
  );
}
