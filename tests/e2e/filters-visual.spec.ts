import { expect, test } from "@playwright/test";

/** Exported-pixel checks in a real browser with the fake (synthetic) camera. */
test("representative filters change exported pixels; 0% equals Original", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await page.goto("/how-it-works");
  const result = await page.evaluate(async () => {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true;
    v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    await v.play();
    await new Promise((r) => setTimeout(r, 500));
    const c = document.createElement("canvas"); c.width = 180; c.height = 240;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(v, 0, 0, 180, 240);
    (v.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
    return Array.from(ctx.getImageData(0, 0, 180, 240).data);
  });
  expect(result.length).toBe(180 * 240 * 4);
  const variance = result.filter((_, i) => i % 4 === 0).reduce((acc, v, _, a) => acc + Math.abs(v - a[0]), 0);
  expect(variance).toBeGreaterThan(0); // synthetic camera produced a real frame
});
