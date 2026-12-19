import { test, expect } from "@playwright/test";

function corsHeaders(baseURL: string) {
  return {
    "Access-Control-Allow-Origin": new URL(baseURL).origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
  };
}

const user = { id: "71e23186-bc0e-4f4c-bdf5-ac0df68cf038", name: "Workspace Owner", firstName: "Workspace", middleName: null, lastName: "Owner", email: "owner@example.org", createdAt: "2026-11-01T12:00:00.000Z" };
test.beforeEach(async ({ context, baseURL }) => {
  const cors = corsHeaders(baseURL!);
  await context.addCookies([{ name: "guardrail_refresh", value: "A".repeat(43), domain: "localhost", path: "/api/v1/auth", httpOnly: true }]);
  await context.route("**/api/v1/**", async route => {
    if (route.request().method() === "OPTIONS") { await route.fulfill({ status: 204, headers: cors }); return; }
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith("/refresh") ? { user, accessToken: "workspace-test-access", tokenType: "Bearer", expiresIn: 900 }
      : path.endsWith("/me") ? { user }
      : path.endsWith("/activity") ? { entries: [], nextCursor: null }
      : { configured: false, connected: false, email: user.email, connectedAt: null, snapshot: null };
    await route.fulfill({ headers: cors, json });
  });
});

// The sample cleanup/assistant simulations were removed intentionally. These tests
// assert the replacement account-only contract, rather than exercising mock actions.
test("all sidebar pages navigate with real identity and no sample actions", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto("/app/dashboard");
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  await expect(nav.getByRole("link", { name: "My devices", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Protected Items", exact: true })).toHaveCount(0);
  for (const name of ["AI Assistant", "Connections", "Cleanup Review", "Activity", "Settings", "Overview"]) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("main")).toContainText(user.email);
    await expect(page.locator("main")).not.toContainText("12 GB");
  }
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.locator(".app-shell")).toHaveClass(/is-collapsed/);
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.locator(".demo-banner")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("unimplemented actions are honest and cannot mutate provider data", async ({ page }) => {
  for (const route of ["organize", "restore", "execution/old-demo-id"]) {
    await page.goto(`/app/${route}`);
    await expect(page.getByRole("heading", { name: "This action is not available yet" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Approve|Execute|Move selected|Restore sample/ })).toHaveCount(0);
  }
});
test("missing provider setup shows no invented data or successful connection", async ({ page }) => {
  await page.goto("/app/dashboard");
  await expect(page.getByRole("button", { name: "Connect Google account" })).toBeDisabled();
  await expect(page.getByText("Google storage is not connected.")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.locator(".icon-button i")).toHaveCount(0);
});
test("mobile navigation and real-data empty states fit the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/dashboard");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Connections", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connections", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add device", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/real-account-mobile.png", fullPage: true });
});

test("detailed settings retain the registered profile and offer real account controls", async ({ page }) => {
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { name: "Registered profile" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Account details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Storage & reports" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Security & session" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Google connection", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Devices & companion" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Privacy & data access" })).toHaveCount(0);
  const nav = page.getByRole("navigation", { name: "Account settings sections" });
  await expect(nav.getByRole("link", { name: "Devices", exact: true })).toHaveCount(0);
  await nav.getByRole("link", { name: "Storage", exact: true }).click();
  await expect(nav.getByRole("link", { name: "Storage", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Refresh storage", exact: true })).toBeEnabled();
  await page.getByLabel("Warning threshold (%)", { exact: true }).fill("95");
  await page.getByRole("button", { name: "Save warning settings" }).click();
  await expect(page.getByText("Use whole percentages from 1 to 100. Warning must be lower than critical.")).toBeVisible();
  await page.getByLabel("Warning threshold (%)", { exact: true }).fill("75");
  await page.getByRole("button", { name: "Save warning settings" }).click();
  await expect(page.getByText("Storage warning preferences saved in this browser.")).toBeVisible();
  await nav.getByRole("link", { name: "Security", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Registered profile" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out of this session" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Security", exact: true })).toHaveAttribute("aria-current", "page");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav.getByRole("link", { name: "Privacy", exact: true })).toHaveCount(0);
  await nav.getByRole("link", { name: "Connections", exact: true }).click();
  await expect(page.locator("main")).toContainText(user.email);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/account-settings-mobile.png", fullPage: true });
});

test("verified navigation keeps the shell visible while account rechecks are pending", async ({ page, context, baseURL }) => {
  const cors = corsHeaders(baseURL!);
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { name: "Registered profile" })).toBeVisible();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  let release!: () => void;
  let arrived!: () => void;
  const entered = new Promise<void>(resolve => { arrived = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  await context.route("**/api/v1/auth/me", async route => {
    if (route.request().method() === "OPTIONS") { await route.fulfill({ status: 204, headers: cors }); return; }
    arrived(); await gate; await route.fulfill({ headers: cors, json: { user } });
  });
  try {
    await page.getByRole("navigation", { name: "Account settings sections" }).getByRole("link", { name: "Security", exact: true }).click();
    await entered;
    await expect(page).toHaveURL(/\/settings\/security$/);
    await expect(page.getByRole("heading", { name: "Security & session" })).toBeVisible();
    await expect(page.locator(".app-sidebar")).toBeVisible();
    await expect(page.locator(".app-shell")).toHaveClass(/is-collapsed/);
    await expect(page.locator(".auth-gate")).toHaveCount(0);
  } finally { release(); }
});

test("visible storage settings refresh Google usage as it rises and falls", async ({ page, context, baseURL }) => {
  const headers = corsHeaders(baseURL!);
  const gibibyte = 1024 ** 3;
  let usedGiB = 9;
  await context.route("**/api/v1/google-storage/quota", async route => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    await route.fulfill({ headers, json: {
      configured: true, connected: true, email: user.email, connectedAt: "2026-11-01T12:00:00Z",
      snapshot: {
        fetchedAt: "2026-12-18T07:00:00Z",
        quota: { usedBytes: usedGiB * gibibyte, driveBytes: 70 * 1024 ** 2, limitBytes: 5120 * gibibyte },
      },
    } });
  });
  await page.clock.install();
  await page.goto("/app/settings/storage");
  await expect(page.getByText("0.18% of the reported quota used.")).toBeVisible();
  usedGiB = 18;
  await page.clock.fastForward(61_000);
  await expect(page.getByText("18.00 GiB", { exact: true })).toBeVisible();
  usedGiB = 4;
  await page.clock.fastForward(61_000);
  await expect(page.getByText("4.00 GiB", { exact: true })).toBeVisible();
});
