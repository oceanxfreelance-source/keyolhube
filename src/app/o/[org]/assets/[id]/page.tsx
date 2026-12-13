import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { fmt } from "@/lib/money";
import { can } from "@/modules/access/context";
import { attachmentsFor } from "@/modules/attachments/service";
import { ASSET_STATUS_LABEL, assetFormOptions, CONDITION_LABEL, DISPOSAL_LABEL, getAsset } from "@/modules/assets/service";
import { Attachments } from "@/ui/Attachments";
import { Card, formatDate, formatDateTime, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { assetLogAction, assetStatusAction, disposeAssetAction, transferAssetAction, updateAssetAction } from "../actions";
import { assetFields } from "../fields";

const TONE: Record<string, string> = { in_use: "approved", in_storage: "submitted", under_repair: "pending", lost: "rejected", disposed: "cancelled" };
type Ev = { eventType: string; details: Record<string, unknown>; note: string | null; cost: string | null };
type Loc = { department?: string | null; location?: string | null; custodian?: string | null };
const where = (l: Loc | undefined) => [l?.department, l?.location, l?.custodian].filter(Boolean).join(" · ") || "unassigned";

function describe(e: Ev, c: string): string {
  const d = e.details;
  switch (e.eventType) {
    case "registered": return `Registered at a cost of ${fmt(String(d.cost ?? "0"), c)}`;
    case "transferred": return `Moved from ${where(d.from as Loc)} to ${where(d.to as Loc)}`;
    case "status_changed": return `Status changed from ${ASSET_STATUS_LABEL[d.from as keyof typeof ASSET_STATUS_LABEL] ?? d.from} to ${ASSET_STATUS_LABEL[d.to as keyof typeof ASSET_STATUS_LABEL] ?? d.to}`;
    case "maintenance": return `Maintenance${e.cost ? ` · ${fmt(e.cost, c)}` : ""}`;
    case "note": return "Note";
    case "disposed": return `Disposed: ${DISPOSAL_LABEL[d.method as keyof typeof DISPOSAL_LABEL] ?? d.method}. Book value ${fmt(String(d.netBookValue), c)}, proceeds ${fmt(String(d.proceeds), c)}, ${Number(d.gainLoss) >= 0 ? "gain" : "loss"} ${fmt(String(d.gainLoss).replace("-", ""), c)}`;
    case "updated": return `Details edited: ${Object.keys((d.after as object) ?? {}).join(", ") || "no changes"}`;
    default: return e.eventType;
  }
}

export default async function AssetPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`;
  if (!ctx.features.has("fixed_assets")) notFound();
  const data = await getAsset(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const { asset: a, dep } = data;
  const c = ctx.org.baseCurrency, tz = ctx.org.timeZone;
  const manage = can(ctx, "assets.manage") && !ctx.support && a.status !== "disposed";
  const dispose = can(ctx, "assets.dispose") && !ctx.support && a.status !== "disposed";
  const [opts, files] = await Promise.all([assetFormOptions(ctx), attachmentsFor(ctx, "asset", a.id)]);
  const today = new Date().toISOString().slice(0, 10);
  const warrantyLeft = a.warrantyUntil && a.warrantyUntil >= today;
  return (
    <>
      <PageHeader title={`${a.tag} · ${a.name}`} description={[a.category, data.department?.name, a.location].filter(Boolean).join(" · ")} crumbs={[{ label: "Asset inventory", href: `${base}/assets` }, { label: a.tag }]}
        actions={<StatusBadge status={TONE[a.status] ?? "draft"} label={ASSET_STATUS_LABEL[a.status]} />} />
      {a.status === "disposed" && <div className="mb-4"><Notice tone="amber" title={`Disposed on ${formatDate(a.disposedOn!, tz)} · ${DISPOSAL_LABEL[a.disposalMethod!]}`}>{a.disposalReason}{a.disposalProceeds ? ` Proceeds: ${fmt(a.disposalProceeds, c)}.` : ""} The record is kept for audit and can no longer be changed.</Notice></div>}
      {a.status === "lost" && <div className="mb-4"><Notice tone="red" title="Marked as missing">Find it and set it back to “In use”, or record a write-off below.</Notice></div>}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Value" description={a.depreciationMethod === "none" ? "This asset is not depreciated." : `Straight line over ${+(dep.lifeMonths! / 12).toFixed(2)} years · ${fmt(dep.monthly, c)} a month`}>
            <div className="grid sm:grid-cols-3 gap-4 mb-5">
              <div><div className="text-[12px] text-ink-3">Cost</div><div className="text-[20px] font-semibold"><Money v={a.cost} c={c} /></div></div>
              <div><div className="text-[12px] text-ink-3">Depreciated so far</div><div className="text-[20px] font-semibold"><Money v={dep.accumulated} c={c} /></div></div>
              <div><div className="text-[12px] text-ink-3">{a.status === "disposed" ? "Book value at disposal" : "Book value today"}</div><div className="text-[20px] font-semibold text-accent"><Money v={dep.netBookValue} c={c} /></div></div>
            </div>
            {a.depreciationMethod !== "none" && <>
              <div className="h-2.5 rounded-full bg-surface-2 overflow-hidden" role="img" aria-label={`${dep.monthsElapsed} of ${dep.lifeMonths} months of useful life used`}>
                <div className="h-full rounded-full bg-gradient-to-r from-accent to-teal" style={{ width: `${Math.min(100, (dep.monthsElapsed / (dep.lifeMonths || 1)) * 100)}%` }} />
              </div>
              <p className="text-[12.5px] text-ink-3 mt-2">{dep.monthsElapsed} of {dep.lifeMonths} months used{dep.fullyDepreciatedOn ? ` · fully depreciated ${dep.fullyDepreciated ? "since" : "on"} ${formatDate(dep.fullyDepreciatedOn, tz)}` : ""}{Number(a.residualValue) > 0 ? ` · residual value ${fmt(a.residualValue, c)}` : ""}.</p>
            </>}
            {data.schedule.length > 0 && (
              <details className="mt-4"><summary className="cursor-pointer text-[13px] link">Depreciation schedule by year</summary>
                <table className="table mt-2"><thead><tr><th>Year</th><th className="text-right">Charge</th><th className="text-right">Book value at year end</th></tr></thead>
                  <tbody>{data.schedule.map((r) => <tr key={r.year}><td>{r.year}</td><td className="text-right"><Money v={r.charge} /></td><td className="text-right"><Money v={r.closing} /></td></tr>)}</tbody></table>
              </details>
            )}
          </Card>
          <Card title="Details">
            {manage ? <GenericForm idPrefix="asset" action={updateAssetAction.bind(null, ctx.org.slug, a.id)} submit="Save changes" fields={assetFields(opts, { ...a, requestNumber: data.request?.number ?? "" })} /> : (
              <dl className="grid sm:grid-cols-2 gap-3 text-[13.5px]">{([["Serial / registration", a.serialNo], ["Condition", CONDITION_LABEL[a.condition]], ["Custodian", a.custodian], ["Location", a.location], ["Acquired", formatDate(a.acquiredOn, tz)], ["Supplier", data.supplier?.name], ["Warranty until", a.warrantyUntil ? formatDate(a.warrantyUntil, tz) : null], ["Reference", a.reference], ["Notes", a.description]] as const).map(([k, v]) => <div key={k}><dt className="text-ink-3 text-[12px]">{k}</dt><dd>{v ?? "—"}</dd></div>)}</dl>
            )}
          </Card>
          <Card title="History" description="Every registration, move, status change, repair and disposal. These records cannot be edited.">
            <ol className="relative border-l border-line ml-1.5 space-y-4">
              {data.events.map(({ e, actor }) => (
                <li key={e.id} className="pl-4"><span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-accent" aria-hidden="true" />
                  <div className="text-[13.5px] font-medium">{describe(e as Ev, c)}</div>
                  {e.note && <div className="text-[13px] text-ink-2 mt-0.5">{e.note}</div>}
                  <div className="text-[12px] text-ink-3 mt-0.5">{actor} · {formatDate(e.occurredOn, tz)}{e.occurredOn !== e.createdAt.toISOString().slice(0, 10) ? ` (recorded ${formatDateTime(e.createdAt, tz)})` : ""}</div>
                </li>))}
            </ol>
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="At a glance">
            <dl className="text-[13px] space-y-2">
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Department</dt><dd className="text-right">{data.department?.name ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Custodian</dt><dd className="text-right">{a.custodian ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Condition</dt><dd>{CONDITION_LABEL[a.condition]}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Warranty</dt><dd>{a.warrantyUntil ? <>{warrantyLeft ? "Until" : "Ended"} {formatDate(a.warrantyUntil, tz)}</> : "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Maintenance spent</dt><dd><Money v={data.maintenanceCost} c={c} /></dd></div>
              {data.request && <div className="flex justify-between gap-3"><dt className="text-ink-3">Bought through</dt><dd><Link className="link" href={`${base}/requests/${data.request.id}`}>{data.request.number}</Link></dd></div>}
              {data.supplier && <div className="flex justify-between gap-3"><dt className="text-ink-3">Supplier</dt><dd>{can(ctx, "suppliers.view") ? <Link className="link" href={`${base}/suppliers/${data.supplier.id}`}>{data.supplier.name}</Link> : data.supplier.name}</dd></div>}
            </dl>
          </Card>
          {manage && <Card title="Move or reassign" description="Record a change of department, location or the person responsible.">
            <GenericForm idPrefix="mv" cols={1} resetOnSuccess action={transferAssetAction.bind(null, ctx.org.slug, a.id)} submit="Record move" fields={[
              { name: "departmentId", label: "Department", type: "select", defaultValue: a.departmentId ?? "", options: [{ value: "", label: "Not assigned" }, ...opts.departments.map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` }))] },
              { name: "location", label: "Location", defaultValue: a.location }, { name: "custodian", label: "Custodian", defaultValue: a.custodian },
              { name: "occurredOn", label: "Date", type: "date", defaultValue: today }, { name: "note", label: "Note", type: "textarea" },
            ]} />
          </Card>}
          {manage && <Card title="Change status">
            <GenericForm idPrefix="st" cols={1} resetOnSuccess action={assetStatusAction.bind(null, ctx.org.slug, a.id)} submit="Change status" fields={[
              { name: "status", label: "New status", type: "select", defaultValue: a.status === "in_use" ? "under_repair" : "in_use", options: (["in_use", "in_storage", "under_repair", "lost"] as const).filter((s) => s !== a.status).map((s) => ({ value: s, label: ASSET_STATUS_LABEL[s] })) },
              { name: "note", label: "Note", type: "textarea", hint: "Required for repairs and missing items" },
            ]} />
          </Card>}
          {manage && <Card title="Log maintenance or a note">
            <GenericForm idPrefix="lg" cols={1} resetOnSuccess action={assetLogAction.bind(null, ctx.org.slug, a.id)} submit="Add to history" fields={[
              { name: "kind", label: "Type", type: "select", options: [{ value: "maintenance", label: "Maintenance / repair" }, { value: "note", label: "Note (e.g. stock check)" }] },
              { name: "occurredOn", label: "Date", type: "date", defaultValue: today }, { name: "cost", label: "Cost (maintenance)", type: "money" },
              { name: "note", label: "Details", type: "textarea" },
            ]} />
          </Card>}
          <Attachments slug={ctx.org.slug} type="asset" subjectId={a.id} rows={files} canUpload={can(ctx, "assets.manage") && !ctx.support} title="Photos & documents" kinds={[{ value: "photo", label: "Photo" }, { value: "invoice", label: "Invoice / receipt" }, { value: "warranty", label: "Warranty" }, { value: "other", label: "Other" }]} />
          {dispose && <Card title="Dispose of this asset" description="Sold, scrapped, donated or written off. This cannot be undone.">
            <GenericForm idPrefix="dp" cols={1} danger action={disposeAssetAction.bind(null, ctx.org.slug, a.id)} submit="Record disposal" fields={[
              { name: "disposedOn", label: "Date", type: "date", defaultValue: today },
              { name: "method", label: "How", type: "select", options: [{ value: "", label: "Choose…" }, ...Object.entries(DISPOSAL_LABEL).map(([value, label]) => ({ value, label }))] },
              { name: "proceeds", label: "Sale proceeds", type: "money", hint: "Only if sold" },
              { name: "reason", label: "Reason and approval reference", type: "textarea", hint: "At least 10 characters, e.g. board decision number" },
              { name: "confirm", label: "I understand this cannot be undone", type: "checkbox" },
            ]} />
          </Card>}
        </div>
      </div>
    </>
  );
}
