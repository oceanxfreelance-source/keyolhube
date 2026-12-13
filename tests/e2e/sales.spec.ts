import { expect } from "@playwright/test";
import { createOrg, sidebar, signUp, test, uniq } from "./helpers";

test("a business registers for GST, invoices a customer with GST, issues it and records payment", async ({ page }) => {
  const id = uniq();
  await signUp(page, "Sales Owner", `sales.${id}@example.test`);
  const org = await createOrg(page, "Private company", `Sales Co ${id}`);
  await expect(sidebar(page).getByRole("link", { name: "Sales & Invoicing" })).toBeVisible();

  await page.goto(`${org}/settings/tax`);
  await page.fill("#tax-taxTin", "1012345GST501");
  await page.check("#tax-gstRegistered");
  await page.click("button:has-text('Save tax settings')");
  await expect(page.getByText("Tax settings saved.")).toBeVisible();

  await page.goto(`${org}/products`);
  await page.fill("#prd-code", "INSPECT"); await page.fill("#prd-name", "Electrical inspection"); await page.fill("#prd-unit", "visit"); await page.fill("#prd-unitPrice", "750");
  await page.click("button:has-text('Add')");
  await page.waitForURL(/\/products$/);
  await expect(page.getByText("Electrical inspection")).toBeVisible();

  await page.goto(`${org}/customers`);
  await page.fill("#cus-code", "SUNSET"); await page.fill("#cus-name", "Sunset Villas"); await page.fill("#cus-paymentTermsDays", "14");
  await page.click("button:has-text('Add customer')");
  await page.waitForURL(/\/customers\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "New invoice" }).click();
  await page.waitForURL(/\/sales\/new/);
  await page.selectOption("[aria-label='Line 1 product']", { label: "Electrical inspection" });
  await page.fill("[aria-label='Line 1 quantity']", "2");
  await expect(page.getByRole("cell", { name: "1,620.00" })).toBeVisible(); // 1,500 + 8% GST
  await page.click("button:has-text('Save draft invoice')");
  await page.waitForURL(/\/sales\/[0-9a-f-]{36}$/);
  page.once("dialog", (d) => d.accept());
  await page.click("button:has-text('Issue invoice')");
  await expect(page.getByRole("heading", { name: /Invoice SI-\d{4}-0001/ })).toBeVisible();
  await page.fill("#rc-amount", "1620");
  await page.click("button:has-text('Record receipt')");
  await expect(page.getByRole("cell", { name: /RC-\d{4}-0001/ })).toBeVisible();
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
  const pdf = await page.request.get(page.url().replace(/\/o\/([^/]+)\/sales\//, "/api/orgs/$1/sales/") + "/pdf");
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
});
