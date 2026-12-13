import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getStockItem, MOVEMENT_LABEL, qtyText, stockFormOptions } from "@/modules/stock/service";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, formatDate, Money, Notice, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { adjustStockAction, issueStockAction, receiveStockAction, saveStockItemAction, stockActiveAction } from "../actions";
import { stockItemFields } from "../fields";

export default async function StockItemPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`;
  if (!ctx.features.has("stock")) notFound();
  const { item: i, movements, byDept } = await getStockItem(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const opts = await stockFormOptions(ctx);
  const c = ctx.org.baseCurrency, tz = ctx.org.timeZone;
  const manage = can(ctx, "stock.manage") && !ctx.support;
  const issue = can(ctx, "stock.issue") && !ctx.support && i.active && Number(i.onHand) > 0;
  const today = new Date().toISOString().slice(0, 10);
  const depts = [{ value: "", label: "—" }, ...opts.departments.map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` }))];
  return (
    <>
      <PageHeader title={`${i.code} · ${i.name}`} description={[i.category, i.location].filter(Boolean).join(" · ") || undefined} crumbs={[{ label: "Stock", href: `${base}/stock` }, { label: i.code }]}
        actions={<div className="flex gap-2 items-center">{!i.active ? <Badge>Inactive</Badge> : i.low ? <Badge tone="red">Low stock</Badge> : <Badge tone="green">In stock</Badge>}
          {manage && <ActionButton label={i.active ? "Deactivate" : "Reactivate"} confirm={i.active ? "Deactivate this item? It will be hidden from the active list; its history is kept." : undefined} action={stockActiveAction.bind(null, ctx.org.slug, i.id, !i.active)} />}</div>} />
      {i.low && <div className="mb-4"><Notice tone="amber" title="Time to reorder">{qtyText(i.onHand)} {i.unit} left; the reorder level is {qtyText(i.reorderLevel)}.{i.reorderQty ? ` The usual order is ${qtyText(i.reorderQty)} ${i.unit}.` : ""}{can(ctx, "requests.create") && ctx.features.has("purchase_requests") ? <> <Link className="link" href={`${base}/requests/new`}>Raise a purchase request</Link>.</> : null}</Notice></div>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {([["On hand", <><span className="num">{qtyText(i.onHand)}</span> <span className="text-[15px] font-normal text-ink-3">{i.unit}</span></>], ["Average cost", <Money key="a" v={i.avgCost} c={c} />], ["Stock value", <Money key="v" v={i.value} c={c} />], ["Reorder level", Number(i.reorderLevel) > 0 ? `${qtyText(i.reorderLevel)} ${i.unit}` : "Not set"]] as const).map(([k, v]) => (
          <div key={k} className="card p-5"><div className="text-[12.5px] text-ink-3">{k}</div><div className="text-[22px] font-semibold mt-1">{v}</div></div>
        ))}
      </div>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Movements" description="Every delivery, issue and adjustment, newest first. The balance is kept by the database and can never go below zero." pad={false}>
            {movements.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No movements yet. Record the first delivery.</p> : (
              <div className="overflow-x-auto"><table className="table">
                <thead><tr><th>Date</th><th>Type</th><th>Details</th><th className="text-right">Qty</th><th className="text-right">Value</th><th className="text-right">Balance</th></tr></thead>
                <tbody>{movements.map(({ mv, by, dept, supplier }) => {
                  const out = mv.movementType === "issue" || Number(mv.quantity) < 0;
                  return (
                    <tr key={mv.id}>
                      <td className="whitespace-nowrap text-[12.5px]">{formatDate(mv.occurredOn, tz)}</td>
                      <td><Badge tone={mv.movementType === "receipt" ? "green" : mv.movementType === "issue" ? "blue" : "amber"}>{MOVEMENT_LABEL[mv.movementType]}</Badge></td>
                      <td className="text-[12.5px]">{mv.movementType === "receipt" ? [supplier, mv.reference].filter(Boolean).join(" · ") || "—" : mv.movementType === "issue" ? [dept, mv.issuedTo].filter(Boolean).join(" · ") : mv.note}
                        {mv.movementType !== "adjustment" && mv.note && <span className="block text-ink-3">{mv.note}</span>}<span className="block text-[11.5px] text-ink-3">by {by}</span></td>
                      <td className={`text-right num whitespace-nowrap ${out ? "text-danger" : "text-success"}`}>{out ? "−" : "+"}{qtyText(String(Math.abs(Number(mv.quantity))))}</td>
                      <td className="text-right"><Money v={mv.value} /></td>
                      <td className="text-right num">{qtyText(mv.balanceAfter)}</td>
                    </tr>);
                })}</tbody>
              </table></div>
            )}
          </Card>
          {byDept.length > 0 && <Card title="Used by department" description="Issues in the last 12 months." pad={false}>
            <table className="table"><thead><tr><th>Department</th><th className="text-right">Quantity</th><th className="text-right">Value</th></tr></thead>
              <tbody>{byDept.map((r) => <tr key={r.dept}><td>{r.dept}</td><td className="text-right num">{qtyText(r.q)} {i.unit}</td><td className="text-right"><Money v={r.v} /></td></tr>)}</tbody></table>
          </Card>}
          {manage && <Card title="Item details"><GenericForm idPrefix="stk" action={saveStockItemAction.bind(null, ctx.org.slug, i.id)} submit="Save" fields={stockItemFields(i)} /></Card>}
        </div>
        <div className="space-y-6">
          {issue && <Card title="Issue stock" description="Hand items out to a department or a person.">
            <GenericForm idPrefix="is" cols={1} resetOnSuccess action={issueStockAction.bind(null, ctx.org.slug, i.id)} submit="Issue" fields={[
              { name: "quantity", label: `Quantity (${i.unit})` }, { name: "departmentId", label: "Department", type: "select", options: depts },
              { name: "issuedTo", label: "Received by", placeholder: "Name of the person" }, { name: "occurredOn", label: "Date", type: "date", defaultValue: today },
              { name: "note", label: "Note", type: "textarea" },
            ]} />
          </Card>}
          {manage && i.active && <Card title="Receive stock" description="Record a delivery into the store.">
            <GenericForm idPrefix="rc" cols={1} resetOnSuccess action={receiveStockAction.bind(null, ctx.org.slug, i.id)} submit="Record delivery" fields={[
              { name: "quantity", label: `Quantity (${i.unit})` }, { name: "unitCost", label: `Cost per ${i.unit}`, type: "money" },
              ...(opts.suppliers.length ? [{ name: "supplierId", label: "Supplier", type: "select" as const, options: [{ value: "", label: "—" }, ...opts.suppliers.map((s) => ({ value: s.id, label: s.name }))] }] : []),
              { name: "reference", label: "Delivery note / invoice / PO", placeholder: "e.g. DN-1234 or VIYA PO" }, { name: "occurredOn", label: "Date", type: "date", defaultValue: today },
            ]} />
          </Card>}
          {manage && <Card title="Stock count adjustment" description="Correct the balance after a physical count, breakage or expiry. A reason is required.">
            <GenericForm idPrefix="ad" cols={1} resetOnSuccess action={adjustStockAction.bind(null, ctx.org.slug, i.id)} submit="Record adjustment" fields={[
              { name: "direction", label: "Change", type: "select", options: [{ value: "remove", label: "Remove (missing, damaged, expired)" }, { value: "add", label: "Add (found in count)" }] },
              { name: "quantity", label: `Quantity (${i.unit})` }, { name: "reason", label: "Reason", type: "textarea" }, { name: "occurredOn", label: "Date", type: "date", defaultValue: today },
            ]} />
          </Card>}
        </div>
      </div>
    </>
  );
}
