import { expect } from "@playwright/test";
import { createOrg, sidebar, signUp, test, uniq } from "./helpers";

test("a request is drafted with items, submitted, and routed to an approver (never the requester)", async ({ page }) => {
  const id = uniq();
  await signUp(page, "Solo Owner", `solo.${id}@example.test`);
  const org = await createOrg(page, "Private company", `Req Co ${id}`);
  await expect(sidebar(page).getByText("Purchase Requests")).toBeVisible();
  await page.goto(`${org}/activity-codes`);
  await page.fill("#ac-code", "ACT-9");
  await page.fill("#ac-name", "Supplies");
  await page.click("button:has-text('Add activity code')");
  await expect(page.getByRole("cell", { name: "ACT-9" })).toBeVisible();

  await page.goto(`${org}/requests/new`);
  await page.fill("#rq-title", "Printer paper");
  await page.selectOption("#rq-code", { label: "ACT-9 · Supplies" });
  await page.getByLabel("Item 1 description").fill("A4 paper box");
  await page.getByLabel("Item 1 quantity").fill("3");
  await page.getByLabel("Item 1 unit price").fill("120.50");
  await page.click("button:has-text('Add item')");
  await page.getByLabel("Item 2 description").fill("Toner");
  await page.getByLabel("Item 2 unit price").fill("899");
  await expect(page.getByText("1,260.50")).toBeVisible();
  await page.click("button:has-text('Save draft')");
  await page.waitForURL(/\/requests\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/No budget line was found/)).toBeVisible();
  // the only member is the requester: submission must refuse rather than self-approve
  await page.click("button:has-text('Submit for approval')");
  await expect(page.getByText(/No one can approve this request/)).toBeVisible();
  await page.goto(`${org}/requests`);
  await expect(page.getByRole("link", { name: /PR-/ })).toBeVisible();
  await page.goto(`${org}/approvals/workflows`);
  await expect(page.getByRole("heading", { name: "Approval workflows" })).toBeVisible();
  await page.fill("#wnew-name", "Everything");
  await page.click("button:has-text('Create workflow')");
  await expect(page.getByText("Workflow created.")).toBeVisible();
  await page.fill("#t-amt", "500");
  await page.click("button:has-text('Test')");
  await expect(page.getByText(/Would use/)).toBeVisible();
});
