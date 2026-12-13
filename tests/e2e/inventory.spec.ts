import { expect } from "@playwright/test";
import { createOrg, sidebar, signUp, test, uniq } from "./helpers";

test("council registers and moves an asset, then receives and issues stock (no negative stock)", async ({ page }) => {
  const id = uniq();
  await signUp(page, "Inv Owner", `invowner.${id}@example.test`);
  const org = await createOrg(page, "Council", `Inventory Council ${id}`);
  await expect(sidebar(page).getByRole("link", { name: "Asset Inventory" })).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: "Stock" })).toBeVisible();

  await page.goto(`${org}/assets/new`);
  await page.fill("#asset-name", "Office laptop");
  await page.selectOption("#asset-category", "Computers & IT equipment");
  await page.fill("#asset-cost", "36000");
  await page.fill("#asset-usefulLifeYears", "3");
  await page.fill("#asset-custodian", "Admin officer");
  await page.click("button:has-text('Register asset')");
  await page.waitForURL(/\/assets\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /AST-\d{4}-0001 · Office laptop/ })).toBeVisible();
  await expect(page.getByText("MVR 1,000.00 a month")).toBeVisible();
  await page.fill("#mv-location", "Council chamber");
  await page.click("button:has-text('Record move')");
  await expect(page.getByText("Move recorded.")).toBeVisible();
  await expect(page.getByText(/Moved from .* to Council chamber/)).toBeVisible();

  await page.goto(`${org}/stock`);
  await page.fill("#stk-code", "PAPER"); await page.fill("#stk-name", "A4 paper"); await page.fill("#stk-unit", "ream"); await page.fill("#stk-reorderLevel", "5");
  await page.click("button:has-text('Add item')");
  await page.waitForURL(/\/stock\/[0-9a-f-]{36}$/);
  await page.fill("#rc-quantity", "10"); await page.fill("#rc-unitCost", "70");
  await page.click("button:has-text('Record delivery')");
  await expect(page.getByText("Received. 10 now on hand.")).toBeVisible();
  await page.reload();
  await page.fill("#is-quantity", "11"); await page.fill("#is-issuedTo", "Registry");
  await page.click("button:has-text('Issue')");
  await expect(page.getByText(/Not enough stock: only 10 ream on hand/).first()).toBeVisible();
  await page.fill("#is-quantity", "6");
  await page.click("button:has-text('Issue')");
  await expect(page.getByText("Issued. 4 left on hand.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Time to reorder")).toBeVisible();
});
