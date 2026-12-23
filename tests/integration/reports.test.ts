import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee, setEmployeeStatus } from "@/modules/hr/service";
import { availableReports, REPORTS, runReport } from "@/modules/reports/service";
import { xlsx } from "@/lib/xlsx";
import { ctxFor } from "./helpers";
import { setup } from "./fixtures";

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
let biz: Awaited<ReturnType<typeof setup>>;

beforeAll(async () => {
  biz = await setup("business");
  const h = await ctxFor(biz.org.slug, biz.hr);
  await saveEmployee(h, null, { employeeNo: "R1", fullName: "Local Woman", nationality: "MV", gender: "female", employmentType: "permanent", joinDate: "2020-01-01", basicSalary: "20000", pensionEnrolled: "on" });
  await saveEmployee(h, null, { employeeNo: "R2", fullName: "Expat Man", nationality: "BD", gender: "male", employmentType: "contract", joinDate: day(-10), basicSalary: "8000", pensionEnrolled: "", workPermitExpiry: day(25) });
  const leaver = await saveEmployee(h, null, { employeeNo: "R3", fullName: "Gone Person", nationality: "MV", employmentType: "permanent", joinDate: "2019-01-01", basicSalary: "10000" });
  await setEmployeeStatus(h, leaver, { status: "terminated", date: day(-2), reason: "Resigned" });
});

describe("HR reports", () => {
  it("headcount counts current employees by nationality, gender and contract", async () => {
    const { result } = await runReport(await ctxFor(biz.org.slug, biz.hr), "headcount", {});
    expect(result.totals).toMatchObject({ total: 2, local: 1, expat: 1, female: 1, male: 1, permanent: 1, other: 1, localShare: 50 });
  });
  it("expiring documents lists the work permit", async () => {
    const { result } = await runReport(await ctxFor(biz.org.slug, biz.hr), "expiring-documents", {});
    expect(result.rows.map((r) => [r.name, r.what, r.days])).toEqual([["Expat Man", "Work permit", 25]]);
  });
  it("joiners and leavers with turnover", async () => {
    const { result } = await runReport(await ctxFor(biz.org.slug, biz.hr), "joiners-leavers", { from: day(-30), to: day(0) });
    expect(result.rows.map((r) => r.event).sort()).toEqual(["Joined", "Left"]);
    expect(result.rows.find((r) => r.event === "Left")!.reason).toBe("Resigned");
  });
  it("salary cost needs salary access and adds the employer pension only for enrolled staff", async () => {
    const { result } = await runReport(await ctxFor(biz.org.slug, biz.hr), "salary-cost", {});
    expect(result.totals).toMatchObject({ basic: "28000.00", pension: "1400.00", total: "29400.00" });
    const mgr = await ctxFor(biz.org.slug, biz.manager);
    expect(availableReports(mgr).map((r) => r.key)).not.toContain("salary-cost");
    await expect(runReport(mgr, "salary-cost", {})).rejects.toThrow(/access/);
  });
  it("employees without report rights see no reports", async () => {
    expect(availableReports(await ctxFor(biz.org.slug, biz.emp))).toEqual([]);
    expect(REPORTS.length).toBeGreaterThanOrEqual(7);
  });
  it("writes a valid xlsx zip", () => {
    const b = xlsx("Test", ["A", "B"], [["x & <y>", "12.50"]], [false, true]);
    expect(b.subarray(0, 2).toString()).toBe("PK");
    for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) expect(b.includes(Buffer.from(part))).toBe(true);
  });
});
