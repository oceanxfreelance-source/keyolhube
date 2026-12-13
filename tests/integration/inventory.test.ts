import { beforeAll, describe, expect, it } from "vitest";
import { disposeAsset, getAsset, listAssets, registerAsset, setAssetStatus, transferAsset } from "@/modules/assets/service";
import { adjustStock, getStockItem, issueStock, listStockItems, receiveStock, saveStockItem } from "@/modules/stock/service";
import { saveDepartment } from "@/modules/departments/service";
import { availableReports, dashboard, runReport } from "@/modules/reports/service";
import { appClient, ctxFor, expectDbError, makeOrg, makeUser } from "./helpers";
import { setup } from "./fixtures";

const today = new Date().toISOString().slice(0, 10);
let biz: Awaited<ReturnType<typeof setup>>, council: Awaited<ReturnType<typeof setup>>, dept: string;

beforeAll(async () => {
  biz = await setup("business");
  council = await setup("council");
  dept = await saveDepartment(await ctxFor(biz.org.slug, biz.owner), null, { code: "HK", name: "Housekeeping" });
});

describe("fixed asset register", () => {
  it("registers, moves, repairs and disposes of an asset with a full history", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin);
    const id = await registerAsset(f, { name: "Delivery van", category: "Vehicles & vessels", serialNo: "P-1234", acquiredOn: "2025-01-10", cost: "240,000", residualValue: "24000", depreciationMethod: "straight_line", usefulLifeYears: "8", departmentId: dept, requestNumber: "" });
    const a = await getAsset(f, id);
    expect(a.asset.tag).toMatch(/^AST-\d{4}-0001$/);
    expect(a.asset.usefulLifeMonths).toBe(96);
    expect(a.dep.monthly).toBe("2250.00");
    await transferAsset(f, id, { departmentId: "", location: "Garage", custodian: "Ali", note: "Moved to transport pool" });
    await expect(setAssetStatus(f, id, { status: "under_repair", note: "" })).rejects.toThrow(/note/);
    await setAssetStatus(f, id, { status: "under_repair", note: "Gearbox" });
    const r = await disposeAsset(f, id, { disposedOn: today, method: "sold", proceeds: "150000", reason: "Sold at auction, board decision 12/2026", confirm: "on" });
    expect(Number(r.gainLoss)).toBeCloseTo(150000 - Number(r.netBookValue), 2);
    await expect(transferAsset(f, id, { location: "X" })).rejects.toThrow(/disposed/);
    const h = await getAsset(f, id);
    expect(h.events.map((e) => e.e.eventType)).toEqual(["disposed", "status_changed", "transferred", "registered"]);
    expect((await listAssets(f, { status: "active" })).rows.find((x) => x.id === id)).toBeUndefined();
  });

  it("checks inputs and permissions", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin), e = await ctxFor(biz.org.slug, biz.emp), p = await ctxFor(biz.org.slug, biz.proc);
    const base = { name: "Laptop", category: "Computers & IT equipment", acquiredOn: today, cost: "15000", depreciationMethod: "straight_line", usefulLifeYears: "3" };
    await expect(registerAsset(f, { ...base, residualValue: "20000" })).rejects.toThrow(/Residual/);
    await expect(registerAsset(f, { ...base, usefulLifeYears: "" })).rejects.toThrow(/useful life/);
    await expect(registerAsset(f, { ...base, requestNumber: "PR-1999-0001" })).rejects.toThrow(/No purchase request/);
    await expect(registerAsset(e, base)).rejects.toThrow(/permission/);
    const id = await registerAsset(p, base);
    await expect(disposeAsset(p, id, { disposedOn: today, method: "scrapped", reason: "Broken beyond repair", confirm: "on" })).rejects.toThrow(/permission/);
    await expect(disposeAsset(f, id, { disposedOn: today, method: "scrapped", proceeds: "100", reason: "Broken beyond repair", confirm: "on" })).rejects.toThrow(/Only a sale/);
    await expect(disposeAsset(f, id, { disposedOn: today, method: "scrapped", reason: "Broken beyond repair" })).rejects.toThrow(/confirm/i);
  });

  it("works for councils too, and the history cannot be rewritten", async () => {
    const f = await ctxFor(council.org.slug, council.fin);
    const id = await registerAsset(f, { name: "Council boat", category: "Vehicles & vessels", acquiredOn: today, cost: "500000", depreciationMethod: "straight_line", usefulLifeYears: "10", reference: "VIYA PO/2026/0001" });
    expect((await runReport(f, "asset-register", {})).result.rows).toEqual([expect.objectContaining({ name: "Council boat", nbv: "500000.00" })]);
    const db = await appClient();
    try {
      await db.query("select set_config('app.org_id', $1, false)", [council.org.id]);
      await expectDbError(db.query("update asset_events set note = 'x' where asset_id = $1", [id]), /permission denied/);
      await expectDbError(db.query("delete from asset_events where asset_id = $1", [id]), /permission denied/);
    } finally { await db.end(); }
  });
});

describe("stock", () => {
  it("keeps quantities and a weighted average cost, and refuses to go below zero", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc);
    const id = await saveStockItem(p, null, { code: "cln-bleach", name: "Bleach 5 L", category: "Cleaning", unit: "bottle", reorderLevel: "10", reorderQty: "40" });
    await receiveStock(p, id, { quantity: "20", unitCost: "50" });
    await receiveStock(p, id, { quantity: "10", unitCost: "80" });
    let it = (await getStockItem(p, id)).item;
    expect([it.code, it.onHand, it.avgCost, it.value]).toEqual(["CLN-BLEACH", "30.000", "60.0000", "1800.00"]);
    const mv = await issueStock(p, id, { quantity: "25", departmentId: dept, issuedTo: "Mariyam" });
    expect([mv.unitCost, mv.value, mv.balanceAfter]).toEqual(["60.0000", "1500.00", "5.000"]);
    await expect(issueStock(p, id, { quantity: "6", departmentId: dept })).rejects.toThrow(/Not enough stock/);
    await expect(issueStock(p, id, { quantity: "1" })).rejects.toThrow(/department or/);
    await expect(adjustStock(p, id, { direction: "remove", quantity: "2", reason: "" })).rejects.toThrow(/Reason/);
    await adjustStock(p, id, { direction: "remove", quantity: "2", reason: "Two bottles leaking" });
    it = (await getStockItem(p, id)).item;
    expect([it.onHand, it.low]).toEqual(["3.000", true]);
    expect((await listStockItems(p, { filter: "low" })).rows.map((r) => r.code)).toEqual(["CLN-BLEACH"]);
    expect((await dashboard(p)).stock).toEqual({ low: 1, items: 1 });
    expect((await runReport(p, "stock-usage", {})).result.rows).toEqual([{ department: "Housekeeping", item: "Bleach 5 L", quantity: "25 bottle", value: "1500.00" }]);
  });

  it("enforces the balance in the database, not just in the app", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc);
    const id = await saveStockItem(p, null, { code: "PAPER", name: "A4 paper", unit: "ream" });
    await receiveStock(p, id, { quantity: "5", unitCost: "70" });
    const db = await appClient();
    try {
      await db.query("select set_config('app.org_id', $1, false)", [biz.org.id]);
      await expectDbError(db.query("insert into stock_movements (org_id, item_id, movement_type, quantity, recorded_by) values ($1, $2, 'issue', 6, $3)", [biz.org.id, id, biz.proc.id]), /Not enough stock/);
      await expectDbError(db.query("update stock_items set on_hand = 100 where id = $1", [id]), /only through stock movements/);
      await expectDbError(db.query("delete from stock_movements where item_id = $1", [id]), /permission denied/);
    } finally { await db.end(); }
    expect((await getStockItem(p, id)).item.onHand).toBe("5.000");
  });

  it("is invisible to other organisations and to people without access", async () => {
    const other = await makeUser("outsider"); const o2 = await makeOrg(other, "business");
    const c2 = await ctxFor(o2.slug, other);
    expect((await listStockItems(c2)).rows).toEqual([]);
    expect((await listAssets(c2)).rows).toEqual([]);
    const e = await ctxFor(biz.org.slug, biz.emp);
    await expect(listStockItems(e)).rejects.toThrow(/permission/);
    expect(availableReports(e).map((r) => r.key)).not.toContain("stock-valuation");
  });
});
