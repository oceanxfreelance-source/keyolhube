// Supplier performance: scorecards calculated from recorded purchases, plus staff ratings.
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { optionalText, parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { can } from "@/modules/access/context";
import { requireFeature, requirePermission, requireWrite } from "@/modules/access/guards";
import { emptyMetrics, scoreSupplier, type RawMetrics, type Score } from "./score";


const q = async <T>(tx: Tx, s: SQL) => (await tx.execute(s)).rows as T[];
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export type Period = { from: string; to: string };
/** Default period: the last 12 months up to today in the organisation's time zone. */
export function defaultPeriod(timeZone: string): Period {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1); d.setUTCDate(d.getUTCDate() + 1);
  return { from: d.toISOString().slice(0, 10), to: today };
}
export function cleanPeriod(timeZone: string, p: { from?: string; to?: string }): Period {
  const def = defaultPeriod(timeZone);
  const from = isoDate.safeParse(p.from).success ? p.from! : def.from;
  const to = isoDate.safeParse(p.to).success ? p.to! : def.to;
  return from <= to ? { from, to } : { from: to, to: from };
}

export type Scorecard = { supplierId: string; code: string; name: string; status: string; category: string | null; orders: number; spend: string; wins: number; daysLateAvg: number | null; lowestQuotes: number } & Score & { raw: RawMetrics };

/** Calculate scorecards for every supplier (or one) in the period. Runs inside a tenant transaction. */
export async function computeScorecards(tx: Tx, period: Period, timeZone: string, supplierId?: string): Promise<Scorecard[]> {
  const { from, to } = period;
  const only = (col: SQL) => (supplierId ? sql`and ${col} = ${supplierId}` : sql``);
  const sups = await q<{ id: string; code: string; name: string; status: string; category: string | null }>(tx, sql`select id, code, name, status, category from suppliers where true ${only(sql`id`)} order by name`);
  const map = new Map(sups.map((s) => [s.id, { raw: emptyMetrics(), orders: 0, spend: "0.00", wins: 0, daysLateAvg: null as number | null, lowestQuotes: 0 }]));
  const get = (id: string) => map.get(id);

  // On-time delivery: issued POs whose delivery date falls in the period and has passed (or that are already complete).
  for (const r of await q<{ supplier_id: string; due: number; on_time: number; late_days: string | null }>(tx, sql`
    with po as (
      select p.id, p.supplier_id, p.delivery_date, p.status,
        (select max(g.received_on) from goods_receipts g where g.po_id = p.id) as last_received
      from purchase_orders p
      where p.issued_at is not null and p.status <> 'cancelled' and p.delivery_date between ${from} and ${to} ${only(sql`p.supplier_id`)}
    ), judged as (
      select supplier_id,
        (status in ('received', 'closed') and last_received is not null and last_received <= delivery_date) as on_time,
        case when status in ('received', 'closed') and last_received is not null then (last_received - delivery_date)
             else (current_date - delivery_date) end as days_late
      from po
      where (status in ('received', 'closed') and last_received is not null) or delivery_date < current_date
    )
    select supplier_id, count(*)::int as due, count(*) filter (where on_time)::int as on_time,
      avg(days_late) filter (where not on_time and days_late > 0)::text as late_days
    from judged group by supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue;
    s.raw.poDue = r.due; s.raw.poOnTime = r.on_time; s.daysLateAvg = r.late_days == null ? null : Math.round(Number(r.late_days) * 10) / 10;
  }

  // Delivery quality: receipt lines against this supplier's POs; a line is clean when nothing was rejected.
  for (const r of await q<{ supplier_id: string; lines: number; clean: number }>(tx, sql`
    select p.supplier_id, count(*)::int as lines, count(*) filter (where l.quantity_rejected = 0)::int as clean
    from goods_receipt_lines l join goods_receipts g on g.id = l.receipt_id join purchase_orders p on p.id = g.po_id
    where g.received_on between ${from} and ${to} ${only(sql`p.supplier_id`)} group by p.supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue; s.raw.linesReceived = r.lines; s.raw.linesClean = r.clean;
  }

  // Invoice accuracy: invoices that matched PO and delivery when entered.
  for (const r of await q<{ supplier_id: string; n: number; matched: number }>(tx, sql`
    select supplier_id, count(*)::int as n, count(*) filter (where match_status = 'matched')::int as matched
    from invoices where status <> 'cancelled' and invoice_date between ${from} and ${to} ${only(sql`supplier_id`)} group by supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue; s.raw.invoices = r.n; s.raw.invoicesMatched = r.matched;
  }

  // Price competitiveness: only RFQs with two or more compliant quotes in the same currency count.
  for (const r of await q<{ supplier_id: string; n: number; idx: string; lowest: number }>(tx, sql`
    with c as (
      select qt.supplier_id, qt.total, min(qt.total) over (partition by qt.rfq_id, qt.currency) as low, count(*) over (partition by qt.rfq_id, qt.currency) as n
      from quotations qt join rfqs r on r.id = qt.rfq_id
      where r.status <> 'cancelled' and qt.status <> 'withdrawn' and qt.meets_requirements and qt.quote_date between ${from} and ${to}
    )
    select supplier_id, count(*)::int as n, sum(case when total > 0 then low / total else 1 end)::text as idx, count(*) filter (where total = low)::int as lowest
    from c where n >= 2 ${only(sql`supplier_id`)} group by supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue; s.raw.priceSamples = r.n; s.raw.priceIndexSum = Number(r.idx); s.lowestQuotes = r.lowest;
  }

  // Quote response: invitations whose RFQ has closed or passed its due date, or that were answered.
  for (const r of await q<{ supplier_id: string; invited: number; responded: number }>(tx, sql`
    select i.supplier_id, count(*)::int as invited,
      count(*) filter (where exists (select 1 from quotations qt where qt.rfq_id = i.rfq_id and qt.supplier_id = i.supplier_id))::int as responded
    from rfq_suppliers i join rfqs r on r.id = i.rfq_id
    where r.status <> 'cancelled' and i.invited_at::date between ${from} and ${to} ${only(sql`i.supplier_id`)}
      and (r.status <> 'open' or (r.due_date is not null and r.due_date < current_date)
           or exists (select 1 from quotations qt where qt.rfq_id = i.rfq_id and qt.supplier_id = i.supplier_id))
    group by i.supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue; s.raw.invited = r.invited; s.raw.responded = r.responded;
  }

  // Staff ratings.
  for (const r of await q<{ supplier_id: string; n: number; avg: string }>(tx, sql`
    select supplier_id, count(*)::int as n, avg((quality + delivery + service) / 3.0)::text as avg
    from supplier_reviews where created_at::date between ${from} and ${to} ${only(sql`supplier_id`)} group by supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue; s.raw.ratings = r.n; s.raw.ratingAvg = Number(r.avg);
  }

  // Context: orders and spend (business), awarded quotations (both).
  for (const r of await q<{ supplier_id: string; orders: number; spend: string }>(tx, sql`
    select supplier_id, count(*)::int as orders, coalesce(sum(total), 0)::text as spend from purchase_orders
    where issued_at is not null and status <> 'cancelled' and (issued_at at time zone ${timeZone})::date between ${from} and ${to} ${only(sql`supplier_id`)} group by supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue; s.orders = r.orders; s.spend = r.spend;
  }
  for (const r of await q<{ supplier_id: string; wins: number }>(tx, sql`
    select supplier_id, count(*)::int as wins from quotations where status = 'selected' and quote_date between ${from} and ${to} ${only(sql`supplier_id`)} group by supplier_id`)) {
    const s = get(r.supplier_id); if (!s) continue; s.wins = r.wins;
  }

  return sups.map((s) => { const x = map.get(s.id)!; return { supplierId: s.id, code: s.code, name: s.name, status: s.status, category: s.category, orders: x.orders, spend: x.spend, wins: x.wins, daysLateAvg: x.daysLateAvg, lowestQuotes: x.lowestQuotes, raw: x.raw, ...scoreSupplier(x.raw) }; });
}

/** Ranked scorecards: scored suppliers best first, then those without enough data. */
export async function supplierPerformance(ctx: OrgContext, p: { from?: string; to?: string }) {
  requireFeature(ctx, "suppliers"); requirePermission(ctx, "suppliers.view");
  const period = cleanPeriod(ctx.org.timeZone, p);
  const cards = await withTenant(ctx.org.id, ctx.user.id, (tx) => computeScorecards(tx, period, ctx.org.timeZone));
  const active = cards.filter((c) => c.events > 0 || c.orders > 0 || c.wins > 0);
  active.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.events - a.events || a.name.localeCompare(b.name));
  const scored = active.filter((c) => c.score != null);
  const grades = { A: 0, B: 0, C: 0, D: 0 } as Record<"A" | "B" | "C" | "D", number>;
  for (const c of scored) grades[c.grade!]++;
  const avg = scored.length ? Math.round(scored.reduce((a, c) => a + c.score!, 0) / scored.length) : null;
  return { period, rows: active, grades, avg, totalSuppliers: cards.length };
}

export type ProblemRow = { kind: "late" | "rejected" | "discrepancy"; date: string; ref: string; href: string; detail: string };

/** One supplier's scorecard with the purchases behind any low marks, and their ratings. */
export async function supplierScorecard(ctx: OrgContext, supplierId: string, p: { from?: string; to?: string }) {
  requireFeature(ctx, "suppliers"); requirePermission(ctx, "suppliers.view");
  const id = parse(uuid, supplierId);
  const period = cleanPeriod(ctx.org.timeZone, p);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [card] = await computeScorecards(tx, period, ctx.org.timeZone, id);
    if (!card) throw new NotFoundError("Supplier not found.");
    const base = `/o/${ctx.org.slug}`;
    const problems: ProblemRow[] = [];
    const showPo = can(ctx, "po.manage") || can(ctx, "po.approve") || can(ctx, "receiving.record") || can(ctx, "invoices.manage") || can(ctx, "invoices.verify");
    for (const r of await q<{ id: string; number: string; delivery_date: string; last_received: string | null; status: string }>(tx, sql`
      select p.id, p.number, p.delivery_date::text, (select max(g.received_on) from goods_receipts g where g.po_id = p.id)::text as last_received, p.status
      from purchase_orders p where p.supplier_id = ${id} and p.issued_at is not null and p.status <> 'cancelled' and p.delivery_date between ${period.from} and ${period.to}
        and ((p.status in ('received', 'closed') and (select max(g.received_on) from goods_receipts g where g.po_id = p.id) > p.delivery_date)
          or (p.status not in ('received', 'closed') and p.delivery_date < current_date))
      order by p.delivery_date desc limit 20`)) {
      problems.push({ kind: "late", date: r.delivery_date, ref: r.number, href: showPo ? `${base}/purchase-orders/${r.id}` : "", detail: r.last_received ? `Due ${r.delivery_date}, completed ${r.last_received}` : `Due ${r.delivery_date}, not fully delivered yet` });
    }
    for (const r of await q<{ po_id: string; po: string; receipt: string; received_on: string; description: string; rejected: string; note: string | null }>(tx, sql`
      select p.id as po_id, p.number as po, g.number as receipt, g.received_on::text, l.description, l.quantity_rejected::text as rejected, l.condition_note as note
      from goods_receipt_lines l join goods_receipts g on g.id = l.receipt_id join purchase_orders p on p.id = g.po_id
      where p.supplier_id = ${id} and l.quantity_rejected > 0 and g.received_on between ${period.from} and ${period.to} order by g.received_on desc limit 20`)) {
      problems.push({ kind: "rejected", date: r.received_on, ref: r.receipt, href: showPo ? `${base}/purchase-orders/${r.po_id}` : "", detail: `${Number(r.rejected)} rejected: ${r.description}${r.note ? ` (${r.note})` : ""}` });
    }
    for (const r of await q<{ id: string; number: string; invoice_date: string; issues: { message: string }[] }>(tx, sql`
      select id, number, invoice_date::text, match_issues as issues from invoices
      where supplier_id = ${id} and status <> 'cancelled' and match_status = 'discrepancy' and invoice_date between ${period.from} and ${period.to} order by invoice_date desc limit 20`)) {
      problems.push({ kind: "discrepancy", date: r.invoice_date, ref: r.number, href: can(ctx, "invoices.manage") || can(ctx, "invoices.verify") ? `${base}/invoices/${r.id}` : "", detail: (r.issues ?? []).map((i) => i.message).slice(0, 2).join("; ") || "Did not match the order or delivery" });
    }
    problems.sort((a, b) => b.date.localeCompare(a.date));
    const reviews = await q<{ id: string; quality: number; delivery: number; service: number; comment: string | null; created_at: string; reviewer: string; po: string | null; request: string | null }>(tx, sql`
      select r.id, r.quality, r.delivery, r.service, r.comment, r.created_at::text, u.name as reviewer, p.number as po, pr.number as request
      from supplier_reviews r join users u on u.id = r.reviewed_by left join purchase_orders p on p.id = r.po_id left join purchase_requests pr on pr.id = r.request_id
      where r.supplier_id = ${id} order by r.created_at desc limit 50`);
    return { period, card, problems, reviews };
  });
}

const reviewSchema = z.object({
  quality: z.coerce.number().int().min(1, "Choose 1 to 5 stars").max(5),
  delivery: z.coerce.number().int().min(1, "Choose 1 to 5 stars").max(5),
  service: z.coerce.number().int().min(1, "Choose 1 to 5 stars").max(5),
  comment: optionalText(2000),
});

/** Rate the supplier of an issued purchase order (companies) or of an awarded request (councils). */
export async function rateSupplier(ctx: OrgContext, target: { poId?: string; requestId?: string }, input: unknown) {
  requireFeature(ctx, "suppliers"); requireWrite(ctx, "suppliers.review");
  const d = parse(reviewSchema, input);
  if (!!target.poId === !!target.requestId) throw new ValidationError("Choose the purchase you are rating.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    let supplierId: string; let ref: string;
    if (target.poId) {
      const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, parse(uuid, target.poId)));
      if (!po) throw new NotFoundError("Purchase order not found.");
      if (!po.issuedAt || po.status === "cancelled") throw new ValidationError("You can rate a supplier once the order has been issued.");
      supplierId = po.supplierId; ref = po.number;
    } else {
      const [row] = await q<{ supplier_id: string; number: string }>(tx, sql`
        select qt.supplier_id, pr.number from purchase_requests pr join rfqs r on r.request_id = pr.id and r.status = 'awarded' join quotations qt on qt.id = r.selected_quotation_id
        where pr.id = ${parse(uuid, target.requestId!)} order by r.decided_at desc limit 1`);
      if (!row) throw new ValidationError("A supplier has not been selected for this request yet.");
      supplierId = row.supplier_id; ref = row.number;
    }
    const dup = await tx.select({ id: schema.supplierReviews.id }).from(schema.supplierReviews).where(and(eq(schema.supplierReviews.reviewedBy, ctx.user.id),
      target.poId ? eq(schema.supplierReviews.poId, target.poId) : eq(schema.supplierReviews.requestId, target.requestId!)));
    if (dup.length) throw new ForbiddenError("You have already rated this purchase. Ratings cannot be changed.");
    const [r] = await tx.insert(schema.supplierReviews).values({ orgId: ctx.org.id, supplierId, poId: target.poId ?? null, requestId: target.requestId ?? null, quality: d.quality, delivery: d.delivery, service: d.service, comment: d.comment, reviewedBy: ctx.user.id }).returning({ id: schema.supplierReviews.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "supplier.rated", subjectType: "supplier", subjectId: supplierId, after: { ref, quality: d.quality, delivery: d.delivery, service: d.service }, ...ctx.request });
    return r!.id;
  });
}

/** Ratings already given for a purchase, and whether the current user can still rate it. */
export async function purchaseRatings(ctx: OrgContext, target: { poId?: string; requestId?: string }) {
  if (!ctx.features.has("suppliers")) return null;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const rows = await tx.select({ r: schema.supplierReviews, reviewer: schema.users.name }).from(schema.supplierReviews).innerJoin(schema.users, eq(schema.users.id, schema.supplierReviews.reviewedBy))
      .where(target.poId ? eq(schema.supplierReviews.poId, target.poId) : eq(schema.supplierReviews.requestId, target.requestId!)).orderBy(desc(schema.supplierReviews.createdAt));
    const mine = rows.some((x) => x.r.reviewedBy === ctx.user.id);
    return { rows, canRate: can(ctx, "suppliers.review") && !ctx.support && !mine };
  });
}
