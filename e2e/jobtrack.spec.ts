import { expect, test, type Page } from "@playwright/test";

import { USER_B } from "../eval/db";
import fixture from "../public/demo-fixture.json";
import { OTHER_EMAIL, SUPABASE_PORT } from "./settings";

const rows = (page: Page) => page.locator("#applicationRows tr.clickable-row");
const saved = (page: Page) => expect(page.locator("#syncStatus")).toContainText("All changes saved");

async function signIn(page: Page, email: string, password = fixture.password) {
  await page.goto("/");
  await page.locator("#loginEmail").fill(email);
  await page.locator("#loginPassword").fill(password);
  await page.locator("#loginForm").getByRole("button", { name: "Sign in" }).click();
}

async function openDemo(page: Page) {
  await page.goto("/");
  await page.locator("#demoLoginBtn").click();
  await expect(rows(page).first()).toBeVisible();
  await saved(page);
}

async function addApplication(page: Page, company: string) {
  await page.locator("#openFormBtn").click();
  await page.locator("#company").fill(company);
  await page.locator("#role").fill("Test Analyst");
  await page.locator("#applicationForm").getByRole("button", { name: "Save", exact: true }).click();
}

let pageErrors: string[];
test.beforeEach(async ({ page, request }) => {
  expect((await request.post(`http://127.0.0.1:${SUPABASE_PORT}/reset`)).ok()).toBe(true);
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
});
test.afterEach(() => expect(pageErrors, "uncaught errors in the page").toEqual([]));

test("a wrong password is refused", async ({ page }) => {
  await signIn(page, fixture.email, "not-the-password");
  await expect(page.locator("#loginNote")).toContainText("Invalid login credentials");
  await expect(page.locator("#loginScreen")).toBeVisible();
});

test("the demo button opens the demo workspace", async ({ page }) => {
  await openDemo(page);
  await expect(page.locator("#loginScreen")).toBeHidden();
  await expect(rows(page)).toHaveCount(60);
});

test("an application can be added, changed and deleted, and reaches the server", async ({ page, browser }, info) => {
  const company = `Pipeline Test ${info.project.name} ${Date.now()}`;
  await openDemo(page);
  await addApplication(page, company);
  const row = rows(page).filter({ hasText: company });
  await expect(row).toHaveCount(1);
  await row.locator("select").selectOption("Interview");
  await saved(page);

  // A second device has no local copy, so this can only come from the server.
  const context = await browser.newContext();
  const second = await context.newPage();
  await openDemo(second);
  await expect(rows(second).filter({ hasText: company }).locator("select")).toHaveValue("Interview");

  page.on("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Edit" }).click();
  await page.locator("#deleteBtn").click();
  await expect(row).toHaveCount(0);
  await saved(page);
  await expect(async () => {
    await second.reload();
    await saved(second);
    await expect(rows(second).filter({ hasText: company })).toHaveCount(0, { timeout: 1_000 });
  }).toPass();
  await context.close();
});

test("a change made offline is uploaded after reconnecting", async ({ page, context }, info) => {
  const company = `Offline Test ${info.project.name} ${Date.now()}`;
  await openDemo(page);
  await context.setOffline(true);
  await addApplication(page, company);
  await expect(rows(page).filter({ hasText: company })).toHaveCount(1);
  await expect(page.locator("#syncStatus")).not.toContainText("All changes saved");

  const upload = page.waitForResponse(
    (response) => response.url().endsWith("/api/applications") && response.request().method() === "POST",
  );
  await context.setOffline(false);
  expect((await upload).status()).toBe(200);
  await saved(page);
});

test("users only see their own applications", async ({ page }) => {
  await signIn(page, OTHER_EMAIL);
  await expect(rows(page)).toHaveCount(4);

  await page.evaluate(() => localStorage.clear());
  const request = page.waitForRequest((item) => item.url().includes("/api/applications"));
  await openDemo(page);
  const { authorization } = (await request).headers();
  const asDemo = (path: string) => page.request.get(path, { headers: { authorization } });
  expect((await asDemo("/api/applications")).status()).toBe(200);
  expect((await asDemo(`/api/applications?userId=${USER_B}`)).status()).toBe(403);
  expect((await asDemo("/api/admin/users")).status()).toBe(403);
});

test("signed-out requests are refused and the assistant stays off", async ({ page, request }) => {
  expect((await request.get("/api/applications")).status()).toBe(401);
  expect((await request.post("/api/job-match", { data: {} })).status()).toBe(401);
  expect((await request.post("/api/assistant/ask", { data: {} })).status()).toBe(404);
  await page.goto("/");
  await expect(page.locator('script[src="/app.js"]')).toHaveCount(1);
  await expect(page.locator('script[src="/assistant.js"]')).toHaveCount(0);
});
