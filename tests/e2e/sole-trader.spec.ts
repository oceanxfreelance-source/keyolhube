import { expect } from "@playwright/test";
import { createOrg, sidebar, signUp, test, uniq } from "./helpers";

test("a sole proprietorship gets the company modules with approvals off, and the owner can switch them on", async ({ page }) => {
  const id = uniq();
  await signUp(page, "Solo Owner", `solo.${id}@example.test`);
  const org = await createOrg(page, "Sole proprietorship", `Solo Trading ${id}`);
  await expect(page.getByText("Sole Proprietorship Edition").first()).toBeVisible();
  for (const name of ["Purchase Orders", "Invoices", "Payments", "Stock"]) await expect(sidebar(page).getByRole("link", { name })).toBeVisible();

  await page.goto(`${org}/settings`);
  await expect(page.locator("#f-approvals")).toHaveValue("off");
  await page.selectOption("#f-approvals", "required");
  await page.click("button:has-text('Save financial settings')");
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  await page.reload();
  await expect(page.locator("#f-approvals")).toHaveValue("required");
});
