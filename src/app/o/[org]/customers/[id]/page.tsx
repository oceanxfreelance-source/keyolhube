import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { customerStatement, getCustomer, KIND_LABEL, SALES_STATUS_LABEL, salesVisible } from "@/modules/sales/service";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, formatDate, Money, PageHeader, StatCard } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { customerActiveAction, saveCustomerAction } from "../../sales/actions";
import { salesTone } from "../../sales/tone";
import { customerFields } from "../fields";

export default async function Customer({ params, searchParams }: { params: Promise<{ org: string; id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (!salesVisible(ctx)) notFound();
  const sp = await searchParams;
  const d = await getCustomer(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const c = d.customer;
  const base = `/o/${ctx.org.slug}`, tz = ctx.org.timeZone, cur = ctx.org.baseCurrency;
  const today = new Date().toISOString().slice(0, 10);
  const valid = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const from = valid(sp.from) ?? `${today.slice(0, 4)}-01-01`, to = valid(sp.to) ?? today;
  const st = await customerStatement(ctx, id, { from, to });
  const manage = can(ctx, "sales.manage") && !ctx.support;
  return (
    <>
      <PageHeader title={`${c.name}`} description={`${c.code}${c.tin ? ` · TIN ${c.tin}` : ""} · ${c.paymentTermsDays} days terms`} crumbs={[{ label: "Customers", href: `${base}/customers` }, { label: c.code }]}
        actions={<div className="flex gap-2">
          {manage && c.active && <Link className="btn btn-sm" href={`${base}/sales/new?kind=quote&customer=${c.id}`}>New quote</Link>}
          {manage && c.active && <Link className="btn btn-sm btn-primary" href={`${base}/sales/new?kind=invoice&customer=${c.id}`}>New invoice</Link>}
          {manage && <ActionButton className="btn btn-sm btn-ghost" label={c.active ? "Deactivate" : "Reactivate"} action={customerActiveAction.bind(null, ctx.org.slug, c.id, !c.active)} />}
        </div>} />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <StatCard label="Owes you" value={<Money v={d.outstanding} c={cur} />} />
        <StatCard label="Overdue" value={<Money v={d.overdue} c={cur} />} tone={Number(d.overdue) > 0 ? "red" : "green"} />
        <StatCard label="Credit limit" value={c.creditLimit ? <Money v={c.creditLimit} c={cur} /> : "None"} tone="violet" hint={c.creditLimit && Number(d.outstanding) > Number(c.creditLimit) ? "Over the limit" : undefined} />
      </div>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Statement" description={`${formatDate(from, tz)} to ${formatDate(to, tz)}`} pad={false}
            actions={<a className="btn btn-sm" href={`/api/orgs/${ctx.org.slug}/customers/${c.id}/statement?from=${from}&to=${to}`} target="_blank" rel="noopener">Statement PDF</a>}>
            <form method="get" className="flex flex-wrap items-end gap-2 px-5 pt-4">
              <label className="text-[12.5px]">From <input type="date" name="from" defaultValue={from} className="input h-9" /></label>
              <label className="text-[12.5px]">To <input type="date" name="to" defaultValue={to} className="input h-9" /></label>
              <button className="btn btn-sm">Show</button>
            </form>
            <div className="overflow-x-auto mt-3"><table className="table"><thead><tr><th>Date</th><th>Type</th><th>Ref</th><th className="text-right">Charges</th><th className="text-right">Payments / credits</th><th className="text-right">Balance</th></tr></thead>
              <tbody>
                <tr><td colSpan={5} className="text-ink-3">Opening balance</td><td className="text-right"><Money v={st.opening} /></td></tr>
                {st.lines.map((l, i) => <tr key={i}><td>{formatDate(l.date, tz)}</td><td>{l.type}</td><td>{l.ref}{l.detail ? <span className="text-ink-3"> · {l.detail}</span> : null}</td><td className="text-right">{l.debit ? <Money v={l.debit} /> : ""}</td><td className="text-right">{l.credit ? <Money v={l.credit} /> : ""}</td><td className="text-right"><Money v={l.balance} /></td></tr>)}
                <tr><td colSpan={5} className="font-semibold">Closing balance ({cur})</td><td className="text-right font-semibold"><Money v={st.closing} /></td></tr>
              </tbody></table></div>
          </Card>
          <Card title="Documents" pad={false}>
            {d.docs.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No quotes or invoices yet.</p> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Document</th><th>Date</th><th>Status</th><th className="text-right">Total</th></tr></thead>
                <tbody>{d.docs.map((x) => {
                  const overdue = x.kind === "invoice" && ["issued", "partially_paid"].includes(x.status) && (x.dueDate ?? x.issueDate) < today;
                  return <tr key={x.id}><td><Link className="link" href={`${base}/sales/${x.id}`}>{KIND_LABEL[x.kind]} {x.number ?? "(draft)"}</Link></td><td>{formatDate(x.issueDate, tz)}</td><td><Badge tone={salesTone(x.status, overdue)}>{overdue ? "Overdue" : SALES_STATUS_LABEL[x.status]}</Badge></td><td className="text-right"><Money v={x.total} /></td></tr>;
                })}</tbody></table></div>
            )}
          </Card>
        </div>
        <Card title={manage ? "Details" : "Details (read only)"}>
          {manage ? <GenericForm idPrefix="cus" cols={1} action={saveCustomerAction.bind(null, ctx.org.slug, c.id)} submit="Save customer" fields={customerFields({ ...c })} /> : (
            <dl className="space-y-2 text-[13px]">{[["Contact", c.contactPerson], ["Email", c.email], ["Phone", c.phone], ["Address", c.address]].map(([k, v]) => <div key={k}><dt className="text-ink-3">{k}</dt><dd>{v ?? "—"}</dd></div>)}</dl>
          )}
        </Card>
      </div>
    </>
  );
}
