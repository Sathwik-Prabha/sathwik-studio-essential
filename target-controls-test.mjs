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
    const mode = page.getByRole("combobox", { name: "Compression mode" });
    const sizes = page.getByRole("group", { name: "Target per file" });
    const size = sizes.getByRole("button", { name: "20 KB", exact: true });
    const policy = page.getByRole("group", { name: "Target policy" });
    const strict = policy.getByRole("button", { name: "Strict maximum" });
    const approximate = policy.getByRole("button", { name: "Approximate" });
    assert.equal(await mode.inputValue(), "quick");
    assert.equal(await sizes.count(), 0);
    assert.equal(await policy.count(), 0);
    await page.locator('input[type="file"]').setInputFiles(files[1]);
    await page.waitForSelector(".job.ready");
    assert.equal(await mode.inputValue(), "quick");
    assert.equal(await sizes.count(), 0);
    assert.equal(await policy.count(), 0);
    assert.deepEqual(
      (await page.locator(".scan-presets button").allTextContents()).map(
        (text) => text.trim(),
      ),
      [
        "Readable PDF scans",
        "Compact PDF scans · 960 px",
        "Sharper PDF scans · 1280 px",
        "Maximum PDF savings",
      ],
    );
    assert.ok(
      await page.locator(".scan-presets").evaluate((group) => {
        const [first, ...rest] = [...group.children].map((el) =>
          el.getBoundingClientRect(),
        );
        return rest.every((button, i) => {
          const previous =
            i === 0 ? first : group.children[i].getBoundingClientRect();
          return (
            button.top > previous.top || button.left - previous.right >= 10
          );
        });
      }),
    );
    await page
      .getByRole("button", { name: "Target file size", exact: true })
      .click();
    assert.equal(await mode.inputValue(), "target");
    assert.deepEqual(await sizes.getByRole("button").allTextContents(), [
      "20 KB",
      "50 KB",
      "100 KB",
      "200 KB",
      "500 KB",
      "1 MB",
    ]);
    assert.equal(await size.getAttribute("aria-pressed"), "false");
    await approximate.press("Enter");
    await size.press("Enter");
    assert.equal(await mode.inputValue(), "target");
    assert.equal(await size.getAttribute("aria-pressed"), "true");
    assert.equal(await approximate.getAttribute("aria-pressed"), "true");
    assert.ok(
      await size.evaluate((button) => button === document.activeElement),
    );
    await strict.press("Enter");
    assert.equal(await strict.getAttribute("aria-pressed"), "true");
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
    await page
      .getByRole("button", { name: "Edit shared settings" })
      .press("Enter");
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(await dialog.locator('[name="bytes"]').inputValue(), "20");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await approximate.press("Enter");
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
      "clean Quick defaults, keyboard focus, scan preset spacing, strict, approximate, custom and download",
      bytes,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
