import { launch, files, evidence } from "./browser.mjs";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
const b = await launch();
try {
  const p = await b.newPage({
    offline: true,
    reducedMotion: "reduce",
    locale: "en-IN",
    viewport: { width: 1024, height: 600 },
  });
  await p.goto(pathToFileURL("Sathwik-Compressor.html").href);
  await p.waitForSelector(".choose");
  const input = p.locator("[type=file]");
  await input.setInputFiles(
    ["<svg/>", "<!doctype html><p>text"].map((s, i) => ({
      name: i + ".jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(s),
    })),
  );
  await p.waitForFunction(
    () => document.querySelectorAll(".job.error").length === 2,
  );
  console.log(await p.locator(".job").allInnerTexts());
  await p.click(".clear");
  await input.setInputFiles(
    [1, 2].map((i) => ({
      name: "nested\\a\u202e<em>name</em>.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.concat([
        fs.readFileSync(files[0]),
        Buffer.from([i === 1 ? 10 : 32]),
      ]),
    })),
  );
  await p.waitForFunction(
    () => document.querySelectorAll(".job.ready").length === 2,
  );
  assert.equal(
    await p.locator(".job em").filter({ hasText: "name" }).count(),
    0,
  );
  const mode = p.locator(".mode");
  await mode.focus();
  await mode.selectOption("target");
  const editTarget = p.getByRole("button", { name: "Edit shared settings" });
  await editTarget.press("Enter");
  const slider = p.locator(".targetRange input");
  await slider.press("ArrowRight");
  console.log("localized value", await slider.getAttribute("aria-valuetext"));
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog", { state: "hidden" });
  console.log(
    "editor focus",
    await editTarget.evaluate((n) => n === document.activeElement),
  );
  await p.locator("aside .primary").press("Enter");
  await p.waitForFunction(
    () => document.querySelectorAll(".done").length === 2,
  );
  const compare = p.locator("[title=Compare]").first();
  await compare.press("Enter");
  await p.waitForSelector("dialog[open]");
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog", { state: "hidden" });
  console.log(
    "compare focus",
    await compare.evaluate((n) => n === document.activeElement),
  );
  const [d] = await Promise.all([
    p.waitForEvent("download"),
    p.locator(".zip-option").press("Enter"),
  ]);
  const keys = Object.keys(unzipSync(fs.readFileSync(await d.path())));
  console.log("zip", keys);
  assert(keys.length === 2 && keys.every((k) => !/[\\/<>\u202e]/.test(k)));
  await p.click(".clear");
  for (const [width, scale] of [
    [640, 1],
    [512, 1.25],
    [360, 1.25],
  ]) {
    await p.setViewportSize({ width, height: 600 });
    await p.evaluate(
      (s) => (document.documentElement.style.fontSize = 100 * s + "%"),
      scale,
    );
    await p.locator(".choose").focus();
    await p.keyboard.press("Tab");
    await p.waitForTimeout(200);
    assert.ok(
      await p.evaluate(
        () =>
          document.activeElement.matches(":focus-visible") &&
          document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    console.log(
      width,
      scale,
      await p.evaluate(() => [
        document.documentElement.scrollWidth - innerWidth,
        document.activeElement.className,
        document.activeElement.matches(":focus-visible"),
      ]),
    );
    await p.screenshot({
      path: evidence + "/access-" + width + ".png",
      fullPage: true,
    });
  }
} finally {
  await b.close();
}
