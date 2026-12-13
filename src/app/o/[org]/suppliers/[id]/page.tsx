import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { attachmentsFor } from "@/modules/attachments/service";
import { getSupplier } from "@/modules/suppliers/service";
import { Attachments } from "@/ui/Attachments";
import { Card, formatDate, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { bankAction, revealAction, saveSupplierAction, statusAction } from "../actions";
import { supplierFields } from "../fields";
import { RevealBank } from "./Reveal";

export default async function SupplierPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`;
  const { supplier: s, quotes } = await getSupplier(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const manage = can(ctx, "suppliers.manage") && !ctx.support;
  const bank = can(ctx, "suppliers.bank_details");
  const files = await attachmentsFor(ctx, "supplier", s.id);
  return (
    <>
      <PageHeader title={`${s.code} · ${s.name}`} description={[s.legalName, s.category].filter(Boolean).join(" · ") || undefined} crumbs={[{ label: "Suppliers", href: `${base}/suppliers` }, { label: s.code }]}
        actions={<StatusBadge status={s.status === "blocked" ? "suspended" : s.status} label={s.status} />} />
      {s.status !== "active" && s.statusReason && <div className="mb-4"><Notice tone={s.status === "blocked" ? "red" : "amber"} title={s.status === "blocked" ? "Blocked supplier" : "Inactive supplier"}>{s.statusReason}</Notice></div>}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Details">
            {manage ? <GenericForm idPrefix="sup" action={saveSupplierAction.bind(null, ctx.org.slug, s.id)} submit="Save" fields={supplierFields(s)} /> : (
              <dl className="grid sm:grid-cols-2 gap-3 text-[13.5px]">{([["Registration", s.registrationNo], ["Tax / GST", s.taxNo], ["Contact", s.contactPerson], ["Email", s.email], ["Phone", s.phone], ["Payment terms", s.paymentTerms], ["Address", s.address]] as const).map(([k, v]) => <div key={k}><dt className="text-ink-3 text-[12px]">{k}</dt><dd>{v ?? "—"}</dd></div>)}</dl>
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
