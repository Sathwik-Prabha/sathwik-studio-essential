import { launch, url, files, evidence } from "./browser.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";

const browser = await launch(),
  errors = [];
const hash = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
fs.mkdirSync(evidence, { recursive: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 840 },
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url))
      errors.push(r.url());
  });
  await page.goto(url);
  const input = page.locator("[type=file]"),
    stage = page.locator(".sky"),
    canvas = page.locator("canvas.terraces");
  const pose = async (state) =>
    page.waitForSelector('.sky[data-phase="' + state + '"]');
  const shot = async (name) =>
    page.screenshot({ path: evidence + "/" + name + ".png" });
  const choose = page.locator(".choose");
  await canvas.waitFor();
  await choose.focus();
  const [dialog] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.keyboard.press("Enter"),
  ]);
  await dialog.setFiles(files.slice(0, 2));
  await pose("selected");
  await page.waitForTimeout(900);
  await shot("selected");
  await page.click(".primary");
  await pose("complete");
  assert.equal(await canvas.getAttribute("data-output"), "jpg,pdf");
  await page.waitForTimeout(1550);
  await shot("files");
  const [zip] = await Promise.all([
    page.waitForEvent("download"),
    page.click(".zip-option"),
  ]);
  assert.equal(zip.suggestedFilename(), "Sathwik-compressed.zip");
  assert.equal(await canvas.getAttribute("data-output"), "zip");
  await page.waitForTimeout(2600);
  await shot("batch");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("phone");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.click(".clear");
  await pose("idle");
  await input.setInputFiles(files[2]);
  await pose("selected");
  await page.click(".primary");
  await pose("complete");
  assert.equal(await canvas.getAttribute("data-output"), "png");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForTimeout(100);
  await page.click(".clear");
  await input.setInputFiles([
    {
      name: "valid.jpg",
      mimeType: "image/jpeg",
      buffer: fs.readFileSync(files[0]),
    },
    { name: "empty.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) },
  ]);
  await pose("selected");
  await page.click(".primary");
  await pose("partial");
  assert.equal(await canvas.getAttribute("data-output"), null);
  await page.click(".clear");
  await page.evaluate(() => {
    const gl = document.querySelector(".terraces").getContext("webgl2");
    gl.getExtension("WEBGL_lose_context").loseContext();
  });
  await page.waitForSelector(".cloud");
  await input.setInputFiles(files[0]);
  await pose("selected");
  await page.click(".primary");
  await pose("complete");
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.click(".save"),
  ]);
  assert.equal(
    hash(await d.path()),
    "9156406d48a826b16c4a780e27ba60e45ea1f6a5b439bab804b55c5f8c05107e",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS keyboard selection, desktop and mobile, single and batch, reduced motion, partial state, WebGL context loss and fallback download",
  );
} finally {
  await browser.close();
}
