import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("edits, autosaves, exports, and imports a Patch", async ({ page }) => {
  await page.getByRole("searchbox", { name: "Find a Module" }).fill("Noise");
  await page.getByRole("button", { name: "Noise Sources" }).click();
  await expect(page.getByText("7 Modules · 7 Cables")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();

  await expect.poll(async () => page.getByText("Autosaved").isVisible()).toBe(true);
  await page.reload();
  await expect(page.getByText("7 Modules · 7 Cables")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Patch" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.rack\.json$/);
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import Patch" }).click();
  const chooser = await chooserPromise;
  const path = await download.path();
  expect(path).toBeTruthy();
  await chooser.setFiles(path!);
});

test("runs the real AudioWorklet, plays polyphonically, and emergency-mutes", async ({ page }) => {
  await page.getByRole("button", { name: "Start audio" }).click();
  await expect(page.getByText("Audio live")).toBeVisible();
  await page.keyboard.down("a");
  await page.keyboard.down("d");
  await page.keyboard.down("g");
  await expect.poll(async () => await page.locator(".meter").getAttribute("aria-label")).not.toBe("Peak level 0 percent");

  const cpuSamples: number[] = [];
  for (let index = 0; index < 25; index++) {
    cpuSamples.push(Number((await page.getByTestId("cpu-load").textContent())?.match(/\d+/)?.[0]));
    await page.waitForTimeout(50);
  }
  cpuSamples.sort((a, b) => a - b);
  const p99 = cpuSamples[Math.floor(cpuSamples.length * 0.99)];
  expect(p99).toBeLessThan(80);
  await page.getByRole("button", { name: "Emergency mute" }).click();
  await expect(page.getByRole("button", { name: "Restore audio" })).toBeVisible();
  await expect(page.locator(".meter")).toHaveAttribute("aria-label", "Peak level 0 percent");
  await page.keyboard.up("a"); await page.keyboard.up("d"); await page.keyboard.up("g");
});

test("draws Cables above Modules and reconnects valid Module Ports", async ({ page }) => {
  await expect(page.locator(".cable-canvas")).toHaveCSS("z-index", "4");
  await expect(page.locator(".rack-module").first()).toHaveCSS("z-index", "1");
  await page.getByRole("button", { name: "VCO pitch input" }).click();
  await expect(page.getByText("6 Modules · 6 Cables")).toBeVisible();
  await page.getByRole("button", { name: "Screen Keyboard pitch output" }).dragTo(page.getByRole("button", { name: "VCO pitch input" }));
  await expect(page.getByText("6 Modules · 7 Cables")).toBeVisible();
});

test("renders throttled Scope data without leaving the AudioWorklet", async ({ page }) => {
  await page.getByRole("button", { name: "Scope Utilities" }).click();
  const scope = page.locator(".scope-display");
  await expect(scope).toBeVisible();
  await page.getByRole("button", { name: "VCO out output" }).click();
  await page.getByRole("button", { name: "Scope a input" }).click();
  await page.getByRole("button", { name: "Start audio" }).click();
  await expect(page.getByText("Audio live")).toBeVisible();
  const before = await scope.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await page.waitForTimeout(250);
  const after = await scope.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  expect(after).not.toBe(before);
});

test("keeps the reference Rack responsive at 100 Modules and 150 visible Cables", async ({ page }) => {
  const modules = [
    ...Array.from({ length: 40 }, (_, index) => ({ id: `source-${index}`, type: "vco", version: 1, x: 40 + index % 10 * 280, y: 40 + Math.floor(index / 10) * 420, parameters: {} })),
    ...Array.from({ length: 60 }, (_, index) => ({ id: `mixer-${index}`, type: "mixer", version: 1, x: 40 + index % 10 * 280, y: 1800 + Math.floor(index / 10) * 520, parameters: {} })),
  ];
  const cables = Array.from({ length: 150 }, (_, index) => ({ id: `cable-${index}`, sourceModule: `source-${index % 40}`, sourcePort: "out", targetModule: `mixer-${Math.floor(index / 4)}`, targetPort: `in-${index % 4 + 1}` }));
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import Patch" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "reference.rack.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, name: "UI Reference", modules, cables, view: { x: 20, y: 20, zoom: 0.35 }, metadata: { createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() } })) });
  await expect(page.getByText("100 Modules · 150 Cables")).toBeVisible();
  const frameTimes = await page.evaluate(async () => {
    const samples: number[] = []; let previous = performance.now();
    for (let index = 0; index < 30; index++) await new Promise<void>((resolve) => requestAnimationFrame((now) => { samples.push(now - previous); previous = now; resolve(); }));
    return samples.slice(3).sort((a, b) => a - b);
  });
  expect(frameTimes[Math.floor(frameTimes.length * 0.95)]).toBeLessThan(25);
});
