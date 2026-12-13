import { beforeAll, describe, expect, it } from "vitest";
import { createLine, createYear, saveActivityCode, setYearStatus } from "@/modules/budgets/service";
import { createRequest, getRequest, submitRequest } from "@/modules/requests/service";
import { saveSupplier } from "@/modules/suppliers/service";
import { createPo, decidePo, getPo, issuePo, recordReceipt, submitPo } from "@/modules/orders/service";
import { decideInvoice, enterInvoice, getInvoice, recordPayment } from "@/modules/invoices/service";
import { getSettings, updateSettings } from "@/modules/organisations/service";
import { ctxFor, expectDbError, makeOrg, makeUser, ownerQuery } from "./helpers";
import { join, setup } from "./fixtures";

const yr = new Date().getFullYear();
const today = new Date().toISOString().slice(0, 10);
const base = { financialYearStartMonth: 1, financialYearStartDay: 1, budgetControlDefault: "warn", requestNumberFormat: "PR-{YYYY}-{SEQ:4}" };

describe("sole proprietorship edition", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>, org: { id: string; slug: string }, code: string;
  beforeAll(async () => {
    owner = await makeUser("Sole owner");
    org = await makeOrg(owner, "sole_trader");
    const c = await ctxFor(org.slug, owner);
    const fy = await createYear(c, { label: String(yr), startDate: `${yr}-01-01`, endDate: `${yr}-12-31` });
    await setYearStatus(c, fy, "open");
    code = await saveActivityCode(c, null, { code: "OPS", name: "Operations" });
    await createLine(c, { financialYearId: fy, activityCodeId: code, originalAmount: "20000" });
  });

  it("starts with approvals switched off and the full company edition", async () => {
    const c = await ctxFor(org.slug, owner);
    expect(c.org.type).toBe("sole_trader");
    expect(c.approvalsRequired).toBe(false);
    for (const f of ["purchase_orders", "invoices", "payments", "budgets", "fixed_assets", "stock"] as const) expect(c.features.has(f)).toBe(true);
    expect(c.features.has("viya_references")).toBe(false);
  });

  it("one person runs request → PO → receipt → invoice → payment alone, and every waived approval is logged", async () => {
    const c = await ctxFor(org.slug, owner);
    const req = await createRequest(c, { title: "Printer ink", activityCodeId: code, items: [{ description: "Ink", quantity: "4", unitPrice: "500" }] });
    await submitRequest(c, req);
    expect((await getRequest(c, req)).r.status).toBe("approved");

    const sup = await saveSupplier(c, null, { code: "INK", name: "Ink Shop" });
    const po = await createPo(c, req, { supplierId: sup, lines: [{ description: "Ink", quantity: "4", unitPrice: "500" }] });
    await submitPo(c, po);
    const p = await getPo(c, po);
    expect(p.po.status).toBe("approved");
    expect(p.po.approvalWaived).toBe(true);
    expect(p.po.approvedBy).toBe(owner.id);
    await issuePo(c, po);
    await recordReceipt(c, { poId: po }, { receivedOn: today, lines: [{ poLineId: p.lines[0]!.id, quantityReceived: "4" }] });

    const inv = await enterInvoice(c, { poId: po, supplierInvoiceNo: "INK-1", invoiceDate: today, lines: [{ poLineId: p.lines[0]!.id, description: "Ink", quantity: "4", unitPrice: "500" }] });
    await decideInvoice(c, inv, { decision: "approve" });
    const i = await getInvoice(c, inv);
    expect(i.i.status).toBe("approved");
    expect(i.i.approvalWaived).toBe(true);
    await recordPayment(c, inv, { amount: "2000", paidOn: today, method: "bank_transfer" });
    expect((await getInvoice(c, inv)).i.status).toBe("paid");

    const log = await ownerQuery("select action from audit_logs where org_id = $1 and action like '%without_approval' order by seq", [org.id]);
    expect(log.rows.map((r) => r.action)).toEqual(["request.approved_without_approval", "po.approved_without_approval", "invoice.approved_without_approval"]);
  });

  it("the owner can switch approvals on; then self-approval is refused again", async () => {
    const c = await ctxFor(org.slug, owner);
    await updateSettings(c, { ...base, approvals: "required" });
    expect((await getSettings(c)).settings.approvalsRequired).toBe(true);
    const c2 = await ctxFor(org.slug, owner);
    expect(c2.approvalsRequired).toBe(true);
    const req = await createRequest(c2, { title: "Paper", activityCodeId: code, items: [{ description: "A4", quantity: "1", unitPrice: "100" }] });
    // Nobody else can approve: submission is refused rather than silently approved.
    await expect(submitRequest(c2, req)).rejects.toThrow(/cannot approve your own|No one can approve/);
    // Leaving the field out keeps the current value.
    await updateSettings(c2, { ...base, budgetControlDefault: "block" });
    expect((await getSettings(c2)).settings.approvalsRequired).toBe(true);
    await updateSettings(c2, { ...base, approvals: "off" });
    expect((await ctxFor(org.slug, owner)).approvalsRequired).toBe(false);
  });
});

describe("approvals switch is guarded", () => {
  let biz: Awaited<ReturnType<typeof setup>>, council: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { biz = await setup("business"); council = await setup("council"); });

  it("companies keep approvals on by default and only the owner can change it", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    expect(o.approvalsRequired).toBe(true);
    const mgr = await makeUser("Manager");
    await join(biz.org, biz.owner, mgr, "manager");
    const m = await ctxFor(biz.org.slug, mgr);
    await expect(updateSettings(m, { ...base, approvals: "off" })).rejects.toThrow();
    expect((await getSettings(o)).settings.approvalsRequired).toBe(true);
  });

  it("the database refuses waived approvals while approvals are required", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc), o = await ctxFor(biz.org.slug, biz.owner);
    const sup = await saveSupplier(p, null, { code: "GD", name: "Guard Co" });
    const po = await createPo(p, biz.req, { supplierId: sup, lines: [{ description: "Chair", quantity: "10", unitPrice: "1000" }] });
    await submitPo(p, po);
    await expect(decidePo(p, po, true, "")).rejects.toThrow();
    expect((await getPo(o, po)).po.status).toBe("pending_approval");
    await decidePo(o, po, true, "");
    await expectDbError(ownerQuery("update purchase_orders set approval_waived = true where id = $1", [po]), /Approvals are required/);
    // Without a waiver, the creator can never be recorded as the approver.
    await expectDbError(ownerQuery("update purchase_orders set approved_by = created_by where id = $1", [po]), /purchase_orders_sod_check/);
  });

  it("councils can never switch approvals off", async () => {
    const o = await ctxFor(council.org.slug, council.owner);
    await expect(updateSettings(o, { ...base, approvals: "off" })).rejects.toThrow(/Councils always use approvals/);
    await expectDbError(ownerQuery("update organisation_settings set approvals_required = false where org_id = $1", [council.org.id]), /Councils cannot switch approvals off/);
    expect((await ctxFor(council.org.slug, council.owner)).approvalsRequired).toBe(true);
  });
});
