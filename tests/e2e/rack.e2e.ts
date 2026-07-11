import { expect, test } from "@playwright/test";

const timestamp = new Date(0).toISOString();
const module = (id: string, type: string, x: number, y: number, parameters: Record<string, number> = {}) => ({ id, type, version: 1, x, y, parameters });
const cable = (sourceModule: string, sourcePort: string, targetModule: string, targetPort: string) => ({ id: `${sourceModule}:${sourcePort}>${targetModule}:${targetPort}`, sourceModule, sourcePort, targetModule, targetPort });
const patchFile = (name: string, modules: object[], cables: object[], zoom = 0.7) => ({ name: `${name}.rack.json`, mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, name, modules, cables, view: { x: 20, y: 20, zoom }, metadata: { createdAt: timestamp, updatedAt: timestamp } })) });

async function importPatch(page: import("@playwright/test").Page, file: ReturnType<typeof patchFile>) {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import Patch" }).click();
  await (await chooserPromise).setFiles(file);
}

function audioReferencePatch() {
  const modules = [
    module("keys", "screen-keyboard", 40, 40), module("vco-a", "vco", 340, 40), module("vco-b", "vco", 340, 440, { shape: 1 }),
    module("envelope", "adsr", 40, 470), module("filter-a", "multimode-filter", 650, 40), module("filter-b", "multimode-filter", 650, 470),
    module("vca-a", "vca", 960, 40), module("vca-b", "vca", 960, 400), module("lfo", "lfo", 40, 900), module("mixer", "mixer", 1270, 40),
    module("eq", "parametric-eq", 1580, 40), module("shape", "waveshaper", 1890, 40), module("output", "audio-output", 2200, 40),
  ];
  const cables = [
    cable("keys", "pitch", "vco-a", "pitch"), cable("keys", "pitch", "vco-b", "pitch"), cable("keys", "gate", "envelope", "gate"), cable("keys", "trigger", "envelope", "trigger"),
    cable("vco-a", "out", "filter-a", "in"), cable("vco-b", "out", "filter-b", "in"), cable("lfo", "out", "filter-a", "cutoff-cv"),
    cable("filter-a", "lowpass", "vca-a", "in"), cable("filter-b", "lowpass", "vca-b", "in"), cable("envelope", "out", "vca-a", "cv"), cable("envelope", "out", "vca-b", "cv"),
    cable("vca-a", "out", "mixer", "in-1"), cable("vca-b", "out", "mixer", "in-2"), cable("mixer", "left", "eq", "in"), cable("eq", "out", "shape", "in"), cable("shape", "out", "output", "left"),
  ];
  return patchFile("16-Voice Audio Reference", modules, cables, 0.45);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("edits, autosaves, exports, and imports a Patch", async ({ page }) => {
  await page.getByRole("searchbox", { name: "Find a Module" }).fill("Noise");
  await page.getByRole("button", { name: "Add Noise Module" }).click();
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
  await importPatch(page, audioReferencePatch());
  await page.getByRole("button", { name: "Start audio" }).click();
  await expect(page.getByText("Audio live")).toBeVisible();
  const keys = ["a", "w", "s", "e", "d", "f", "t", "g", "y", "h", "u", "j", "k", "o", "l", "p"];
  for (const key of keys) await page.keyboard.down(key);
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
  for (const key of keys) await page.keyboard.up(key);
});

test("lists Web MIDI inputs and switches a MIDI Input Module to a selected Device Port", async ({ page }) => {
  await page.addInitScript(() => {
    const inputs = new Map([
      ["device-a", { id: "device-a", name: "Device A", onmidimessage: null }],
      ["device-b", { id: "device-b", name: "Device B", onmidimessage: null }],
    ]);
    (window as unknown as { __midiInputs: typeof inputs }).__midiInputs = inputs;
    Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => ({ inputs, onstatechange: null }) });
  });
  await page.reload();
  await importPatch(page, patchFile("MIDI Routing", [
    module("midi", "midi-input", 40, 40), module("vco", "vco", 340, 40), module("vca", "vca", 640, 40), module("output", "audio-output", 940, 40),
  ], [cable("midi", "pitch", "vco", "pitch"), cable("vco", "out", "vca", "in"), cable("midi", "gate", "vca", "cv"), cable("vca", "out", "output", "left")]));
  await page.getByRole("button", { name: "Start audio" }).click();
  const device = page.getByLabel("MIDI Device Port");
  await expect(device.getByRole("option", { name: "Device B" })).toBeAttached();
  await device.selectOption("device-b");
  await expect(device).toHaveValue("device-b");
  await page.evaluate(() => {
    const inputs = (window as unknown as { __midiInputs: Map<string, { onmidimessage: ((event: { data: Uint8Array }) => void) | null }> }).__midiInputs;
    inputs.get("device-a")?.onmidimessage?.({ data: new Uint8Array([0x90, 60, 100]) });
  });
  await page.waitForTimeout(100);
  await expect(page.locator(".meter")).toHaveAttribute("aria-label", "Peak level 0 percent");
  await page.evaluate(() => {
    const inputs = (window as unknown as { __midiInputs: Map<string, { onmidimessage: ((event: { data: Uint8Array }) => void) | null }> }).__midiInputs;
    inputs.get("device-b")?.onmidimessage?.({ data: new Uint8Array([0x90, 60, 100]) });
  });
  await expect.poll(async () => page.locator(".meter").getAttribute("aria-label")).not.toBe("Peak level 0 percent");
});

test("draws Cables above Modules and reconnects valid Module Ports", async ({ page }) => {
  await expect(page.locator(".cable-canvas")).toHaveCSS("z-index", "4");
  await expect(page.locator(".rack-module").first()).toHaveCSS("z-index", "1");
  await page.getByRole("button", { name: "VCO pitch input" }).click();
  await expect(page.getByText("6 Modules · 6 Cables")).toBeVisible();
  await page.getByRole("button", { name: "Screen Keyboard pitch output" }).dragTo(page.getByRole("button", { name: "VCO pitch input" }));
  await expect(page.getByText("6 Modules · 7 Cables")).toBeVisible();
});

test("keeps the world point under the cursor fixed while zooming", async ({ page }) => {
  const viewport = page.locator(".rack-viewport");
  const viewportBox = await viewport.boundingBox();
  expect(viewportBox).toBeTruthy();
  await page.mouse.move(viewportBox!.x + viewportBox!.width - 80, viewportBox!.y + viewportBox!.height - 80);
  await page.mouse.down();
  await page.mouse.move(viewportBox!.x + viewportBox!.width - 140, viewportBox!.y + viewportBox!.height - 120, { steps: 4 });
  await page.mouse.up();
  const jack = page.getByRole("button", { name: "VCO out output" }).locator(".port-jack");
  const before = await jack.boundingBox();
  expect(before).toBeTruthy();
  const cursor = { x: before!.x + before!.width / 2, y: before!.y + before!.height / 2 };
  await viewport.evaluate((element, point) => {
    element.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, clientX: point.x, clientY: point.y, deltaY: -100 }));
  }, cursor);
  await page.waitForTimeout(50);
  const after = await jack.boundingBox();
  expect(after).toBeTruthy();
  expect(Math.abs(after!.x + after!.width / 2 - cursor.x)).toBeLessThan(1);
  expect(Math.abs(after!.y + after!.height / 2 - cursor.y)).toBeLessThan(1);
});

test("redraws connected Cables before a Module drag is released", async ({ page }) => {
  const canvas = page.locator(".cable-canvas");
  const header = page.locator(".module-screen-keyboard .module-header");
  const box = await header.boundingBox();
  expect(box).toBeTruthy();
  const before = await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  await page.mouse.move(box!.x + 40, box!.y + 20);
  await page.mouse.down();
  await page.mouse.move(box!.x + 100, box!.y + 70, { steps: 6 });
  await page.waitForTimeout(50);
  const during = await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  await expect(header.locator("..")).toHaveCSS("z-index", "3");
  await expect(canvas).toHaveCSS("z-index", "4");
  await page.mouse.up();
  expect(during).not.toBe(before);
});

test("renders independent free-running and triggered Scope data from the AudioWorklet", async ({ page }) => {
  await importPatch(page, patchFile("Scope Reference", [
    module("vco", "vco", 40, 40), module("lfo", "lfo", 40, 440),
    module("scope-free", "scope", 420, 40), module("scope-triggered", "scope", 420, 440, { mode: 1 }),
  ], [cable("vco", "out", "scope-free", "a"), cable("lfo", "out", "scope-triggered", "a")], 0.8));
  const scopes = page.locator(".scope-display");
  await expect(scopes).toHaveCount(2);
  await page.getByRole("button", { name: "Start audio" }).click();
  await expect(page.getByText("Audio live")).toBeVisible();
  await page.waitForTimeout(350);
  const traces = await scopes.evaluateAll((canvases: HTMLCanvasElement[]) => canvases.map((canvas) => canvas.toDataURL()));
  expect(traces[0]).not.toBe(traces[1]);
});

test("keeps the reference Rack responsive at 100 Modules and 150 visible Cables", async ({ page }) => {
  const modules = [
    ...Array.from({ length: 40 }, (_, index) => ({ id: `source-${index}`, type: "vco", version: 1, x: 40 + index % 10 * 280, y: 40 + Math.floor(index / 10) * 430, parameters: {} })),
    ...Array.from({ length: 58 }, (_, index) => ({ id: `mixer-${index}`, type: "mixer", version: 1, x: 40 + index % 10 * 280, y: 800 + Math.floor(index / 10) * 190, parameters: {} })),
    module("scope", "scope", 2860, 40), module("output", "audio-output", 2860, 500),
  ];
  const cables = [
    ...Array.from({ length: 148 }, (_, index) => ({ id: `cable-${index}`, sourceModule: `source-${index % 40}`, sourcePort: "out", targetModule: `mixer-${Math.floor(index / 4)}`, targetPort: `in-${index % 4 + 1}` })),
    cable("source-39", "out", "scope", "a"), cable("mixer-0", "left", "output", "left"),
  ];
  await importPatch(page, patchFile("UI Reference", modules, cables, 0.35));
  await expect(page.getByText("100 Modules · 150 Cables")).toBeVisible();
  await page.getByRole("button", { name: "Start audio" }).click();
  await expect.poll(async () => page.locator(".meter").getAttribute("aria-label")).not.toBe("Peak level 0 percent");
  const header = page.locator(".module-header").first();
  const box = await header.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box!.x + 20, box!.y + 20);
  await page.mouse.down();
  await page.mouse.move(box!.x + 60, box!.y + 50, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText("Autosaved")).toBeVisible();
  const frameTimes = await page.evaluate(async () => {
    const viewport = document.querySelector<HTMLElement>(".rack-viewport")!;
    const samples: number[] = []; let previous = performance.now();
    for (let index = 0; index < 45; index++) {
      viewport.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, deltaY: index % 2 ? -1 : 1 }));
      await new Promise<void>((resolve) => requestAnimationFrame((now) => { samples.push(now - previous); previous = now; resolve(); }));
    }
    return samples.slice(3).sort((a, b) => a - b);
  });
  expect(frameTimes[Math.floor(frameTimes.length * 0.95)]).toBeLessThan(18);
  await expect(page.getByText("Audio live")).toBeVisible();
  await expect.poll(async () => page.locator(".meter").getAttribute("aria-label")).not.toBe("Peak level 0 percent");
});
