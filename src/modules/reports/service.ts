// Reports and dashboards, computed from live data (budget ledger, requests, orders, invoices, payments).
// Every report runs inside the tenant's row-level security, so it can only ever see the organisation's own data.
import { sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, m, sub } from "@/lib/money";
import type { OrgType } from "@/modules/access/catalog";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature } from "@/modules/access/guards";
import { REF_LABEL, STAGE_LABEL } from "@/modules/procurement/service";
import { depreciate } from "@/modules/assets/depreciation";
import type { CouncilStage, OfficialRefType } from "@/db/schema";

export type ColKind = "text" | "money" | "number" | "percent" | "date";
export type Column = { key: string; label: string; kind: ColKind };
export type Cell = string | number | null;
export type ReportResult = { columns: Column[]; rows: Record<string, Cell>[]; totals?: Record<string, Cell>; note?: string; link?: { col: string; path: (r: Record<string, Cell>) => string } };
export type ReportParams = { year?: string; from?: string; to?: string };
type Def = { key: string; title: string; description: string; perms: string[][]; types?: OrgType[]; feature?: string; params: ("year" | "range")[]; run: (tx: Tx, ctx: OrgContext, p: Required<ReportParams>) => Promise<ReportResult> };

const rows = async <T,>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)).rows as T[];
const pct = (part: string, whole: string) => (m(whole).eq(0) ? null : Number(m(part).div(whole).times(100).toFixed(1)));
const sum = (rs: Record<string, Cell>[], k: string) => add(...rs.map((r) => String(r[k] ?? "0")));
const days = (a: string | null, b: string | null) => (a && b ? Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 864e5 * 10) / 10) : null);

/** Ledger totals per budget line for a financial year. */
async function lineTotals(tx: Tx, year: string) {
  return rows<{ id: string; code: string; name: string; dept: string | null; allocation: string; commitment: string; expenditure: string; paid: string }>(tx, sql`
    select l.id, a.code, a.name, d.name as dept,
      coalesce(sum(e.amount) filter (where e.entry_type in ('allocation','revision','supplementary','transfer_in','transfer_out')), 0)::text as allocation,
      coalesce(sum(e.amount) filter (where e.entry_type in ('commitment','commitment_release')), 0)::text as commitment,
      coalesce(sum(e.amount) filter (where e.entry_type = 'expenditure'), 0)::text as expenditure,
      coalesce(sum(e.amount) filter (where e.entry_type = 'payment'), 0)::text as paid
    from budget_lines l join activity_codes a on a.id = l.activity_code_id left join departments d on d.id = l.department_id
    left join budget_ledger e on e.budget_line_id = l.id
    where l.financial_year_id = ${year} group by l.id, a.code, a.name, d.name order by a.code`);
}

export const REPORTS: Def[] = [
  {
    key: "budget-utilisation", title: "Budget utilisation", description: "For each budget line: allocation, committed, spent, paid and what is still available.",
    perms: [["reports.view"], ["budgets.view"]], feature: "budgets", params: ["year"],
    async run(tx, _ctx, p) {
      const rs = (await lineTotals(tx, p.year)).map((l) => {
        const available = sub(sub(l.allocation, l.commitment), l.expenditure);
        return { code: l.code, name: l.name, department: l.dept ?? "—", allocation: m(l.allocation).toFixed(2), committed: m(l.commitment).toFixed(2), spent: m(l.expenditure).toFixed(2), paid: m(l.paid).toFixed(2), available, used: pct(add(l.commitment, l.expenditure), l.allocation) };
      });
      const t = { allocation: sum(rs, "allocation"), committed: sum(rs, "committed"), spent: sum(rs, "spent"), paid: sum(rs, "paid"), available: sum(rs, "available") };
      return { columns: [{ key: "code", label: "Activity code", kind: "text" }, { key: "name", label: "Name", kind: "text" }, { key: "department", label: "Department", kind: "text" }, { key: "allocation", label: "Allocation", kind: "money" }, { key: "committed", label: "Committed", kind: "money" }, { key: "spent", label: "Spent", kind: "money" }, { key: "paid", label: "Paid", kind: "money" }, { key: "available", label: "Available", kind: "money" }, { key: "used", label: "Used %", kind: "percent" }],
        rows: rs, totals: { code: "Total", ...t, used: pct(add(t.committed, t.spent), t.allocation) }, note: "Used % counts both committed and spent amounts against the allocation." };
    },
  },
  {
    key: "spend-by-department", title: "Spend by department", description: "Budget, commitments and spending grouped by department.",
    perms: [["reports.view"], ["budgets.view"]], feature: "budgets", params: ["year"],
    async run(tx, _ctx, p) {
      const by = new Map<string, { department: string; lines: number; allocation: string; committed: string; spent: string; paid: string }>();
      for (const l of await lineTotals(tx, p.year)) {
        const k = l.dept ?? "No department";
        const g = by.get(k) ?? { department: k, lines: 0, allocation: "0", committed: "0", spent: "0", paid: "0" };
        by.set(k, { department: k, lines: g.lines + 1, allocation: add(g.allocation, l.allocation), committed: add(g.committed, l.commitment), spent: add(g.spent, l.expenditure), paid: add(g.paid, l.paid) });
      }
      const rs = [...by.values()].sort((a, b) => m(b.spent).cmp(a.spent)).map((g) => ({ ...g, available: sub(sub(g.allocation, g.committed), g.spent), used: pct(add(g.committed, g.spent), g.allocation) }));
      const t = { allocation: sum(rs, "allocation"), committed: sum(rs, "committed"), spent: sum(rs, "spent"), paid: sum(rs, "paid"), available: sum(rs, "available") };
      return { columns: [{ key: "department", label: "Department", kind: "text" }, { key: "lines", label: "Budget lines", kind: "number" }, { key: "allocation", label: "Allocation", kind: "money" }, { key: "committed", label: "Committed", kind: "money" }, { key: "spent", label: "Spent", kind: "money" }, { key: "paid", label: "Paid", kind: "money" }, { key: "available", label: "Available", kind: "money" }, { key: "used", label: "Used %", kind: "percent" }],
        rows: rs, totals: { department: "Total", lines: rs.reduce((s, r) => s + r.lines, 0), ...t, used: pct(add(t.committed, t.spent), t.allocation) } };
    },
  },
  {
    key: "spend-by-supplier", title: "Spend by supplier", description: "How much was ordered from, invoiced by and paid to each supplier in a period.",
    perms: [["reports.finance"]], types: ["business", "sole_trader", "other"], feature: "purchase_orders", params: ["range"],
    async run(tx, _ctx, p) {
      const rs = await rows<{ supplier: string; code: string; orders: string; ordered: string; invoiced: string; paid: string }>(tx, sql`
        select s.name as supplier, s.code,
          (select count(*) from purchase_orders o where o.supplier_id = s.id and o.status not in ('draft','cancelled') and o.created_at::date between ${p.from} and ${p.to})::text as orders,
          (select coalesce(sum(o.total), 0) from purchase_orders o where o.supplier_id = s.id and o.status not in ('draft','cancelled') and o.created_at::date between ${p.from} and ${p.to})::text as ordered,
          (select coalesce(sum(i.total), 0) from invoices i where i.supplier_id = s.id and i.status in ('approved','partially_paid','paid') and i.invoice_date between ${p.from} and ${p.to})::text as invoiced,
          (select coalesce(sum(pm.amount), 0) from payments pm join invoices i on i.id = pm.invoice_id where i.supplier_id = s.id and pm.status = 'recorded' and pm.paid_on between ${p.from} and ${p.to})::text as paid
        from suppliers s order by s.name`);
      const out = rs.filter((r) => !(m(r.ordered).eq(0) && m(r.invoiced).eq(0) && m(r.paid).eq(0))).map((r) => ({ supplier: r.supplier, code: r.code, orders: Number(r.orders), ordered: m(r.ordered).toFixed(2), invoiced: m(r.invoiced).toFixed(2), paid: m(r.paid).toFixed(2) })).sort((a, b) => m(b.ordered).cmp(a.ordered));
      return { columns: [{ key: "supplier", label: "Supplier", kind: "text" }, { key: "code", label: "Code", kind: "text" }, { key: "orders", label: "Purchase orders", kind: "number" }, { key: "ordered", label: "Ordered", kind: "money" }, { key: "invoiced", label: "Invoiced (approved)", kind: "money" }, { key: "paid", label: "Paid", kind: "money" }],
        rows: out, totals: { supplier: "Total", orders: out.reduce((s, r) => s + r.orders, 0), ordered: sum(out, "ordered"), invoiced: sum(out, "invoiced"), paid: sum(out, "paid") }, note: "Each column uses its own date: PO creation, invoice date and payment date." };
    },
  },
  {
    key: "council-supplier-spend", title: "Spend by supplier (VIYA)", description: "Selected quotations and payments recorded from VIYA, by supplier.",
    perms: [["reports.finance"]], types: ["council"], feature: "council_procurement_tracking", params: ["range"],
    async run(tx, _ctx, p) {
      const rs = await rows<{ supplier: string; code: string; requests: string; selected: string; paid: string }>(tx, sql`
        select s.name as supplier, s.code, count(distinct r.request_id)::text as requests, coalesce(sum(q.total), 0)::text as selected,
          coalesce((select sum(o.amount) from official_references o where o.ref_type = 'viya_payment' and o.request_id in (select r2.request_id from rfqs r2 join quotations q2 on q2.rfq_id = r2.id where q2.supplier_id = s.id and q2.status = 'selected')), 0)::text as paid
        from quotations q join rfqs r on r.id = q.rfq_id join suppliers s on s.id = q.supplier_id
        where q.status = 'selected' and q.quote_date between ${p.from} and ${p.to} group by s.id, s.name, s.code order by 4 desc`);
      const out = rs.map((r) => ({ supplier: r.supplier, code: r.code, requests: Number(r.requests), selected: m(r.selected).toFixed(2), paid: m(r.paid).toFixed(2) }));
      return { columns: [{ key: "supplier", label: "Supplier", kind: "text" }, { key: "code", label: "Code", kind: "text" }, { key: "requests", label: "Requests", kind: "number" }, { key: "selected", label: "Selected quotations", kind: "money" }, { key: "paid", label: "Paid (VIYA references)", kind: "money" }],
        rows: out, totals: { supplier: "Total", requests: out.reduce((s, r) => s + r.requests, 0), selected: sum(out, "selected"), paid: sum(out, "paid") }, note: "Payments come from VIYA payment references recorded in OceanX; the official figures are in VIYA." };
    },
  },
  {
    key: "request-cycle-times", title: "Request cycle times", description: "How long purchase requests take from submission to approval.",
    perms: [["reports.view"], ["requests.view_all", "requests.view_department"]], feature: "purchase_requests", params: ["range"],
    async run(tx, ctx, p) {
      const dept = ctx.permissions.has("requests.view_all") ? null : ctx.departmentId ?? "00000000-0000-0000-0000-000000000000";
      const rs = await rows<{ id: string; number: string; title: string; dept: string | null; status: string; total: string; submitted: string; approved: string | null; decided: string | null }>(tx, sql`
        select r.id, r.number, r.title, d.name as dept, r.status, r.estimated_total::text as total, r.submitted_at::text as submitted, r.approved_at::text as approved,
          (select min(e.at)::text from request_events e where e.request_id = r.id and e.to_status in ('approved','rejected')) as decided
        from purchase_requests r left join departments d on d.id = r.department_id
        where r.submitted_at is not null and (r.submitted_at at time zone ${ctx.org.timeZone})::date between ${p.from} and ${p.to} ${dept ? sql`and r.department_id = ${dept}` : sql``}
        order by r.submitted_at desc limit 2000`);
      const out = rs.map((r) => ({ id: r.id, number: r.number, title: r.title, department: r.dept ?? "—", status: r.status.replace(/_/g, " "), total: m(r.total).toFixed(2), submitted: r.submitted.slice(0, 10), decided: r.decided?.slice(0, 10) ?? null, days: days(r.submitted, r.decided) }));
      const done = out.filter((r) => r.days !== null).map((r) => r.days!);
      const avg = done.length ? Math.round((done.reduce((s, d) => s + d, 0) / done.length) * 10) / 10 : null;
      return { columns: [{ key: "number", label: "Request", kind: "text" }, { key: "title", label: "Title", kind: "text" }, { key: "department", label: "Department", kind: "text" }, { key: "status", label: "Status", kind: "text" }, { key: "total", label: "Estimated total", kind: "money" }, { key: "submitted", label: "Submitted", kind: "date" }, { key: "decided", label: "Decided", kind: "date" }, { key: "days", label: "Days to decision", kind: "number" }],
        rows: out, totals: { number: `${out.length} requests`, total: sum(out, "total"), days: avg }, note: avg === null ? "No decisions in this period yet." : `Average ${avg} days from submission to approval or rejection (${done.length} decided).`, link: { col: "number", path: (r) => `/requests/${r.id}` } };
    },
  },
  {
    key: "viya-status", title: "VIYA status", description: "Where each council purchase stands in VIYA, with the official reference numbers recorded.",
    perms: [["reports.view"]], types: ["council"], feature: "council_procurement_tracking", params: [],
    async run(tx) {
      const rs = await rows<{ id: string; number: string; title: string; stage: CouncilStage | null; total: string; refs: { t: OfficialRefType; n: string }[] | null }>(tx, sql`
        select r.id, r.number, r.title, r.council_stage as stage, r.estimated_total::text as total,
          (select json_agg(json_build_object('t', o.ref_type, 'n', o.ref_no) order by o.created_at) from official_references o where o.request_id = r.id) as refs
        from purchase_requests r where r.status in ('approved','sent_to_procurement','in_procurement','completed') order by r.created_at desc limit 2000`);
      const ref = (r: (typeof rs)[number], t: OfficialRefType) => (r.refs ?? []).filter((x) => x.t === t).map((x) => x.n).join(", ") || null;
      const out = rs.map((r) => ({ id: r.id, number: r.number, title: r.title, stage: r.stage ? STAGE_LABEL[r.stage] : "Approved, not started", total: m(r.total).toFixed(2), viya_po: ref(r, "viya_po"), viya_pv: ref(r, "viya_pv"), viya_payment: ref(r, "viya_payment") }));
      return { columns: [{ key: "number", label: "Request", kind: "text" }, { key: "title", label: "Title", kind: "text" }, { key: "stage", label: "Stage", kind: "text" }, { key: "total", label: "Estimated total", kind: "money" }, { key: "viya_po", label: REF_LABEL.viya_po, kind: "text" }, { key: "viya_pv", label: "VIYA PV", kind: "text" }, { key: "viya_payment", label: "VIYA payment ref.", kind: "text" }],
        rows: out, note: "OceanX tracks VIYA progress for internal management; official records remain in VIYA.", link: { col: "number", path: (r) => `/requests/${r.id}` } };
    },
  },
  {
    key: "open-commitments", title: "Open commitments", description: "Approved purchases whose money is reserved but not yet spent.",
    perms: [["reports.finance"]], feature: "budgets", params: [],
    async run(tx) {
      const rs = await rows<{ id: string; number: string; title: string; code: string | null; status: string; approved: string | null; committed: string }>(tx, sql`
        select r.id, r.number, r.title, a.code, r.status, r.approved_at::text as approved, r.committed_amount::text as committed
        from purchase_requests r left join budget_lines l on l.id = r.budget_line_id left join activity_codes a on a.id = l.activity_code_id
        where r.committed_amount > 0 order by r.approved_at asc nulls last limit 2000`);
      const out = rs.map((r) => ({ id: r.id, number: r.number, title: r.title, code: r.code ?? "—", status: r.status.replace(/_/g, " "), approved: r.approved?.slice(0, 10) ?? null, age: days(r.approved, new Date().toISOString()), committed: m(r.committed).toFixed(2) }));
      return { columns: [{ key: "number", label: "Request", kind: "text" }, { key: "title", label: "Title", kind: "text" }, { key: "code", label: "Activity code", kind: "text" }, { key: "status", label: "Status", kind: "text" }, { key: "approved", label: "Approved", kind: "date" }, { key: "age", label: "Days open", kind: "number" }, { key: "committed", label: "Committed", kind: "money" }],
        rows: out, totals: { number: `${out.length} requests`, committed: sum(out, "committed") }, link: { col: "number", path: (r) => `/requests/${r.id}` } };
    },
  },
  {
    key: "payments-register", title: "Payments register", description: "Every payment recorded in a period, including voided ones.",
    perms: [["reports.finance"]], types: ["business", "sole_trader", "other"], feature: "payments", params: ["range"],
    async run(tx, _ctx, p) {
      const rs = await rows<{ number: string; paid_on: string; supplier: string; invoice: string; invoice_id: string; method: string; reference: string | null; amount: string; status: string }>(tx, sql`
        select pm.number, pm.paid_on::text, s.name as supplier, i.number as invoice, i.id as invoice_id, pm.method, pm.reference, pm.amount::text, pm.status
        from payments pm join invoices i on i.id = pm.invoice_id join suppliers s on s.id = i.supplier_id
        where pm.paid_on between ${p.from} and ${p.to} order by pm.paid_on, pm.number`);
      const out = rs.map((r) => ({ number: r.number, paid_on: r.paid_on, supplier: r.supplier, invoice: r.invoice, invoice_id: r.invoice_id, method: r.method.replace(/_/g, " "), reference: r.reference, status: r.status, amount: m(r.amount).toFixed(2) }));
      return { columns: [{ key: "number", label: "Payment", kind: "text" }, { key: "paid_on", label: "Paid on", kind: "date" }, { key: "supplier", label: "Supplier", kind: "text" }, { key: "invoice", label: "Invoice", kind: "text" }, { key: "method", label: "Method", kind: "text" }, { key: "reference", label: "Reference", kind: "text" }, { key: "status", label: "Status", kind: "text" }, { key: "amount", label: "Amount", kind: "money" }],
        rows: out, totals: { number: "Total (excluding voided)", amount: add(...out.filter((r) => r.status === "recorded").map((r) => r.amount)) }, link: { col: "invoice", path: (r) => `/invoices/${r.invoice_id}` } };
    },
  },
  {
    key: "sales-by-customer", title: "Sales by customer", description: "Invoiced in a period, less credit notes, per customer (excluding tax and including tax).",
    perms: [["sales.view"]], types: ["business", "sole_trader", "other"], feature: "sales", params: ["range"],
    async run(tx, _ctx, p) {
      const rs = await rows<{ id: string; code: string; name: string; invoices: string; net: string; tax: string; total: string }>(tx, sql`
        select c.id, c.code, c.name, count(*) filter (where d.kind = 'invoice')::text as invoices,
          sum(case d.kind when 'invoice' then d.subtotal else -d.subtotal end)::text as net,
          sum(case d.kind when 'invoice' then d.tax_total else -d.tax_total end)::text as tax,
          sum(case d.kind when 'invoice' then d.total else -d.total end)::text as total
        from sales_docs d join customers c on c.id = d.customer_id
        where d.kind in ('invoice', 'credit_note') and d.status not in ('draft', 'void') and d.issue_date between ${p.from} and ${p.to}
        group by c.id, c.code, c.name order by 7 desc`);
      const out = rs.map((r) => ({ id: r.id, code: r.code, name: r.name, invoices: Number(r.invoices), net: m(r.net).toFixed(2), tax: m(r.tax).toFixed(2), total: m(r.total).toFixed(2) }));
      return { columns: [{ key: "code", label: "Code", kind: "text" }, { key: "name", label: "Customer", kind: "text" }, { key: "invoices", label: "Invoices", kind: "number" }, { key: "net", label: "Sales (excl. tax)", kind: "money" }, { key: "tax", label: "Tax", kind: "money" }, { key: "total", label: "Total", kind: "money" }],
        rows: out, totals: { code: `${out.length} customers`, net: sum(out, "net"), tax: sum(out, "tax"), total: sum(out, "total") }, link: { col: "code", path: (r) => `/customers/${r.id}` } };
    },
  },
  {
    key: "aged-receivables", title: "Aged receivables", description: "What each customer owes today, by how long it is past its due date.",
    perms: [["sales.view"]], types: ["business", "sole_trader", "other"], feature: "sales", params: [],
    async run(tx) {
      const rs = await rows<{ id: string; code: string; name: string; current: string; d1: string; d31: string; d61: string; d91: string }>(tx, sql`
        select c.id, c.code, c.name,
          sum(case when current_date - coalesce(d.due_date, d.issue_date) <= 0 then o end)::text as current,
          sum(case when current_date - coalesce(d.due_date, d.issue_date) between 1 and 30 then o end)::text as d1,
          sum(case when current_date - coalesce(d.due_date, d.issue_date) between 31 and 60 then o end)::text as d31,
          sum(case when current_date - coalesce(d.due_date, d.issue_date) between 61 and 90 then o end)::text as d61,
          sum(case when current_date - coalesce(d.due_date, d.issue_date) > 90 then o end)::text as d91
        from (select *, total - paid_amount - credited_amount as o from sales_docs where kind = 'invoice' and status in ('issued', 'partially_paid')) d
        join customers c on c.id = d.customer_id group by c.id, c.code, c.name`);
      const out = rs.map((r) => { const v = [r.current, r.d1, r.d31, r.d61, r.d91].map((x) => m(x ?? "0").toFixed(2));
        return { id: r.id, code: r.code, name: r.name, current: v[0]!, d1: v[1]!, d31: v[2]!, d61: v[3]!, d91: v[4]!, total: add(...v) }; }).sort((a, b) => m(b.total).cmp(m(a.total)));
      return { columns: [{ key: "code", label: "Code", kind: "text" }, { key: "name", label: "Customer", kind: "text" }, { key: "current", label: "Not yet due", kind: "money" }, { key: "d1", label: "1–30 days", kind: "money" }, { key: "d31", label: "31–60", kind: "money" }, { key: "d61", label: "61–90", kind: "money" }, { key: "d91", label: "Over 90", kind: "money" }, { key: "total", label: "Total owed", kind: "money" }],
        rows: out, totals: { code: `${out.length} customers`, current: sum(out, "current"), d1: sum(out, "d1"), d31: sum(out, "d31"), d61: sum(out, "d61"), d91: sum(out, "d91"), total: sum(out, "total") }, note: "Days past the due date, as of today.", link: { col: "code", path: (r) => `/customers/${r.id}` } };
    },
  },
  {
    key: "gst-summary", title: "GST summary", description: "Output tax on sales by rate (less credit notes) and input tax on approved supplier invoices, for your GST return.",
    perms: [["sales.view"], ["reports.finance"]], types: ["business", "sole_trader", "other"], feature: "sales", params: ["range"],
    async run(tx, ctx, p) {
      const rs = await rows<{ code: string; rate: string; net: string; tax: string }>(tx, sql`
        select l.tax_code as code, l.tax_rate::text as rate, sum(case d.kind when 'invoice' then l.net else -l.net end)::text as net, sum(case d.kind when 'invoice' then l.tax else -l.tax end)::text as tax
        from sales_doc_lines l join sales_docs d on d.id = l.doc_id
        where d.kind in ('invoice', 'credit_note') and d.status not in ('draft', 'void') and d.issue_date between ${p.from} and ${p.to}
        group by l.tax_code, l.tax_rate order by l.tax_rate desc, l.tax_code`);
      const out: Record<string, Cell>[] = rs.map((r) => ({ section: "Sales (output tax)", code: r.code === "NONE" ? "No tax" : r.code, rate: Number(r.rate), net: m(r.net).toFixed(2), tax: m(r.tax).toFixed(2) }));
      const output = sum(out, "tax");
      let input = "0.00";
      if (ctx.features.has("invoices")) {
        const i = await rows<{ net: string; tax: string }>(tx, sql`select coalesce(sum(subtotal), 0)::text as net, coalesce(sum(tax_amount), 0)::text as tax from invoices
          where status in ('approved', 'partially_paid', 'paid') and invoice_date between ${p.from} and ${p.to}`);
        input = m(i[0]?.tax ?? "0").toFixed(2);
        out.push({ section: "Purchases (input tax)", code: "Supplier invoices", rate: null, net: m(i[0]?.net ?? "0").toFixed(2), tax: input });
      }
      return { columns: [{ key: "section", label: "Section", kind: "text" }, { key: "code", label: "Tax", kind: "text" }, { key: "rate", label: "Rate %", kind: "number" }, { key: "net", label: "Value (excl. tax)", kind: "money" }, { key: "tax", label: "Tax", kind: "money" }],
        rows: out, totals: { section: "Output tax less input tax", tax: sub(output, input) },
        note: "Figures to help you fill in the MIRA GST return. Input tax counts supplier invoices approved in OceanX with their tax amount; check them against your tax invoices before filing." };
    },
  },
  {
    key: "receipts-register", title: "Customer receipts", description: "Money received from customers in a period, including voided receipts.",
    perms: [["sales.view"]], types: ["business", "sole_trader", "other"], feature: "sales", params: ["range"],
    async run(tx, _ctx, p) {
      const rs = await rows<{ number: string; received_on: string; customer: string; invoice: string; invoice_id: string; method: string; reference: string | null; amount: string; voided: boolean }>(tx, sql`
        select r.number, r.received_on::text, c.name as customer, d.number as invoice, d.id as invoice_id, r.method, r.reference, r.amount::text, r.voided_at is not null as voided
        from customer_receipts r join customers c on c.id = r.customer_id join sales_docs d on d.id = r.invoice_id
        where r.received_on between ${p.from} and ${p.to} order by r.received_on, r.number`);
      const out = rs.map((r) => ({ number: r.number, received_on: r.received_on, customer: r.customer, invoice: r.invoice, invoice_id: r.invoice_id, method: r.method.replace(/_/g, " "), reference: r.reference, status: r.voided ? "void" : "received", amount: m(r.amount).toFixed(2) }));
      return { columns: [{ key: "number", label: "Receipt", kind: "text" }, { key: "received_on", label: "Received", kind: "date" }, { key: "customer", label: "Customer", kind: "text" }, { key: "invoice", label: "Invoice", kind: "text" }, { key: "method", label: "Method", kind: "text" }, { key: "reference", label: "Reference", kind: "text" }, { key: "status", label: "Status", kind: "text" }, { key: "amount", label: "Amount", kind: "money" }],
        rows: out, totals: { number: "Total (excluding voided)", amount: add(...out.filter((r) => r.status === "received").map((r) => r.amount)) }, link: { col: "invoice", path: (r) => `/sales/${r.invoice_id}` } };
    },
  },
  {
    key: "asset-register", title: "Fixed asset register", description: "Every asset held today with its cost, depreciation to date and book value, by category.",
    perms: [["assets.view"]], feature: "fixed_assets", params: [],
    async run(tx) {
      const rs = await rows<{ id: string; tag: string; name: string; category: string; dept: string | null; location: string | null; custodian: string | null; acquired_on: string; cost: string; residual_value: string; depreciation_method: "straight_line" | "none"; useful_life_months: number | null; status: string }>(tx, sql`
        select a.id, a.tag, a.name, a.category, d.name as dept, a.location, a.custodian, a.acquired_on::text, a.cost::text, a.residual_value::text, a.depreciation_method, a.useful_life_months, a.status
        from assets a left join departments d on d.id = a.department_id where a.status <> 'disposed' order by a.category, a.tag`);
      const asOf = new Date().toISOString().slice(0, 10);
      const out = rs.map((r) => { const dep = depreciate({ cost: r.cost, residualValue: r.residual_value, depreciationMethod: r.depreciation_method, usefulLifeMonths: r.useful_life_months, acquiredOn: r.acquired_on }, asOf);
        return { id: r.id, tag: r.tag, name: r.name, category: r.category, location: [r.dept, r.location, r.custodian].filter(Boolean).join(" · ") || null, acquired: r.acquired_on, status: r.status.replace(/_/g, " "), cost: m(r.cost).toFixed(2), accumulated: dep.accumulated, nbv: dep.netBookValue }; });
      return { columns: [{ key: "tag", label: "Tag", kind: "text" }, { key: "name", label: "Asset", kind: "text" }, { key: "category", label: "Category", kind: "text" }, { key: "location", label: "Department · location · custodian", kind: "text" }, { key: "acquired", label: "Acquired", kind: "date" }, { key: "status", label: "Status", kind: "text" }, { key: "cost", label: "Cost", kind: "money" }, { key: "accumulated", label: "Depreciated", kind: "money" }, { key: "nbv", label: "Book value", kind: "money" }],
        rows: out, totals: { tag: `${out.length} assets`, cost: sum(out, "cost"), accumulated: sum(out, "accumulated"), nbv: sum(out, "nbv") }, note: "Straight-line depreciation in whole months to today. Disposed assets are not included.", link: { col: "tag", path: (r) => `/assets/${r.id}` } };
    },
  },
  {
    key: "asset-disposals", title: "Asset disposals", description: "Assets sold, scrapped, donated or written off in a period, with the gain or loss on each.",
    perms: [["assets.view"]], feature: "fixed_assets", params: ["range"],
    async run(tx, _ctx, p) {
      const rs = await rows<{ id: string; tag: string; name: string; category: string; disposed_on: string; disposal_method: string; cost: string; residual_value: string; depreciation_method: "straight_line" | "none"; useful_life_months: number | null; acquired_on: string; proceeds: string | null; reason: string | null }>(tx, sql`
        select id, tag, name, category, disposed_on::text, disposal_method, cost::text, residual_value::text, depreciation_method, useful_life_months, acquired_on::text, disposal_proceeds::text as proceeds, disposal_reason as reason
        from assets where status = 'disposed' and disposed_on between ${p.from} and ${p.to} order by disposed_on, tag`);
      const out = rs.map((r) => { const nbv = depreciate({ cost: r.cost, residualValue: r.residual_value, depreciationMethod: r.depreciation_method, usefulLifeMonths: r.useful_life_months, acquiredOn: r.acquired_on, disposedOn: r.disposed_on }, r.disposed_on).netBookValue;
        const proceeds = m(r.proceeds ?? 0).toFixed(2);
        return { id: r.id, tag: r.tag, name: r.name, category: r.category, disposed: r.disposed_on, method: r.disposal_method.replace(/_/g, " "), reason: r.reason, cost: m(r.cost).toFixed(2), nbv, proceeds, gain: sub(proceeds, nbv) }; });
      return { columns: [{ key: "tag", label: "Tag", kind: "text" }, { key: "name", label: "Asset", kind: "text" }, { key: "disposed", label: "Disposed", kind: "date" }, { key: "method", label: "How", kind: "text" }, { key: "reason", label: "Reason", kind: "text" }, { key: "cost", label: "Cost", kind: "money" }, { key: "nbv", label: "Book value", kind: "money" }, { key: "proceeds", label: "Proceeds", kind: "money" }, { key: "gain", label: "Gain / (loss)", kind: "money" }],
        rows: out, totals: { tag: `${out.length} disposals`, cost: sum(out, "cost"), nbv: sum(out, "nbv"), proceeds: sum(out, "proceeds"), gain: sum(out, "gain") }, link: { col: "tag", path: (r) => `/assets/${r.id}` } };
    },
  },
  {
    key: "stock-valuation", title: "Stock on hand", description: "Every active stock item with the quantity in store, average cost, value and reorder status.",
    perms: [["stock.view"]], feature: "stock", params: [],
    async run(tx) {
      const rs = await rows<{ id: string; code: string; name: string; category: string | null; unit: string; on_hand: string; avg_cost: string; reorder_level: string }>(tx, sql`
        select id, code, name, category, unit, on_hand::text, avg_cost::text, reorder_level::text from stock_items where active order by category nulls last, name`);
      const out = rs.map((r) => ({ id: r.id, code: r.code, name: r.name, category: r.category, unit: r.unit, on_hand: Number(r.on_hand), avg_cost: m(r.avg_cost).toFixed(2), value: m(r.on_hand).times(m(r.avg_cost)).toFixed(2),
        status: m(r.reorder_level).gt(0) && m(r.on_hand).lte(m(r.reorder_level)) ? "Reorder" : "OK" }));
      return { columns: [{ key: "code", label: "Code", kind: "text" }, { key: "name", label: "Item", kind: "text" }, { key: "category", label: "Category", kind: "text" }, { key: "unit", label: "Unit", kind: "text" }, { key: "on_hand", label: "On hand", kind: "number" }, { key: "avg_cost", label: "Average cost", kind: "money" }, { key: "value", label: "Value", kind: "money" }, { key: "status", label: "Status", kind: "text" }],
        rows: out, totals: { code: `${out.length} items`, value: sum(out, "value") }, link: { col: "code", path: (r) => `/stock/${r.id}` } };
    },
  },
  {
    key: "stock-usage", title: "Stock used by department", description: "The value and quantity of stock issued to each department in a period.",
    perms: [["stock.view"]], feature: "stock", params: ["range"],
    async run(tx, _ctx, p) {
      const rs = await rows<{ dept: string; item: string; unit: string; qty: string; value: string }>(tx, sql`
        select coalesce(d.name, 'Not assigned') as dept, i.name as item, i.unit, sum(mv.quantity)::text as qty, coalesce(sum(mv.value), 0)::text as value
        from stock_movements mv join stock_items i on i.id = mv.item_id left join departments d on d.id = mv.department_id
        where mv.movement_type = 'issue' and mv.occurred_on between ${p.from} and ${p.to}
        group by d.name, i.name, i.unit order by 1, sum(mv.value) desc`);
      const out = rs.map((r) => ({ department: r.dept, item: r.item, quantity: `${Number(r.qty)} ${r.unit}`, value: m(r.value).toFixed(2) }));
      return { columns: [{ key: "department", label: "Department", kind: "text" }, { key: "item", label: "Item", kind: "text" }, { key: "quantity", label: "Quantity", kind: "text" }, { key: "value", label: "Value", kind: "money" }],
        rows: out, totals: { department: "Total", value: sum(out, "value") }, note: "Valued at the average cost when each item was issued." };
    },
  },
];

export function availableReports(ctx: OrgContext) {
  if (!ctx.features.has("reports")) return [];
  return REPORTS.filter((r) => (!r.types || r.types.includes(ctx.org.type)) && (!r.feature || ctx.features.has(r.feature as never)) && r.perms.every((any) => any.some((p) => ctx.permissions.has(p))));
}

const iso = /^\d{4}-\d{2}-\d{2}$/;
export async function runReport(ctx: OrgContext, key: string, params: ReportParams) {
  requireFeature(ctx, "reports");
  const def = REPORTS.find((r) => r.key === key);
  if (!def || (def.types && !def.types.includes(ctx.org.type))) throw new NotFoundError("Report not found.");
  if (!availableReports(ctx).includes(def)) throw new ForbiddenError("You do not have access to this report.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const years = await rows<{ id: string; label: string; start_date: string; end_date: string; status: string }>(tx, sql`select id, label, start_date::text, end_date::text, status from financial_years order by start_date desc`);
    const current = years.find((y) => y.status === "open") ?? years[0];
    const year = years.find((y) => y.id === params.year) ?? current;
    const today = new Date().toISOString().slice(0, 10);
    const from = params.from && iso.test(params.from) ? params.from : (current?.start_date ?? `${today.slice(0, 4)}-01-01`);
    const to = params.to && iso.test(params.to) ? params.to : today;
    if (from > to) throw new ValidationError("The start date must be before the end date.");
    const p = { year: year?.id ?? "00000000-0000-0000-0000-000000000000", from, to };
    const result = def.params.includes("year") && !year ? { columns: [], rows: [], note: "Create a financial year first." } as ReportResult : await def.run(tx, ctx, p);
    return { def, result, params: p, years, yearLabel: year?.label ?? null };
  });
}

// ---------------------------------------------------------------- dashboard
export async function dashboard(ctx: OrgContext) {
  const has = (p: string) => ctx.permissions.has(p);
  const f = (k: string) => ctx.features.has(k as never);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const one = async (q: ReturnType<typeof sql>) => ((await tx.execute(q)).rows[0] ?? {}) as Record<string, string>;
    const out: {
      myRequests?: Record<string, number>; myApprovals?: number; budget?: { label: string; allocation: string; committed: string; spent: string; paid: string; available: string };
      monthly?: { month: string; spent: string }[]; procurement?: { awaiting: number; openRfqs: number }; orders?: { pendingApproval: number; toIssue: number; awaitingDelivery: number };
      invoices?: { awaitingApproval: number; discrepancies: number }; payments?: { due: number; dueAmount: string; overdue: number }; stock?: { low: number; items: number }; sales?: { outstanding: string; overdue: string; overdueCount: number }; council?: { stage: string; n: number }[];
    } = {};
    if (f("purchase_requests") && ctx.memberId) {
      const r = await rows<{ status: string; n: string }>(tx, sql`select status, count(*)::text as n from purchase_requests where requester_member_id = ${ctx.memberId} and status not in ('cancelled') group by status`);
      out.myRequests = Object.fromEntries(r.map((x) => [x.status, Number(x.n)]));
    }
    if (f("approvals") && has("approvals.act") && ctx.memberId) {
      out.myApprovals = Number((await one(sql`select count(*)::text as n from approval_tasks where member_id = ${ctx.memberId} and status = 'pending'`)).n ?? 0);
    }
    if (f("budgets") && has("budgets.view")) {
      const y = await one(sql`select id, label from financial_years where status = 'open' order by start_date desc limit 1`);
      if (y.id) {
        const t = (await lineTotals(tx, y.id)).reduce((a, l) => ({ allocation: add(a.allocation, l.allocation), committed: add(a.committed, l.commitment), spent: add(a.spent, l.expenditure), paid: add(a.paid, l.paid) }), { allocation: "0", committed: "0", spent: "0", paid: "0" });
        out.budget = { label: y.label!, ...t, available: sub(sub(t.allocation, t.committed), t.spent) };
        const mon = await rows<{ month: string; spent: string }>(tx, sql`
          select to_char(gs.m, 'YYYY-MM') as month, coalesce(sum(e.amount), 0)::text as spent
          from generate_series(date_trunc('month', now() at time zone ${ctx.org.timeZone}) - interval '11 months', date_trunc('month', now() at time zone ${ctx.org.timeZone}), interval '1 month') gs(m)
          left join budget_ledger e on e.entry_type = 'expenditure' and date_trunc('month', e.created_at at time zone ${ctx.org.timeZone}) = gs.m
          group by gs.m order by gs.m`);
        out.monthly = mon.map((x) => ({ month: x.month, spent: m(x.spent).toFixed(2) }));
      }
    }
    if (has("procurement.process") && (f("rfq") || f("council_procurement_tracking"))) {
      const a = await one(sql`select (select count(*) from purchase_requests where status in ('approved','sent_to_procurement'))::text as awaiting, (select count(*) from rfqs where status in ('open','evaluating'))::text as rfqs`);
      out.procurement = { awaiting: Number(a.awaiting ?? 0), openRfqs: Number(a.rfqs ?? 0) };
    }
    if (ctx.org.type !== "council" && f("purchase_orders") && ["po.manage", "po.approve", "po.issue", "receiving.record"].some(has)) {
      const a = await one(sql`select count(*) filter (where status = 'pending_approval')::text as p, count(*) filter (where status = 'approved')::text as i, count(*) filter (where status in ('issued','partially_received'))::text as d from purchase_orders`);
      out.orders = { pendingApproval: Number(a.p ?? 0), toIssue: Number(a.i ?? 0), awaitingDelivery: Number(a.d ?? 0) };
    }
    if (ctx.org.type !== "council" && f("invoices") && ["invoices.manage", "invoices.verify"].some(has)) {
      const a = await one(sql`select count(*) filter (where status = 'received')::text as w, count(*) filter (where status = 'received' and match_status = 'discrepancy')::text as d from invoices`);
      out.invoices = { awaitingApproval: Number(a.w ?? 0), discrepancies: Number(a.d ?? 0) };
    }
    if (ctx.org.type !== "council" && f("payments") && ["payments.record", "invoices.verify"].some(has)) {
      const a = await one(sql`select count(*)::text as n, coalesce(sum(i.total - coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id and p.status = 'recorded'), 0)), 0)::text as amt,
        count(*) filter (where i.due_date < (now() at time zone ${ctx.org.timeZone})::date)::text as overdue from invoices i where i.status in ('approved','partially_paid')`);
      out.payments = { due: Number(a.n ?? 0), dueAmount: m(a.amt ?? "0").toFixed(2), overdue: Number(a.overdue ?? 0) };
    }
    if (f("stock") && ["stock.manage", "stock.issue"].some(has)) {
      const a = await one(sql`select count(*) filter (where reorder_level > 0 and on_hand <= reorder_level)::text as low, count(*)::text as n from stock_items where active`);
      if (Number(a.n ?? 0) > 0) out.stock = { low: Number(a.low ?? 0), items: Number(a.n ?? 0) };
    }
    if (ctx.org.type !== "council" && f("sales") && has("sales.view")) {
      const a = await one(sql`select coalesce(sum(total - paid_amount - credited_amount), 0)::text as o,
        coalesce(sum(case when coalesce(due_date, issue_date) < (now() at time zone ${ctx.org.timeZone})::date then total - paid_amount - credited_amount end), 0)::text as od,
        count(*) filter (where coalesce(due_date, issue_date) < (now() at time zone ${ctx.org.timeZone})::date)::text as n
        from sales_docs where kind = 'invoice' and status in ('issued', 'partially_paid')`);
      out.sales = { outstanding: m(a.o ?? "0").toFixed(2), overdue: m(a.od ?? "0").toFixed(2), overdueCount: Number(a.n ?? 0) };
    }
    if (ctx.org.type === "council" && f("council_procurement_tracking") && ["procurement.process", "council.finance", "council.references", "requests.view_all"].some(has)) {
      const r = await rows<{ stage: CouncilStage; n: string }>(tx, sql`select council_stage as stage, count(*)::text as n from purchase_requests where council_stage is not null and status not in ('cancelled','completed') group by council_stage`);
      const order = Object.keys(STAGE_LABEL) as CouncilStage[];
      out.council = order.map((s) => ({ stage: STAGE_LABEL[s], n: Number(r.find((x) => x.stage === s)?.n ?? 0) }));
    }
    return out;
  });
}
