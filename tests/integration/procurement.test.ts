import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { acceptInvitation, inviteMember } from "@/modules/members/service";
import { listRoles } from "@/modules/roles/service";
import { createLine, createYear, lineDetail, saveActivityCode, setYearStatus } from "@/modules/budgets/service";
import { createRequest, decide, getRequest, saveWorkflow, submitRequest } from "@/modules/requests/service";
import { getSupplier, listSuppliers, revealBankDetails, saveSupplier, setBankDetails, setSupplierStatus } from "@/modules/suppliers/service";
import { addQuotation, addReference, createRfq, getRfq, removeReference, selectQuotation, councilTracking } from "@/modules/procurement/service";
import { ctxFor, expectDbError, makeOrg, makeUser } from "./helpers";
import type { SessionUser } from "@/modules/access/context";

const yr = new Date().getFullYear();
type Org = { id: string; slug: string };

async function join(org: Org, owner: SessionUser, user: SessionUser, roleKey: string) {
  const c = await ctxFor(org.slug, owner);
  const { link } = await inviteMember(c, { email: user.email, roleIds: [(await listRoles(c)).find((r) => r.key === roleKey)!.id] }, "http://t");
  await acceptInvitation(user, link.split("/invite/")[1]!);
}
/** An org with a budget line, an approver, and one approved request for 10,000. */
async function setup(type: "council" | "business") {
  const owner = await makeUser(`${type} owner`), emp = await makeUser(`${type} emp`), proc = await makeUser(`${type} proc`), fin = await makeUser(`${type} fin`);
  const org = await makeOrg(owner, type);
  await join(org, owner, emp, "employee"); await join(org, owner, proc, "procurement_officer"); await join(org, owner, fin, "finance_officer");
  const c = await ctxFor(org.slug, owner);
  const fy = await createYear(c, { label: String(yr), startDate: `${yr}-01-01`, endDate: `${yr}-12-31` });
  await setYearStatus(c, fy, "open");
  const code = await saveActivityCode(c, null, { code: "ACT-1", name: "Works" });
  const line = await createLine(c, { financialYearId: fy, activityCodeId: code, originalAmount: "50000" });
  await saveWorkflow(c, null, { name: "Owner", steps: [{ name: "Owner", mode: "any", type: "members", memberIds: [c.memberId] }] });
  const e = await ctxFor(org.slug, emp);
  const req = await createRequest(e, { title: "Office chairs", activityCodeId: code, items: [{ description: "Chair", quantity: "10", unitPrice: "1000" }] });
  await submitRequest(e, req);
  await decide(c, req, { decision: "approve" });
  return { owner, emp, proc, fin, org, line, req };
}

let biz: Awaited<ReturnType<typeof setup>>, council: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { biz = await setup("business"); council = await setup("council"); });

describe("suppliers", () => {
  it("encrypts bank details and only reveals them to finance, with an audit entry", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc), f = await ctxFor(biz.org.slug, biz.fin);
    const id = await saveSupplier(p, null, { code: "acme", name: "Acme Traders", email: "sales@acme.test" });
    await expect(setBankDetails(p, id, { bankName: "BML", accountName: "Acme", accountNumber: "7701234567890" })).rejects.toThrow(/permission/);
    await setBankDetails(f, id, { bankName: "BML", accountName: "Acme", accountNumber: "7701234567890" });
    const raw = await withTenant(biz.org.id, biz.owner.id, (tx) => tx.execute(sql`select bank_details_enc from suppliers where id = ${id}`));
    expect(String((raw.rows[0] as { bank_details_enc: string }).bank_details_enc)).not.toContain("7701234567890");
    const { supplier } = await getSupplier(p, id);
    expect(supplier).not.toHaveProperty("bankDetailsEnc");
    expect(supplier.bankAccountHint).toBe("••••7890");
    await expect(revealBankDetails(p, id)).rejects.toThrow(/permission/);
    expect((await revealBankDetails(f, id))?.accountNumber).toBe("7701234567890");
    await expect(saveSupplier(p, null, { code: "ACME", name: "Duplicate" })).rejects.toThrow(/already uses/);
  });
});

describe("RFQs and quotations", () => {
  let rfq: string, cheap: string, dear: string, blocked: string;
  it("an RFQ moves the request into procurement", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc);
    const [acme] = await listSuppliers(p, { q: "acme" });
    cheap = acme!.id;
    dear = await saveSupplier(p, null, { code: "BETA", name: "Beta Supplies" });
    blocked = await saveSupplier(p, null, { code: "BAD", name: "Bad Co" });
    rfq = await createRfq(p, biz.req, { title: "Chairs RFQ", supplierIds: [cheap, dear] });
    expect((await getRequest(p, biz.req)).r.status).toBe("in_procurement");
    await expect(createRfq(p, biz.req, { title: "Second" })).rejects.toThrow(/already has an active RFQ/);
  });
  it("records quotations and flags facts without choosing", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc);
    const today = new Date().toISOString().slice(0, 10);
    await addQuotation(p, rfq, { supplierId: cheap, quoteDate: today, taxAmount: "800", items: [{ description: "Chair", quantity: "10", unitPrice: "900" }] });
    await addQuotation(p, rfq, { supplierId: dear, quoteDate: today, taxAmount: "880", deliveryDays: "3", items: [{ description: "Chair", quantity: "10", unitPrice: "990" }] });
    await setSupplierStatus(p, blocked, "blocked", "Failed delivery last year");
    await expect(addQuotation(p, rfq, { supplierId: blocked, quoteDate: today, items: [{ description: "Chair", quantity: "1", unitPrice: "1" }] })).rejects.toThrow(/blocked/);
    const { comparison, rfq: r } = await getRfq(p, rfq);
    expect(r.status).toBe("evaluating");
    expect(comparison.map((c) => [c.supplier, c.q.total, c.flags.lowest, c.flags.overApproved])).toEqual([["Acme Traders", "9800.00", true, false], ["Beta Supplies", "10780.00", false, true]]);
    expect(comparison.every((c) => c.q.status === "received")).toBe(true);
  });
  it("selection needs the decide permission and a fuller reason when not the lowest", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc), o = await ctxFor(biz.org.slug, biz.owner);
    const { comparison } = await getRfq(p, rfq);
    const beta = comparison.find((c) => c.supplier === "Beta Supplies")!;
    await expect(selectQuotation(p, rfq, { quotationId: beta.q.id, reason: "Faster delivery for sure" })).rejects.toThrow(/permission/);
    await expect(selectQuotation(o, rfq, { quotationId: beta.q.id, reason: "Faster delivery" })).rejects.toThrow(/fuller justification/);
    await selectQuotation(o, rfq, { quotationId: beta.q.id, reason: "Delivers in 3 days; Acme cannot deliver before the event." });
    const after = await getRfq(p, rfq);
    expect(after.rfq.status).toBe("awarded");
    expect(after.rfq.decisionNotLowest).toBe(true);
    expect(after.comparison.map((c) => c.q.status).sort()).toEqual(["not_selected", "selected"]);
  });
});

describe("council edition: VIYA references", () => {
  it("cannot be recorded for a company, even directly in the database", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    await expect(addReference(o, biz.req, { refType: "viya_po", refNo: "PO-1" })).rejects.toThrow(/not found/i);
    await expectDbError(withTenant(biz.org.id, biz.owner.id, (tx) => tx.execute(sql`insert into official_references (org_id, request_id, ref_type, ref_no, recorded_by) values (${biz.org.id}, ${biz.req}, 'viya_po', 'X', ${biz.owner.id})`)), /only available to councils/);
  });
  it("records VIYA numbers, advances the stage, and a VIYA payment is spent and paid in the budget", async () => {
    const p = await ctxFor(council.org.slug, council.proc), f = await ctxFor(council.org.slug, council.fin), o = await ctxFor(council.org.slug, council.owner);
    expect((await lineDetail(o, council.line)).line.balance).toMatchObject({ commitment: "10000.00", available: "40000.00" });
    await addReference(p, council.req, { refType: "viya_po", refNo: "VPO/2026/77", refDate: `${yr}-03-01` });
    await expect(addReference(p, council.req, { refType: "viya_po", refNo: "VPO/2026/77" })).rejects.toThrow(/already recorded/);
    await expect(addReference(p, council.req, { refType: "viya_payment", refNo: "PAY-1", amount: "4000" })).rejects.toThrow(/permission/);
    await expect(addReference(f, council.req, { refType: "viya_payment", refNo: "PAY-1" })).rejects.toThrow(/amount/);
    await addReference(f, council.req, { refType: "viya_payment", refNo: "PAY-1", amount: "4000" });
    expect((await lineDetail(o, council.line)).line.balance).toMatchObject({ commitment: "6000.00", expenditure: "4000.00", paid: "4000.00", available: "40000.00" });
    const t = await councilTracking(o, council.req);
    expect(t!.paid).toBe("4000.00");
    expect(t!.stages.map((s) => s.x.stage)).toEqual(["viya_po_issued", "paid_in_viya"]);
    const pay = t!.refs.find((r) => r.x.refType === "viya_payment")!;
    await expect(removeReference(p, pay.x.id, "typo")).rejects.toThrow(/cannot be removed/);
  });
});
