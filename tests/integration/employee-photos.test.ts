import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee } from "@/modules/hr/service";
import { readFile, uploadEmployeePhoto } from "@/modules/files/service";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

const png = () => new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])], "me.png");
const photoOf = async (id: string) => (await ownerQuery(`select photo_file_id from employees where id=$1`, [id])).rows[0].photo_file_id as string | null;

describe("employee photos", () => {
  let biz: Awaited<ReturnType<typeof setup>>, me: string, other: string;
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    me = await saveEmployee(h, null, { employeeNo: "P1", fullName: "Photo Me", nationality: "MV", employmentType: "permanent", joinDate: "2022-01-01", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId, gender: "female" });
    other = await saveEmployee(h, null, { employeeNo: "P2", fullName: "Photo Other", nationality: "MV", employmentType: "permanent", joinDate: "2022-01-01", gender: "male" });
  });

  it("lets staff set their own photo, HR set anyone's, and nobody else", async () => {
    const self = await ctxFor(biz.org.slug, biz.emp);
    await uploadEmployeePhoto(self, me, png());
    const first = await photoOf(me); expect(first).toBeTruthy();
    await expect(uploadEmployeePhoto(self, other, png())).rejects.toThrow(/Only HR/);
    await uploadEmployeePhoto(await ctxFor(biz.org.slug, biz.hr), other, png());
    expect(await photoOf(other)).toBeTruthy();
    // Replacing removes the old file.
    await uploadEmployeePhoto(self, me, png());
    expect(await photoOf(me)).not.toBe(first);
    expect((await ownerQuery(`select deleted_at from files where id=$1`, [first])).rows[0].deleted_at).not.toBeNull();
  });

  it("refuses files that are not images", async () => {
    await expect(uploadEmployeePhoto(await ctxFor(biz.org.slug, biz.emp), me, new File([Buffer.from("%PDF-1.4 x")], "a.pdf"))).rejects.toThrow(/not allowed/);
  });

  it("shows photos to every member, and removing works", async () => {
    const id = (await photoOf(other))!;
    const r = await readFile(await ctxFor(biz.org.slug, biz.emp), id);
    expect(r.file.mimeType).toBe("image/png");
    await uploadEmployeePhoto(await ctxFor(biz.org.slug, biz.hr), other, null);
    expect(await photoOf(other)).toBeNull();
    await expect(readFile(await ctxFor(biz.org.slug, biz.emp), id)).rejects.toThrow();
    const log = await ownerQuery(`select action from audit_logs where org_id=$1 and action like 'employee.photo%' order by seq`, [biz.org.id]);
    expect(log.rows.map((x) => x.action)).toEqual(["employee.photo_changed", "employee.photo_changed", "employee.photo_changed", "employee.photo_removed"]);
  });
});
