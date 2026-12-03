import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const errors = new WeakMap<Page, string[]>();
const root = ".physical-book-mount";

async function atPage(page: Page, number: number) {
  await expect(page.locator(root)).toHaveAttribute("data-page", String(number));
  await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  await expect(page.locator(`.physical-leaf[data-page="${number}"]`)).toBeVisible();
  if (await page.locator(root).getAttribute("data-single") !== "true" && number < 125) {
    await expect(page.locator(`.physical-leaf[data-page="${number + 1}"]`)).toBeVisible();
  }
}

async function bounds(page: Page) {
  const box = await page.locator(root).boundingBox();
  if (!box) throw new Error("Book is not visible");
  return box;
}

// Run the real production JS and page assets without starting an HTTP server.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const starts: { at: number; duration: number; rate: number; attack: number }[] = [];
    Object.assign(window, { __bookAudioStarts: starts });
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(when = 0, offset = 0, duration?: number) {
      const samples = this.buffer?.getChannelData(0);
      const n = Math.min(samples?.length ?? 0, Math.floor((this.buffer?.sampleRate ?? 44100) * 0.02));
      let energy = 0;
      for (let i = 0; i < n; i++) energy += samples![i] * samples![i];
      starts.push({ at: performance.now(), duration: this.buffer?.duration ?? 0, rate: this.playbackRate.value, attack: Math.sqrt(energy / Math.max(1, n)) });
      if (duration === undefined) original.call(this, when, offset);
      else original.call(this, when, offset, duration);
    };
  });
  const messages: string[] = [];
  errors.set(page, messages);
  page.on("pageerror", error => messages.push(error.message));
  await page.route("http://reader.test/**", async route => {
    const pathname = new URL(route.request().url()).pathname;
    const file = pathname === "/" ? path.join(process.cwd(), ".next/server/app/index.html")
      : pathname.startsWith("/_next/static/") ? path.join(process.cwd(), ".next/static", pathname.slice("/_next/static/".length))
      : path.join(process.cwd(), "public", pathname);
    const types: Record<string, string> = {
      ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
      ".webp": "image/webp", ".jpg": "image/jpeg", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ico": "image/x-icon",
    };
    try {
      await route.fulfill({ body: await readFile(file), contentType: types[path.extname(file)] || "application/octet-stream" });
    } catch {
      await route.fulfill({ status: 404, body: "Not found" });
    }
  });
  await page.goto("http://reader.test/");
  await expect(page.locator(root)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Mute page sounds" }).click();
  await page.getByRole("slider", { name: "Jump to page" }).fill("6");
  await atPage(page, 6);
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

test("capture handoff keeps a diagonal drag alive until the real release", async ({ page }) => {
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.94, box.y + box.height * 0.08);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.42, { steps: 30 });
  await page.locator(".stf__block").evaluate(surface => surface.releasePointerCapture(1));
  await page.mouse.move(box.x + box.width * 0.24, box.y + box.height * 0.43);
  await expect(page.locator(root)).toHaveAttribute("data-state", "user_fold");
  await expect(page.locator(root)).toHaveAttribute("data-page", "6");
  await page.mouse.up();
  await atPage(page, 8);
});

test("release outside the book still completes after capture is lost", async ({ page }) => {
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.92, box.y + box.height * 0.15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4, { steps: 20 });
  await page.locator(".stf__block").evaluate(surface => surface.releasePointerCapture(1));
  await page.mouse.move(box.x - 60, box.y + box.height * 0.5, { steps: 10 });
  await page.mouse.up();
  await atPage(page, 8);
});

test("compatibility mouse events cannot start a competing engine turn", async ({ page }) => {
  const box = await bounds(page);
  const start = { x: box.x + box.width * 0.93, y: box.y + box.height * 0.08 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.locator(".stf__block").dispatchEvent("mousedown", { clientX: start.x, clientY: start.y, button: 0 });
  await page.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.48, { steps: 30 });
  await page.mouse.up();
  await atPage(page, 8);
});

test("focus loss after crossing finishes the sheet rather than resetting it", async ({ page }) => {
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.08);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.23, box.y + box.height * 0.4, { steps: 25 });
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await atPage(page, 8);
});

test("pointer cancellation preserves a sheet that has already crossed", async ({ page }) => {
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.23, box.y + box.height * 0.4, { steps: 25 });
  await page.locator(".stf__block").dispatchEvent("pointercancel", { pointerId: 1 });
  await page.mouse.up();
  await atPage(page, 8);
});

test("repeated upper-edge diagonal drags advance exactly one spread", async ({ page }) => {
  const box = await bounds(page);
  for (let i = 0; i < 10; i++) {
    const forward = i % 2 === 0;
    const y = box.y + box.height * (i % 3 === 0 ? 0.04 : 0.16);
    await page.mouse.move(box.x + box.width * (forward ? 0.94 : 0.06), y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * (forward ? 0.2 : 0.8), box.y + box.height * 0.45, { steps: 18 });
    await page.mouse.up();
    await atPage(page, forward ? 8 : 6);
  }
});


test("the final spread closes to a back cover and can be reopened by hand", async ({ page }, testInfo) => {
  await page.getByRole("slider", { name: "Jump to page" }).fill("125");
  await atPage(page, 124);
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
  await page.getByRole("button", { name: "Close back cover" }).click();
  await expect(page.locator(root)).toHaveAttribute("data-page", "126");
  await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  await expect(page.locator(".back-cover")).toBeVisible();
  await expect(page.locator(".book-paper-edges")).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("desktop-back-cover.png") });
  await expect(page.getByRole("button", { name: "Reopen book" })).toBeVisible();
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 22 });
  await page.mouse.up();
  await atPage(page, 124);
  await page.getByRole("button", { name: "Close book", exact: true }).click();
  await expect(page.locator(root)).toHaveAttribute("data-page", "126");
  await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  await page.getByRole("button", { name: "Reopen book" }).click();
  await atPage(page, 124);
});

test("slider scrubbing riffles through multiple spreads and keeps the latest target", async ({ page }) => {
  await page.getByRole("button", { name: "Enable page sounds" }).click();
  await page.evaluate(() => {
    const book = document.querySelector(".physical-book-mount")!;
    const history: string[] = [];
    Object.assign(window, { __riffleHistory: history });
    new MutationObserver(() => { const value = book.getAttribute("data-page")!; if (history.at(-1) !== value) history.push(value); }).observe(book, { attributes: true, attributeFilter: ["data-page"] });
  });
  const slider = page.getByRole("slider", { name: "Jump to page" });
  await slider.fill("80");
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "true");
  await slider.fill("30");
  await slider.fill("110");
  await atPage(page, 110);
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
  const history = await page.evaluate(() => (window as unknown as { __riffleHistory: string[] }).__riffleHistory);
  expect(history.length).toBeGreaterThan(3);
  expect(history.at(-1)).toBe("110");
  await expect(slider).toHaveValue("110");
  const voices = await page.evaluate(() => (window as unknown as { __bookAudioStarts: {rate:number}[] }).__bookAudioStarts);
  expect(voices.filter(voice => voice.rate > 1.5).length).toBeGreaterThan(3);
});

test("page audio waits until the fold approaches the spine and plays only once", async ({ page }) => {
  await page.getByRole("button", { name: "Enable page sounds" }).click();
  const box = await bounds(page);
  const starts = () => page.evaluate(() => (window as unknown as { __bookAudioStarts: {at:number;duration:number;rate:number;attack:number}[] }).__bookAudioStarts);
  const x = box.x + box.width * 0.78;
  const y = box.y + box.height * 0.5;
  // A small pull and return must stay silent.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.72, y, { steps: 10 });
  expect(await starts()).toHaveLength(0);
  await page.mouse.move(x - 2, y, { steps: 10 });
  await page.mouse.up();
  await atPage(page, 6);
  expect(await starts()).toHaveLength(0);
  // The sound starts near the hinge while the page is still held, not on pickup.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.72, y, { steps: 10 });
  expect(await starts()).toHaveLength(0);
  const before = await page.evaluate(() => performance.now());
  await page.mouse.move(box.x + box.width * 0.54, y, { steps: 15 });
  const audible = await starts();
  expect(audible).toHaveLength(1);
  expect(audible[0].duration).toBeCloseTo(0.6, 1);
  expect(audible[0].attack).toBeGreaterThan(0.01);
  expect(audible[0].at - before).toBeLessThan(300);
  await page.mouse.up();
  await atPage(page, 8);
  const after = await page.evaluate(() => (window as unknown as { __bookAudioStarts: unknown[] }).__bookAudioStarts.length);
  expect(after).toBe(1); // No delayed duplicate sound on release.
  await page.getByRole("button", { name: "Close book", exact: true }).click();
  await expect(page.locator(root)).toHaveAttribute("data-page", "1");
  await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  const cover = await page.evaluate(() => (window as unknown as { __bookAudioStarts: { duration:number }[] }).__bookAudioStarts.slice(1));
  expect(cover.some(sound => Math.abs(sound.duration - 0.55) < 0.01)).toBeTruthy();
  expect(cover).toHaveLength(1); // Movement creak only; no landing thud.
  await page.getByRole("slider", { name: "Jump to page" }).fill("125");
  await atPage(page, 124);
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
  await page.evaluate(() => { (window as unknown as { __bookAudioStarts: unknown[] }).__bookAudioStarts.length = 0; });
  await page.getByRole("button", { name: "Close back cover" }).click();
  await expect(page.locator(root)).toHaveAttribute("data-page", "126");
  await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  const back = await page.evaluate(() => (window as unknown as { __bookAudioStarts: { duration:number }[] }).__bookAudioStarts);
  expect(back).toHaveLength(1);
  expect(back[0].duration).toBeCloseTo(0.55, 2);
});


test.describe("mobile back cover", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the final page closes and the back cover opens with a touch drag", async ({ page, context }, testInfo) => {
    await page.getByRole("slider", { name: "Jump to page" }).fill("125");
    await atPage(page, 125);
    await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
    await page.getByRole("button", { name: "Close back cover" }).tap();
    await expect(page.locator(root)).toHaveAttribute("data-page", "126");
    await expect(page.locator(root)).toHaveAttribute("data-state", "read");
    await expect(page.locator(".back-cover")).toBeVisible();
  await expect(page.locator(".book-paper-edges")).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath("mobile-back-cover.png") });
    const box = await bounds(page);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 }] });
    for (let i = 1; i <= 20; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width * 0.45 + (385 - box.x - box.width * 0.45) * i / 20, y: box.y + box.height * 0.5 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await atPage(page, 125);
    await page.getByRole("button", { name: "Close book", exact: true }).tap();
    await expect(page.locator(root)).toHaveAttribute("data-page", "126");
    await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  });
});


test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("slider jumps and back-cover closure still reach their destinations", async ({ page }) => {
    await page.getByRole("slider", { name: "Jump to page" }).fill("125");
    await atPage(page, 124);
    await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
    await page.getByRole("button", { name: "Close back cover" }).click();
    await expect(page.locator(root)).toHaveAttribute("data-page", "126");
    await expect(page.locator(root)).toHaveAttribute("data-state", "read");
    await page.getByRole("button", { name: "Reopen book" }).click();
    await atPage(page, 124);
  });
});


test("closing from the first spread leaves no flat page-edge strip", async ({ page }, testInfo) => {
  await page.getByRole("slider", { name: "Jump to page" }).fill("2");
  await atPage(page, 2);
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.5, { steps: 25 });
  await page.mouse.up();
  await expect(page.locator(root)).toHaveAttribute("data-page", "1");
  await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  await expect(page.locator(".book-paper-edges")).toBeHidden();
  expect(await page.locator(".book-binding").evaluate(node => getComputedStyle(node).clipPath)).not.toBe("none");
  await page.screenshot({ path: testInfo.outputPath("front-cover-clean.png") });
  await page.getByRole("button", { name: "Read book", exact: true }).click();
  await atPage(page, 2);
  await expect(page.locator(".book-paper-edges")).toBeVisible();
});


test("the rotating cover carries its top and bottom brown rim from the first frame", async ({ page }, testInfo) => {
  await page.getByRole("button", { name: "Close book", exact: true }).click();
  await expect(page.locator(root)).toHaveAttribute("data-page", "1");
  await expect(page.locator(root)).toHaveAttribute("data-state", "read");
  const binding = page.locator(".book-binding");
  const closedHeight = (await binding.boundingBox())!.height;
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.76, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.5, { steps: 14 });
  await expect(page.locator(root)).toHaveAttribute("data-cover-motion", "front");
  expect(await binding.evaluate(node => getComputedStyle(node).clipPath)).toBe("none");
  expect((await binding.boundingBox())!.height).toBeCloseTo(closedHeight, 1);
  const rim = await page.locator('.physical-leaf[data-page="1"]').evaluate(node => {
    const face = getComputedStyle(node);
    const edge = getComputedStyle(node, "::before");
    return { content: edge.content, overflow: face.overflow, top: parseFloat(edge.top) + parseFloat(face.borderTopWidth), bottom: parseFloat(edge.bottom) + parseFloat(face.borderBottomWidth) };
  });
  expect(rim.content).not.toBe("none");
  expect(rim.overflow).toBe("visible");
  expect(rim.top).toBeCloseTo(-7, 1);
  expect(rim.bottom).toBeCloseTo(-9, 1);
  await page.screenshot({ path: testInfo.outputPath("cover-rim-early.png") });
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5, { steps: 22 });
  await page.screenshot({ path: testInfo.outputPath("cover-rim-across-spine.png") });
  await page.mouse.up();
  await atPage(page, 2);
  expect((await binding.boundingBox())!.height).toBeCloseTo(closedHeight, 1);
});

test("button page turns also wait until approaching the spine to play audio", async ({ page }) => {
  await page.getByRole("button", { name: "Enable page sounds" }).click();
  await page.getByRole("button", { name: "Next pages", exact: true }).click();
  const starts = () => page.evaluate(() => (window as unknown as { __bookAudioStarts: unknown[] }).__bookAudioStarts.length);
  expect(await starts()).toBe(0);
  await expect.poll(starts).toBe(1);
  await atPage(page, 8);
  expect(await starts()).toBe(1);
});


test("dark-mode pages keep their brightness and tint throughout every turn", async ({ page }, testInfo) => {
  await page.getByRole("button", { name: "Use evening theme" }).click();
  const engine = page.locator(".physical-book-engine");
  const tone = async () => engine.evaluate(node => {
    const filter = getComputedStyle(node).filter;
    return { brightness: filter.match(/brightness\(([^)]+)\)/)?.[1], sepia: filter.match(/sepia\(([^)]+)\)/)?.[1] };
  });
  const restingTone = await tone();
  expect(Number(restingTone.brightness)).toBeCloseTo(0.86);
  expect(Number(restingTone.sepia)).toBeCloseTo(0.1);
  await page.screenshot({ path: testInfo.outputPath("night-resting.png") });
  const box = await bounds(page);
  await page.mouse.move(box.x + box.width * 0.94, box.y + box.height * 0.15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.71, box.y + box.height * 0.35, { steps: 20 });
  await expect(page.locator(root)).toHaveAttribute("data-state", "user_fold");
  expect(await tone()).toEqual(restingTone);
  await page.screenshot({ path: testInfo.outputPath("night-held-fold.png") });
  await page.mouse.up();
  expect(await tone()).toEqual(restingTone);
  await atPage(page, 8);
  expect(await tone()).toEqual(restingTone);
  // Reverse dragging must use the same tone as a forward fold.
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5, { steps: 20 });
  expect(await tone()).toEqual(restingTone);
  await page.mouse.up();
  await atPage(page, 6);
  await page.getByRole("button", { name: "Next pages", exact: true }).click();
  expect(await tone()).toEqual(restingTone);
  await atPage(page, 8);
  await page.getByRole("slider", { name: "Jump to page" }).fill("80");
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "true");
  expect(await tone()).toEqual(restingTone);
  await atPage(page, 80);
  await expect(page.locator(root)).toHaveAttribute("data-riffling", "false");
  expect(await tone()).toEqual(restingTone);
});

test('reopens the newest bookmark instead of the page read afterwards', async ({ page }) => {
  await page.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await page.getByRole('slider', { name: 'Jump to page' }).fill('28');
  await atPage(page, 28);
  await page.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await page.getByRole('slider', { name: 'Jump to page' }).fill('42');
  await atPage(page, 42);
  await page.reload();
  await atPage(page, 28);
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
});

test('resumes reading without a bookmark and validates stored data', async ({ page }) => {
  await page.reload();
  await atPage(page, 6);
  await page.evaluate(() => localStorage.setItem('jane-reading', JSON.stringify({ page: 43, bookmarks: [999, null, '12', 43], resumeBookmark: 43 })));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await atPage(page, 43);
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
});

test('install control invokes the browser installation prompt', async ({ page }) => {
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, { prompt: async () => { document.documentElement.dataset.installPrompted = 'true'; }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
    window.dispatchEvent(event);
  });
  await page.getByRole('button', { name: 'Install book', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-install-prompted', 'true');
  await expect(page.getByRole('button', { name: 'Install book', exact: true })).toHaveCount(0);
});

test.describe('phone zoom and rendering budget', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('zoom buttons, pinch, pan and reset work without turning the page', async ({ page, context }) => {
    await page.getByRole('button', { name: 'Zoom current page' }).tap();
    const area = page.locator('.zoom-viewport');
    await expect(area).toHaveAttribute('data-scale', '1.00');
    await page.getByRole('button', { name: 'Zoom in', exact: true }).tap();
    await expect(area).toHaveAttribute('data-scale', '1.50');
    await page.getByRole('button', { name: 'Zoom out', exact: true }).tap();
    await expect(area).toHaveAttribute('data-scale', '1.00');
    const client = await context.newCDPSession(page);
    const box = (await area.boundingBox())!;
    const y = box.y + box.height / 2;
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 155, y, id: 1 }, { x: 235, y, id: 2 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 95, y, id: 1 }, { x: 295, y, id: 2 }] });
    await expect.poll(async () => Number(await area.getAttribute('data-scale'))).toBeGreaterThan(2);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const before = await area.locator('img').evaluate(image => image.style.transform);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y, id: 3 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 245, y: y + 70, id: 3 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => area.locator('img').evaluate(image => image.style.transform)).not.toBe(before);
    await page.getByRole('button', { name: 'Reset zoom' }).tap();
    await expect(area).toHaveAttribute('data-scale', '1.00');
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y, id: 4 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y, id: 4 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(area).toHaveAttribute('data-scale', '2.50');
    await page.screenshot({ path: 'test-results/mobile-pinch-zoom.png' });
    await page.getByRole('button', { name: 'Reset zoom' }).tap();
    await expect(area).toHaveAttribute('data-scale', '1.00');
    await page.getByRole('button', { name: 'Close zoom' }).tap();
    await atPage(page, 6);
  });

  test('pinching the book enters zoom and carries both fingers into the viewer', async ({ page, context }) => {
    const client = await context.newCDPSession(page);
    const box = await bounds(page);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 35, y, id: 1 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 35, y, id: 1 }, { x: x + 35, y, id: 2 }] });
    await expect(page.getByRole('dialog', { name: 'Enlarged page 6' })).toBeVisible();
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 85, y, id: 1 }, { x: x + 85, y, id: 2 }] });
    await expect.poll(async () => Number(await page.locator('.zoom-viewport').getAttribute('data-scale'))).toBeGreaterThan(2);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.getByRole('button', { name: 'Close zoom' }).tap();
    await atPage(page, 6);
  });

  test('keeps a bounded image window and does not repaint the idle book', async ({ page }) => {
    await expect(page.locator(root)).toHaveAttribute('data-performance', 'lean');
    await expect(page.locator('.physical-leaf img[src]')).toHaveCount(7);
    await expect(page.locator('.physical-leaf[data-page="6"] img')).toHaveAttribute('src', '/book/mobile/page-006.webp');
    await page.getByRole('slider').fill('120');
    await atPage(page, 120);
    await expect(page.locator(root)).toHaveAttribute('data-riffling', 'false');
    await expect(page.locator('.physical-leaf img[src]')).toHaveCount(7);
    const writes = await page.locator(root).evaluate(async element => {
      let writes = 0;
      const observer = new MutationObserver(records => { writes += records.length; });
      observer.observe(element, { attributes: true, subtree: true, attributeFilter: ['style'] });
      await new Promise(resolve => setTimeout(resolve, 350));
      observer.disconnect();
      return writes;
    });
    expect(writes).toBeLessThan(12);
  });

  test('page turns complete with a throttled CPU', async ({ page, context }) => {
    const client = await context.newCDPSession(page);
    await client.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    try {
      for (const target of [7, 8, 9]) {
        const box = await bounds(page);
        const x = box.x + box.width * 0.8, y = box.y + box.height * 0.45;
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width * 0.16, y: y + 15, id: 1 }] });
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await atPage(page, target);
      }
    } finally { await client.send('Emulation.setCPUThrottlingRate', { rate: 1 }); }
  });
});
