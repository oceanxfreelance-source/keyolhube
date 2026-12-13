import { test as base, expect, type Browser, type Page } from "@playwright/test";

/** Each browser context gets its own client IP (as real users have), so rate limits apply per person. */
export const randomIp = () => `198.51.100.${1 + Math.floor(Math.random() * 250)}`;
export const test = base.extend({
  context: async ({ browser }, provide) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${1 + Math.floor(Math.random() * 250)}` } });
    await provide(ctx);
    await ctx.close();
  },
});
export async function freshPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
  return ctx.newPage();
}

export const PASSWORD = "correct horse battery staple";
export const uniq = () => `${Date.now()}${Math.floor(Math.random() * 1e5)}`;

export async function signUp(page: Page, name: string, email: string, next?: string) {
  await page.goto(`/sign-up${next ? `?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}` : ""}`);
  await page.waitForSelector("form[data-ready=true]");
  await page.fill("#name", name);
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.click("button:has-text('Create account')");
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-up"), { timeout: 30_000 });
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/sign-in");
  await page.waitForSelector("form[data-ready=true]");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button:has-text('Sign in')");
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 30_000 });
}

export async function createOrg(page: Page, type: "Council" | "Private company" | "Sole proprietorship" | "Other organisation", name: string) {
  await page.goto("/start/new");
  await page.locator("label", { hasText: type }).first().click();
  await page.fill("#o-name", name);
  await page.click("button:has-text('Create organisation')");
  await page.waitForURL(/\/o\/[a-z0-9-]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  return new URL(page.url()).pathname; // /o/<slug>
}

export const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** Owner invites someone (employee role by default); they sign up in a separate browser and join. Returns their page. */
export async function inviteAndJoin(owner: Page, browser: Browser, org: string, name: string, email: string, role?: string) {
  await owner.goto(`${org}/settings/members`);
  await owner.fill("#inv-email", email);
  if (role) {
    const form = owner.locator("form", { has: owner.locator("#inv-email") });
    await form.locator("label", { hasText: /^Employee/ }).locator("input").uncheck();
    await form.locator("label", { hasText: new RegExp(`^${role}`) }).locator("input").check();
  }
  await owner.click("button:has-text('Create invitation')");
  const link = await owner.getByLabel("Invitation link").inputValue();
  const p = await freshPage(browser);
  await p.goto(link);
  await p.click("text=Create an account");
  await p.waitForSelector("form[data-ready=true]");
  await p.fill("#name", name);
  await p.fill("#password", PASSWORD);
  await p.click("button:has-text('Create account')");
  await p.waitForURL(/\/invite\//);
  await p.click("button:has-text('Accept invitation')");
  await p.waitForURL(new RegExp(`${org}$`));
  return p;
}
