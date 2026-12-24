import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { PDFDocument } from "pdf-lib";
import { launch, files, url, evidence } from "./browser.mjs";

const offline = process.env.PORTABLE === "1";
const privateFile = process.env.PDF_BENCHMARK_FILE;
const source = privateFile || files[1];
const browser = await launch();
try {
  const page = await browser.newPage({ offline, reducedMotion: "reduce" });
  page.setDefaultTimeout(40_000);
  const issues = [],
    requests = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") issues.push(message.text());
  });
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()))
      requests.push([request.url(), request.method()]);
  });
  const home = offline ? pathToFileURL("Sathwik-Compressor.html").href : url;
  const original = fs.readFileSync(source);
  const run = async (maximum, originalResolution = false) => {
    await page.goto(home);
    await page.locator('input[type="file"]').setInputFiles(source);
    await page.waitForSelector(".job.ready");
    if (maximum || originalResolution) {
      if (maximum)
        await page.getByRole("button", { name: "Maximum PDF savings" }).click();
      else await page.locator(".mode").selectOption("advanced");
      const dialog = page.getByRole("dialog");
      if (!maximum)
        await dialog
          .getByRole("button", { name: "Small file", exact: true })
          .click();
      if (originalResolution)
        await dialog.locator('select[name="pdfMax"]').selectOption("0");
      await dialog.getByRole("button", { name: "Apply settings" }).click();
    }
    await page.locator("aside .primary").click();
    await page.waitForSelector("aside.results");
    const row = await page.locator(".job").innerText();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("aside .primary").click(),
    ]);
    const bytes = fs.readFileSync(await download.path());
    assert.ok(bytes.length < original.length, row);
    assert.equal(
      (await PDFDocument.load(bytes)).getPageCount(),
      (await PDFDocument.load(original)).getPageCount(),
    );
    console.log(row);
    return { bytes, row };
  };
  const balanced = await run(false);
  assert.equal(
    requests.some(([address]) => address.endsWith("/pdf-font-subset.wasm")),
    false,
  );
  const strong = await run(true);
  if (privateFile) {
    assert.match(strong.row, /[1-9]\d* font\(s\) subset/);
    assert.ok(
      strong.bytes.length <= Number(process.env.PDF_BENCHMARK_MAX ?? 450000),
      strong.bytes.length,
    );
    fs.mkdirSync(evidence, { recursive: true });
    fs.writeFileSync(evidence + "/maximum-savings.pdf", strong.bytes);
    fs.writeFileSync(
      evidence + "/original-resolution-control.pdf",
      (await run(false, true)).bytes,
    );
    fs.writeFileSync(
      evidence + "/original-resolution-subset.pdf",
      (await run(true, true)).bytes,
    );
  }
  assert.deepEqual(issues, []);
  assert.ok(
    requests.every(
      ([address, method]) =>
        !offline &&
        address.startsWith(new URL(url).origin + "/") &&
        method === "GET",
    ),
  );
  console.log(
    "PASS",
    browser.version(),
    offline ? "offline file" : "hosted",
    "input",
    original.length,
    "Balanced",
    balanced.bytes.length,
    "Maximum savings",
    strong.bytes.length,
  );
} finally {
  await browser.close();
}
