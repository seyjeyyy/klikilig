import { expect, test } from "@playwright/test";

/** These run without a Supabase project: they cover the public site and the auth-link safety nets. */

test.beforeEach(async ({ page }) => {
  // Record any camera/microphone request.
  await page.addInitScript(() => {
    (window as unknown as { __gum: number }).__gum = 0;
    const md = navigator.mediaDevices;
    if (md?.getUserMedia) {
      const orig = md.getUserMedia.bind(md);
      md.getUserMedia = (c) => { (window as unknown as { __gum: number }).__gum++; return orig(c); };
    }
  });
});

test("landing: invitation design, actions, and no camera request", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Magkalayo man, isang klik lang.");
  const create = page.getByRole("link", { name: "Create a room" }).first();
  const preview = page.getByRole("button", { name: "Preview a postcard" });
  await expect(create).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(page.getByText("Invite your people")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Count down together" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Read the secret notes" })).toBeVisible();
  await expect(page.getByText("Sample illustration — not a real photo")).toBeVisible();

  await preview.click();
  await expect(page.getByRole("button", { name: "Show the front" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Sample postcard back/)).toBeAttached();

  expect(await page.evaluate(() => (window as unknown as { __gum: number }).__gum)).toBe(0);
});

test("phone: primary action sits above the sample artwork", async ({ page }, info) => {
  test.skip(info.project.name !== "phone");
  await page.goto("/");
  const btn = await page.getByRole("link", { name: "Create a room" }).first().boundingBox();
  const art = await page.getByText("Sample illustration — not a real photo").boundingBox();
  expect(btn!.y).toBeLessThan(art!.y);
});

for (const width of [360, 390, 768, 1280]) {
  test(`no page-wide horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/how-it-works", "/signup", "/login", "/invite", "/create", "/strips", "/auth/status?state=expired"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  });
}

test("a confirmation link that lands on '/' is forwarded instead of showing the landing page", async ({ page }) => {
  await page.goto("/?code=abc123");
  await expect(page).toHaveURL(/\/auth\/status/);
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("Magkalayo man");
  await expect(page.getByRole("link", { name: "Log in" }).last()).toBeVisible();
});

test("an expired link reported in the URL fragment shows the recovery state", async ({ page }) => {
  await page.goto("/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
  await expect(page).toHaveURL(/\/auth\/status\?state=expired/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This confirmation link has expired");
  await expect(page.getByRole("button", { name: "Send a new confirmation email" })).toBeVisible();
});

test("signup form reports accessible errors", async ({ page }) => {
  await page.goto("/signup?intent=invite");
  await expect(page.getByText("Sign up to accept your private invitation.")).toBeVisible();
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
});

test("login shows the verified banner only when verification is known", async ({ page }) => {
  await page.goto("/login?verified=1&intent=invite");
  await expect(page.getByText("Email verified. Log in to continue.")).toBeVisible();
  await page.goto("/login");
  await expect(page.getByText("Email verified. Log in to continue.")).toHaveCount(0);
});

test("invite page explains itself and never claims success without a token", async ({ page }) => {
  await page.goto("/invite");
  await expect(page.getByText(/Opening this page doesn’t take a spot/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Join this room" })).toHaveCount(0);
});

test("generic social preview metadata", async ({ page }) => {
  await page.goto("/invite");
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", "You’re invited to a private photo booth.");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /opengraph-image/);
});
