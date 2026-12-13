import { expect } from "@playwright/test";
import { createOrg, inviteAndJoin, signUp, test, uniq } from "./helpers";

test("employee request → owner approves → suppliers quote → owner records a reasoned selection", async ({ page, browser }) => {
  const id = uniq();
  await signUp(page, "Proc Owner", `procowner.${id}@example.test`);
  const org = await createOrg(page, "Private company", `Proc Co ${id}`);
  await page.goto(`${org}/activity-codes`);
  await page.fill("#ac-code", "ACT-5"); await page.fill("#ac-name", "Furniture");
  await page.click("button:has-text('Add activity code')");
  await expect(page.getByRole("cell", { name: "ACT-5" })).toBeVisible();
  for (const [code, name] of [["ALFA", "Alfa Furniture"], ["BRAVO", "Bravo Interiors"]]) {
    await page.goto(`${org}/suppliers`);
    await page.fill("#sup-code", code!); await page.fill("#sup-name", name!);
    await page.click("button:has-text('Add supplier')");
    await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  }

  const emp = await inviteAndJoin(page, browser, org, "Emp Loyee", `emp.${id}@example.test`);
  await emp.goto(`${org}/requests/new`);
  await emp.fill("#rq-title", "Meeting room table");
  await emp.selectOption("#rq-code", { label: "ACT-5 · Furniture" });
  await emp.getByLabel("Item 1 description").fill("Table");
  await emp.getByLabel("Item 1 unit price").fill("8000");
  await emp.click("button:has-text('Save and submit for approval')");
  await emp.waitForURL(/\/requests\/[0-9a-f-]{36}$/);
  await expect(emp.getByText("Awaiting approval").first()).toBeVisible();
  const reqUrl = new URL(emp.url()).pathname;

  await page.goto(`${org}/approvals`);
  await page.getByRole("link", { name: /PR-/ }).first().click();
  await page.click("button:has-text('Record decision')");
  await expect(page.getByText("Your decision: approved")).toBeVisible();
  await page.goto(reqUrl);
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
  await page.click("button:has-text('Start request for quotation')");
  await page.waitForURL(/\/procurement\/rfq\//);

  for (const [sup, price] of [["Alfa Furniture", "7500"], ["Bravo Interiors", "7900"]]) {
    await page.selectOption("#q-sup", { label: sup! });
    await page.getByLabel("Line 1 unit price").fill(price!);
    await page.click("button:has-text('Record quotation')");
    await expect(page.getByText("Quotation recorded.")).toBeVisible();
  }
  await expect(page.getByText("Lowest compliant").first()).toBeVisible();
  await page.selectOption("#sel-quotationId", { index: 2 }); // Bravo, not the lowest
  await page.fill("#sel-reason", "Better");
  await page.click("button:has-text('Record selection')");
  await expect(page.getByText(/at least 10 characters|fuller justification/).first()).toBeVisible();
  await page.fill("#sel-reason", "Bravo includes installation and a 5-year warranty; Alfa does not install.");
  await page.click("button:has-text('Record selection')");
  await expect(page.getByText(/Selected: Bravo Interiors/)).toBeVisible();
  // the employee sees the outcome on their request
  await emp.reload();
  await expect(emp.getByText("Selected supplier")).toBeVisible();

  // purchase order: drafted from the quotation, approved by a different person, issued, partly received
  await page.goto(reqUrl);
  await page.click("button:has-text('Create purchase order from selected quotation')");
  await page.waitForURL(/\/purchase-orders\/[0-9a-f-]{36}$/);
  const poUrl = new URL(page.url()).pathname;
  const pdf = await page.request.get(`/api/orgs/${org.split("/")[2]}/purchase-orders/${poUrl.split("/").pop()}/pdf`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await page.click("button:has-text('Send for approval')");
  await expect(page.getByText("You cannot approve a purchase order you created")).toBeVisible();
  const mgr = await inviteAndJoin(page, browser, org, "Mana Ger", `mgr.${id}@example.test`, "Manager");
  await mgr.goto(poUrl);
  await mgr.click("button:has-text('Record decision')");
  await expect(mgr.getByText("Approved", { exact: true }).first()).toBeVisible();
  await page.goto(poUrl);
  page.once("dialog", (d) => d.accept());
  await page.click("button:has-text('Mark as issued to supplier')");
  await page.click("a:has-text('Receive goods')");
  await page.waitForURL(/\/receiving\/new/);
  await page.getByLabel("Received now: Table").fill("1");
  await page.fill("#gr-dn", "DN-778");
  await page.click("button:has-text('Record goods received')");
  await page.waitForURL(new RegExp(`${poUrl}$`));
  await expect(page.getByText("DN-778")).toBeVisible();
  await expect(page.getByText("Received", { exact: true }).first()).toBeVisible();

  // invoice: entered by the owner, billed above the PO price -> discrepancy; the manager must explain to approve
  await page.click("a:has-text('Enter invoice')");
  await page.waitForURL(/\/invoices\/new\?po=/);
  await page.fill("#inv-no", `BRV-${id}`);
  await page.getByLabel("Unit price billed: Table").fill("8000");
  await page.click("button:has-text('Enter invoice')");
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}$/);
  const invUrl = new URL(page.url()).pathname;
  await expect(page.getByText("Discrepancies found")).toBeVisible();
  await expect(page.getByText("You cannot approve an invoice you entered")).toBeVisible();
  await mgr.goto(invUrl);
  await mgr.click("button:has-text('Record decision')");
  await expect(mgr.getByText(/explain why/).first()).toBeVisible();
  await mgr.fill("#invd-overrideReason", "Supplier raised the price by MVR 100; agreed by phone with procurement.");
  await mgr.click("button:has-text('Record decision')");
  await expect(mgr.getByText("Approved for payment").first()).toBeVisible();
  // payment: a part payment is recorded; the invoice shows what is still owed
  await page.reload();
  await page.fill("#pay-amount", "5000");
  await page.fill("#pay-reference", "TT-55");
  await page.click("button:has-text('Record payment')");
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(page.getByText("TT-55")).toBeVisible();
  await page.goto(`${org}/payments`);
  await expect(page.getByRole("link", { name: /^INV-/ }).first()).toBeVisible();

  // dashboard, reports and exports come from the same live data
  await page.goto(org);
  await expect(page.getByText("Invoices to pay")).toBeVisible();
  await page.goto(`${org}/reports`);
  await page.click("a:has-text('Spend by supplier')");
  await expect(page.getByRole("cell", { name: "Bravo Interiors" })).toBeVisible();
  const slug = org.split("/")[2];
  for (const [fmt, type] of [["xlsx", "spreadsheetml"], ["csv", "text/csv"], ["pdf", "application/pdf"]]) {
    const res = await page.request.get(`/api/orgs/${slug}/reports/spend-by-supplier?format=${fmt}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain(type!);
    if (fmt === "csv") expect(await res.text()).toContain("Bravo Interiors");
  }
  // an employee without report rights cannot export
  const denied = await emp.request.get(`/api/orgs/${slug}/reports/spend-by-supplier?format=csv`);
  expect(denied.status()).toBe(403);
  // documents: a library file is uploaded and listed
  await page.goto(`${org}/documents`);
  await page.setInputFiles("input[name=file]", { name: "policy.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF") });
  await page.fill("input[name=label]", "Procurement policy 2026");
  await page.click("button:has-text('Upload')");
  await expect(page.getByRole("link", { name: "Procurement policy 2026" })).toBeVisible();
});
