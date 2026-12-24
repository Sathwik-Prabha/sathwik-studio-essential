import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { PDFDocument, PDFName } from "pdf-lib";
import { launch, url } from "./browser.mjs";

const source = process.env.PDF_SCAN_INPUT;
assert.ok(source, "Set PDF_SCAN_INPUT to an unsigned scanned PDF");
const offline = process.env.PORTABLE === "1";
const browser = await launch();
try {
  const mobile = process.env.PDF_SCAN_MOBILE === "1";
  const page = await browser.newPage({
    offline,
    reducedMotion: "reduce",
    hasTouch: mobile,
    viewport: mobile
      ? { width: 326, height: 628 }
      : { width: 1280, height: 900 },
  });
  const issues = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("request", (r) => {
    if (
      /^https?:/.test(r.url()) &&
      (offline ||
        r.method() !== "GET" ||
        new URL(r.url()).origin !== new URL(url).origin)
    )
      issues.push(r.method() + " " + r.url());
  });
  await page.goto(
    offline ? pathToFileURL("Sathwik-Compressor.html").href : url,
  );
  const original = fs.readFileSync(source);
  await page.locator('input[type="file"]').setInputFiles(source);
  const shortcut =
    process.env.PDF_SCAN_SHORTCUT ??
    (process.env.PDF_SCAN_COMPACT === "1" ? "960" : undefined);
  const scanButtons = {
    960: "Compact PDF scans · 960 px",
    1280: "Sharper PDF scans · 1280 px",
  };
  if (shortcut) assert.ok(Object.hasOwn(scanButtons, shortcut));
  const quick = process.env.PDF_SCAN_QUICK;
  const verifyEstimate = process.env.PDF_SCAN_ESTIMATE === "1";
  const cap = shortcut ? shortcut : quick ? "1280" : process.env.PDF_SCAN_CAP;
  const sizeLabel = page
    .locator("aside .sizePair strong")
    .filter({ hasText: "Compress this PDF to see its exact download size." });
  await page.waitForSelector(".job.ready");
  assert.equal(await page.locator(".mode").inputValue(), "quick");
  let estimatedRange;
  if (verifyEstimate) {
    const estimate = page.locator("aside [data-estimate-low]");
    await estimate.waitFor({ timeout: 35_000 });
    estimatedRange = {
      low: Number(await estimate.getAttribute("data-estimate-low")),
      high: Number(await estimate.getAttribute("data-estimate-high")),
    };
    assert.ok(estimatedRange.low < estimatedRange.high);
    const estimateBox = await estimate.boundingBox();
    for (const name of [scanButtons[960], "Target file size"]) {
      const suggestion = page.getByRole("button", { name, exact: true });
      assert.ok((await suggestion.boundingBox()).y > estimateBox.y);
    }
    if (process.env.PDF_SCAN_PREVIEW)
      await page
        .locator("aside")
        .screenshot({ path: process.env.PDF_SCAN_PREVIEW });
    console.log("Estimated", await estimate.innerText(), estimatedRange);
  }
  if (quick) {
    const modes = [
      "Readable PDF scans",
      ...Object.values(scanButtons),
      "Maximum PDF savings",
    ];
    for (const mode of modes)
      await page.getByRole("button", { name: mode, exact: true }).waitFor();
    const beforeSlider = await page.locator("#quality").boundingBox();
    const shortcut = await page
      .getByRole("button", { name: modes[0], exact: true })
      .boundingBox();
    assert.ok(shortcut.y < beforeSlider.y);
    if (quick === "strong")
      await page.getByRole("button", { name: "Strong", exact: true }).click();
  } else if (shortcut) {
    const preset = page.getByRole("button", {
      name: scanButtons[shortcut],
      exact: true,
    });
    if (mobile) await preset.tap();
    else await preset.press("Enter");
    await page
      .getByRole("heading", { name: "PDF scans · " + shortcut + " px" })
      .waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await sizeLabel.waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  } else {
    await page.getByRole("button", { name: "Readable PDF scans" }).click();
    const dialog = page.getByRole("dialog");
    if (cap) await dialog.locator('select[name="pdfMax"]').selectOption(cap);
    await dialog.getByRole("button", { name: "Apply settings" }).click();
  }
  await page
    .getByRole("button", { name: "Compress files", exact: true })
    .click();
  await page.waitForSelector("aside.results", { timeout: 185_000 });
  const status = await page.locator(".job").innerText();
  console.log(status);
  assert.equal(await page.locator(".job.done").count(), 1, status);
  if (quick) {
    assert.equal(
      /scan detected/.test(status),
      process.env.PDF_SCAN_EXPECTED !== undefined,
      status,
    );
    if (process.env.PDF_SCAN_EXPECTED) assert.match(status, /Q45/);
  }
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("aside .primary").click(),
  ]);
  const output = fs.readFileSync(await download.path());
  if (estimatedRange) {
    assert.ok(
      output.length >= estimatedRange.low &&
        output.length <= estimatedRange.high,
      JSON.stringify({ ...estimatedRange, actual: output.length }),
    );
    assert.equal(await page.locator("aside [data-estimate-low]").count(), 0);
    assert.equal(
      await page.getByText("Actual download size", { exact: true }).count(),
      1,
    );
  }
  const before = await PDFDocument.load(original);
  const after = await PDFDocument.load(output);
  assert.deepEqual(
    after.getPages().map((p) => p.getSize()),
    before.getPages().map((p) => p.getSize()),
  );
  if (process.env.PDF_SCAN_EXPECTED) {
    const count = Number(process.env.PDF_SCAN_EXPECTED);
    assert.match(status, new RegExp("\\b" + count + " JPEG\\(s\\) optimized"));
    const limit = Number(cap ?? 1680);
    const pages = after.getPages();
    assert.equal(pages.length, count);
    for (const sheet of pages) {
      const images = sheet.node.Resources().lookup(PDFName.of("XObject"));
      const sizes = images
        .entries()
        .map(([key]) => images.lookup(key))
        .filter(
          (object) =>
            String(object.dict?.get(PDFName.of("Subtype"))) === "/Image",
        )
        .map((object) =>
          Math.max(
            ...["Width", "Height"].map((key) =>
              Number(String(object.dict.lookup(PDFName.of(key)))),
            ),
          ),
        );
      assert.equal(Math.max(...sizes), limit);
    }
  }
  assert.ok(output.length < original.length);
  assert.deepEqual(issues, []);
  if (process.env.PDF_SCAN_OUTPUT)
    fs.writeFileSync(process.env.PDF_SCAN_OUTPUT, output);
  console.log("PASS", browser.version(), original.length, "→", output.length);
} finally {
  await browser.close();
}
