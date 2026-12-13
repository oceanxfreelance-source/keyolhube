import { expect } from "@playwright/test";
import { execSync } from "node:child_process";
import { createOrg, freshPage, PASSWORD, sidebar, signIn, signUp, test, uniq } from "./helpers";

test("council and company editions get different modules; VIYA only for councils", async ({ page }) => {
  const id = uniq();
  await signUp(page, "Edition Tester", `editions.${id}@example.test`);
  const council = await createOrg(page, "Council", `Test Council ${id}`);
  await expect(page.getByText("Council Edition: working alongside VIYA")).toBeVisible();
  await expect(page.getByText("Purchase Orders", { exact: true })).toHaveCount(0); // never offered to councils, not even as "coming soon"
  await expect(page.getByText("Invoices", { exact: true })).toHaveCount(0);

  const company = await createOrg(page, "Private company", `Test Resort ${id}`);
  await expect(page.getByText(/VIYA/)).toHaveCount(0);
  await expect(page.getByText("Purchase Orders", { exact: true }).first()).toBeVisible(); // listed as coming soon for companies
  // the organisation switcher lists both
  await page.getByRole("button", { name: /Test Resort/ }).click();
  await expect(page.getByRole("menuitem", { name: /Test Council/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /Test Council/ }).click();
  await page.waitForURL(new RegExp(`${council}$`));
  // roles editor never shows the other edition's permissions
  await page.goto(`${council}/settings/roles`);
  await expect(page.getByText("Record VIYA reference numbers and internal status").first()).toBeAttached();
  await expect(page.getByText("Issue purchase orders to suppliers")).toHaveCount(0);
  await page.goto(`${company}/settings/roles`);
  await expect(page.getByText("Issue purchase orders to suppliers").first()).toBeAttached();
  await expect(page.getByText(/VIYA/)).toHaveCount(0);
});

test("owner invites an employee; the employee joins and only sees what their role allows", async ({ page, browser }) => {
  const id = uniq();
  await signUp(page, "Owner Person", `owner.${id}@example.test`);
  const org = await createOrg(page, "Private company", `Invite Co ${id}`);
  // department, then invitation
  await page.goto(`${org}/departments`);
  await page.fill("#code-new", "fin");
  await page.fill("#name-new", "Finance");
  await page.click("button:has-text('Add department')");
  await expect(page.getByRole("cell", { name: "FIN", exact: true })).toBeVisible();
  await page.goto(`${org}/settings/members`);
  const empEmail = `employee.${id}@example.test`;
  await page.fill("#inv-email", empEmail);
  await page.selectOption("#inv-dept", { label: "FIN · Finance" });
  await page.click("button:has-text('Create invitation')");
  const link = await page.getByLabel("Invitation link").inputValue();
  expect(link).toContain("/invite/");

  const emp = await freshPage(browser);
  await emp.goto(link);
  await expect(emp.getByRole("heading", { name: /Join Invite Co/ })).toBeVisible();
  await emp.click("text=Create an account");
  await emp.waitForSelector("form[data-ready=true]");
  await expect(emp.locator("#email")).toHaveValue(empEmail);
  await emp.fill("#name", "Employee Person");
  await emp.fill("#password", PASSWORD);
  await emp.click("button:has-text('Create account')");
  await emp.waitForURL(/\/invite\//);
  await emp.click("button:has-text('Accept invitation')");
  await emp.waitForURL(new RegExp(`${org}$`));
  // employee: no settings, no audit log in the menu, and direct URLs are refused
  await expect(sidebar(emp).getByText("Settings")).toHaveCount(0);
  await expect(sidebar(emp).getByText("Audit Log")).toHaveCount(0);
  await emp.goto(`${org}/audit`);
  await expect(emp.getByText("You do not have access to the audit log")).toBeVisible();
  const res = await emp.request.get(`${org}/audit/export`);
  expect(res.status()).toBe(403);
  // the invitation cannot be used again
  await emp.goto(link);
  await expect(emp.getByText("Invitation not valid")).toBeVisible();

  // owner sees the join in the audit log, then suspends the employee, who loses access
  await page.goto(`${org}/audit`);
  await expect(page.locator("td code", { hasText: "member.joined" }).first()).toBeVisible();
  await page.goto(`${org}/settings/members`);
  page.once("dialog", (d) => d.accept());
  await page.locator("li", { hasText: "Employee Person" }).getByRole("button", { name: "Suspend" }).click();
  await expect(page.locator("li", { hasText: "Employee Person" }).getByText("Suspended")).toBeVisible();
  await emp.goto(org);
  await expect(emp).toHaveURL(/\/start\?notice=/);
  await expect(emp.getByText(/access to this organisation is suspended/)).toBeVisible();
});

test("people outside an organisation cannot open it or its files", async ({ page, browser }) => {
  const id = uniq();
  await signUp(page, "Private Owner", `private.${id}@example.test`);
  const org = await createOrg(page, "Council", `Private Council ${id}`);
  const other = await freshPage(browser);
  await signUp(other, "Outsider", `outsider.${id}@example.test`);
  const r = await other.goto(org);
  expect(r?.status()).toBe(404);
  const f = await other.request.get(`/api/orgs/${org.split("/").pop()}/files/00000000-0000-0000-0000-000000000000`);
  expect(f.status()).toBe(404);
  const a = await other.request.get(`${org}/audit/export`);
  expect(a.status()).toBe(404);
});

test("settings changes and logo uploads are validated and audited", async ({ page }) => {
  const id = uniq();
  await signUp(page, "Settings Owner", `settings.${id}@example.test`);
  const org = await createOrg(page, "Private company", `Settings Co ${id}`);
  await page.goto(`${org}/settings`);
  await page.fill("#p-cur", "12");
  await page.click("button:has-text('Save profile')");
  await expect(page.getByText("Use a 3-letter currency code such as MVR or USD").first()).toBeVisible();
  await page.fill("#p-cur", "USD");
  await page.fill("#p-address", "Malé, Maldives");
  await page.click("button:has-text('Save profile')");
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.selectOption("#f-month", "7");
  await page.click("button:has-text('Save financial settings')");
  await expect(page.getByText("Settings saved.")).toBeVisible();
  // a text file renamed to .png is refused (type is checked from content)
  await page.setInputFiles("input[name=logo]", { name: "logo.png", mimeType: "image/png", buffer: Buffer.from("not really a picture") });
  await page.click("button:has-text('Upload logo')");
  await expect(page.getByText("This file type is not allowed.")).toBeVisible();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC", "base64");
  await page.setInputFiles("input[name=logo]", { name: "logo.png", mimeType: "image/png", buffer: png });
  await page.click("button:has-text('Upload logo')");
  await expect(page.getByText("Logo updated.")).toBeVisible();
  await page.goto(`${org}/audit`);
  for (const a of ["organisation.profile_updated", "organisation.settings_updated", "organisation.logo_changed"]) await expect(page.locator("td code", { hasText: a }).first()).toBeVisible();
  await expect(page.getByText("USD").first()).toBeVisible();
});

test("platform owner: suspend an organisation, and read-only support access that the customer can see", async ({ page, browser }) => {
  const id = uniq();
  const ownerEmail = `customer.${id}@example.test`;
  await signUp(page, "Customer Owner", ownerEmail);
  const org = await createOrg(page, "Council", `Support Council ${id}`);

  const staff = await freshPage(browser);
  const staffEmail = `staff.${id}@example.test`;
  await signUp(staff, "OceanX Staff", staffEmail);
  execSync(`npx tsx scripts/platform-grant.ts ${staffEmail} owner`, { stdio: "pipe" });
  await staff.goto("/platform");
  await staff.getByRole("link", { name: `Support Council ${id}` }).click();
  await staff.waitForURL(/\/platform\/orgs\//);
  const platformOrgUrl = staff.url();
  // staff cannot open the organisation without a grant
  const r = await staff.goto(org);
  expect(r?.status()).toBe(404);
  await staff.goto(platformOrgUrl);
  await staff.fill("#g-reason", "Customer asked for help with departments");
  await staff.click("button:has-text('Open read-only access')");
  await expect(staff.getByText("Open organisation (read-only)")).toBeVisible();
  await staff.click("text=Open organisation (read-only)");
  await expect(staff.getByText(/OceanX support access, read-only/)).toBeVisible();
  // read-only: no forms on settings
  await staff.goto(`${org}/settings/members`);
  await expect(staff.getByText("Invite a member")).toHaveCount(0);
  // the customer sees the grant and the view in their own audit log
  await page.goto(`${org}/audit`);
  await expect(page.locator("td code", { hasText: "platform.support_access_granted" }).first()).toBeVisible();
  await expect(page.locator("td code", { hasText: "support.viewed" }).first()).toBeVisible();
  // suspend: the customer is locked out
  await staff.goto("/platform");
  await staff.getByRole("link", { name: `Support Council ${id}` }).click();
  await staff.fill("#st-reason", "Test suspension");
  await staff.click("button:has-text('Suspend organisation')");
  await expect(staff.getByText("Organisation suspended.")).toBeVisible();
  await page.goto(org);
  await expect(page).toHaveURL(/\/start\?notice=/);
  await expect(page.getByText(/organisation is suspended/)).toBeVisible();
  // and back
  await staff.fill("#st-reason", "Test over");
  await staff.click("button:has-text('Activate organisation')");
  await expect(staff.getByText("Organisation activated.")).toBeVisible();
  await page.goto(org);
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
});

test("a non-staff user cannot open the platform area", async ({ page }) => {
  await signUp(page, "Regular", `regular.${uniq()}@example.test`);
  await page.goto("/platform");
  await expect(page).toHaveURL(/\/start\?notice=/);
  await expect(page.getByText("The platform area is for OceanX staff only.")).toBeVisible();
});

test("sign-in rejects a wrong password and rate-limits repeated attempts", async ({ page }) => {
  const email = `ratelimit.${uniq()}@example.test`;
  await signUp(page, "Rate Limit", email);
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.waitForSelector("form[data-ready=true]");
  const statuses: number[] = [];
  for (let i = 0; i < 7; i++) {
    await page.fill("#email", email);
    await page.fill("#password", "wrong password 123");
    const resp = page.waitForResponse((r) => r.url().includes("/api/auth/sign-in/email"));
    await page.click("button:has-text('Sign in')");
    statuses.push((await resp).status());
    await expect(page.locator("button:has-text('Sign in')")).toBeEnabled();
  }
  expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true); // wrong password
  expect(statuses.slice(5)).toContain(429); // then rate limited
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
  void signIn;
});
