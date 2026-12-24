import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { launch, files, url } from "./browser.mjs";

const offline = process.env.PORTABLE === "1";
const browser = await launch();
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      offline,
      hasTouch: mobile,
      reducedMotion: "reduce",
      viewport: mobile
        ? { width: 326, height: 628 }
        : { width: 1280, height: 900 },
    });
    await page.goto(
      offline ? pathToFileURL("Sathwik-Compressor.html").href : url,
    );
    await page.locator('input[type="file"]').setInputFiles(files[1]);
    await page.waitForSelector(".job.ready");
    const mode = page.getByRole("combobox", { name: "Compression mode" });
    await mode.selectOption("target");
    const size = page.getByLabel("Target per file", { exact: true });
    const policy = page.getByLabel("Target policy", { exact: true });
    await size.selectOption("20000");
    assert.equal(await policy.inputValue(), "strict");
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page
      .getByRole("button", { name: "Compress files", exact: true })
      .click();
    await page.waitForSelector("aside.results");
    assert.match(await page.locator(".job").innerText(), /Target missed/);
    assert.equal(await page.locator(".job.done").count(), 0);
    await page.getByRole("button", { name: /^Retry/ }).click();
    await size.selectOption("custom");
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(await dialog.locator('[name="bytes"]').inputValue(), "20");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await policy.selectOption("approx");
    await page
      .getByRole("button", { name: "Compress files", exact: true })
      .click();
    await page.waitForSelector(".job.done");
    assert.match(await page.locator(".job").innerText(), /Target missed/);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("aside .primary").click(),
    ]);
    const bytes = fs.statSync(await download.path()).size;
    assert.ok(bytes > 20000 && bytes < fs.statSync(files[1]).size);
    console.log(
      "PASS",
      mobile ? "mobile" : "desktop",
      "inline target, strict, approximate, custom and download",
      bytes,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
