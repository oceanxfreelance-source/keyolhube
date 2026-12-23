import { beforeAll, describe, expect, it } from "vitest";
import { resolveOrgContext } from "@/modules/access/context";
import { saveEmployee } from "@/modules/hr/service";
import { addOfficeNetwork, checkIn, checkOut, checkinOptions, officeQrCode, removeOfficeNetwork, renewPrintedQr, saveCheckinRules, startScan } from "@/modules/attendance/service";
import { scanPass } from "@/modules/attendance/proof";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

const at = (slug: string, user: Parameters<typeof ctxFor>[1], ip: string) => resolveOrgContext(slug, user, { ip, userAgent: "vitest" });
const OFFICE = "203.0.113.10", HOME = "198.51.100.77";

describe("office check-in: Wi-Fi and QR", () => {
  let biz: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    biz = await setup("business");
    const staffCtx = await ctxFor(biz.org.slug, biz.emp);
    await saveEmployee(await ctxFor(biz.org.slug, biz.hr), null, { employeeNo: "E1", fullName: "Shifa Staff", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", memberId: staffCtx.memberId, basicSalary: "10000", gender: "female" });
  });

  it("refuses check-in away from the office by default", async () => {
    const home = await at(biz.org.slug, biz.emp, HOME);
    expect(await checkinOptions(home)).toMatchObject({ method: "wifi_or_qr", onWifi: false, needsQr: true });
    await expect(checkIn(home)).rejects.toThrow(/office Wi-Fi, or scan/);
  });

  it("lets HR register the office Wi-Fi from the office, then staff swipe in there and not at home", async () => {
    await addOfficeNetwork(await at(biz.org.slug, biz.hr, OFFICE), { label: "Head office" });
    await saveCheckinRules(await ctxFor(biz.org.slug, biz.hr), { method: "wifi" });
    await expect(checkIn(await at(biz.org.slug, biz.emp, HOME))).rejects.toThrow(/Connect to the office Wi-Fi/);
    // A QR code is not accepted when the rule is Wi-Fi only.
    const qr = await officeQrCode(await ctxFor(biz.org.slug, biz.hr), "rotating");
    await expect(checkIn(await at(biz.org.slug, biz.emp, HOME), qr.code)).rejects.toThrow(/Wi-Fi/);
    const r = await checkIn(await at(biz.org.slug, biz.emp, OFFICE));
    expect(r.via).toBe("wifi");
    await expect(checkOut(await at(biz.org.slug, biz.emp, HOME))).rejects.toThrow(/Wi-Fi/);
    const rows = await ownerQuery(`select check_in_method, check_in_ip from attendance_records where org_id=$1`, [biz.org.id]);
    expect(rows.rows[0]).toMatchObject({ check_in_method: "wifi", check_in_ip: OFFICE });
  });

  it("accepts a fresh office-screen QR code when the rule allows QR, and refuses forged or printed codes", async () => {
    await ownerQuery(`delete from attendance_records where org_id=$1`, [biz.org.id]);
    await saveCheckinRules(await ctxFor(biz.org.slug, biz.hr), { method: "qr" });
    const home = await at(biz.org.slug, biz.emp, HOME);
    await expect(checkIn(home)).rejects.toThrow(/Scan the QR code/);
    await expect(checkIn(home, "r.1.forged")).rejects.toThrow(/expired|not valid/);
    const printed = await officeQrCode(await ctxFor(biz.org.slug, biz.hr), "printed");
    await expect(checkIn(home, printed.code)).rejects.toThrow(/Printed QR codes are switched off/);
    const { code } = await officeQrCode(await ctxFor(biz.org.slug, biz.hr), "rotating");
    // Read with the phone's own camera app (no scan pass from the in-app scanner): refused.
    await expect(checkIn(home, code)).rejects.toThrow(/scanner inside OceanX HR/);
    // Someone else's pass, or an expired one, does not work either.
    const otherPass = await startScan(await ctxFor(biz.org.slug, biz.hr));
    await expect(checkIn(home, code, otherPass)).rejects.toThrow(/scanner inside OceanX HR/);
    const secret = (await ownerQuery(`select qr_secret_enc from payroll_settings where org_id=$1`, [biz.org.id])).rows[0].qr_secret_enc as string;
    const { unseal } = await import("@/lib/sealed");
    await expect(checkIn(home, code, scanPass(biz.org.id, biz.emp.id, unseal(secret), Date.now() - 5 * 60_000))).rejects.toThrow(/scanner inside OceanX HR/);
    // The in-app scanner on mobile data (not the office network): accepted.
    expect((await checkIn(home, code, await startScan(home))).via).toBe("qr");
  });

  it("supports printed posters only when allowed, and renewing one cancels the old poster", async () => {
    await ownerQuery(`delete from attendance_records where org_id=$1`, [biz.org.id]);
    const hr = await ctxFor(biz.org.slug, biz.hr);
    await saveCheckinRules(hr, { method: "wifi_or_qr", allowPrinted: "on" });
    const old = (await officeQrCode(hr, "printed")).code;
    await renewPrintedQr(hr);
    const home = await at(biz.org.slug, biz.emp, HOME);
    await expect(checkIn(home, old, await startScan(home))).rejects.toThrow(/replaced/);
    expect((await checkIn(home, (await officeQrCode(hr, "printed")).code, await startScan(home))).via).toBe("qr");
  });

  it("keeps the office code and rules away from ordinary staff, and protects the last network", async () => {
    await expect(officeQrCode(await ctxFor(biz.org.slug, biz.emp), "rotating")).rejects.toThrow(/Only HR/);
    await expect(saveCheckinRules(await ctxFor(biz.org.slug, biz.emp), { method: "qr" })).rejects.toThrow(/permission|cannot/i);
    const hr = await ctxFor(biz.org.slug, biz.hr);
    await saveCheckinRules(hr, { method: "wifi" });
    await expect(removeOfficeNetwork(hr, OFFICE)).rejects.toThrow(/last office network/);
  });
});
