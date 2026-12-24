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
  const compact = process.env.PDF_SCAN_COMPACT === "1";
  const quick = process.env.PDF_SCAN_QUICK;
  const cap = compact
    ? "960"
    : quick === "strong"
      ? "1280"
      : process.env.PDF_SCAN_CAP;
  const sizeLabel = page
    .locator("aside .sizePair strong")
    .filter({ hasText: "Final size after compression" });
  await sizeLabel.waitFor();
  if (quick) {
    const modes = [
      "Readable PDF scans",
      "Compact PDF scans · 960 px",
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
  } else if (compact) {
    const preset = page.getByRole("button", {
      name: "Compact PDF scans · 960 px",
      exact: true,
    });
    if (mobile) await preset.tap();
    else await preset.press("Enter");
    await page.getByRole("heading", { name: "PDF scans · 960 px" }).waitFor();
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
    if (process.env.PDF_SCAN_EXPECTED)
      assert.match(status, quick === "strong" ? /Q45/ : /Q55/);
  }
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("aside .primary").click(),
  ]);
  const output = fs.readFileSync(await download.path());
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
