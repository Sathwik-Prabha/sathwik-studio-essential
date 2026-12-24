import { launch, evidence, files } from "./browser.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { createHash } from "node:crypto";
const b = await launch();
const artifact = "Sathwik-Compressor.html";
const dir = evidence + "/offline-" + b.version().split(".")[0];
fs.mkdirSync(dir, { recursive: true });
const issues = [];
try {
  const p = await b.newPage({ offline: true });
  p.setDefaultTimeout(120000);
  p.on("pageerror", (e) => issues.push(e.message.slice(0, 250)));
  p.on("console", (e) => {
    if (e.type() === "error") issues.push(e.text().slice(0, 250));
  });
  p.context().on("request", (r) => {
    if (/^https?:/.test(r.url())) issues.push(r.url());
  });
  await p.goto(pathToFileURL(artifact).href);
  assert.equal(new URL(p.url()).protocol, "file:");
  assert.equal(await p.evaluate(() => navigator.onLine), false);
  await p.setInputFiles("[type=file]", files[0]);
  await p.waitForSelector(".ready");
  await p.evaluate(() => {
    const request = window.fetch;
    window.fetch = async (...args) => {
      const response = await request(...args);
      if (String(args[0]).startsWith("data:image/jpeg;")) {
        await new Promise(resolve => (window.releaseSample = resolve));
      }
      return response;
    };
  });
  await p.click(".sample");
  await p.waitForFunction(() => !!window.releaseSample);
  await p.click(".clear");
  await p.evaluate(() => window.releaseSample());
  await p.waitForTimeout(400);
  assert.equal(await p.locator(".job").count(), 0);
  console.log("PASS canceled offline sample ignores a delayed response");
  await p.reload();
  await p.click(".sample");
  await p.click(".primary");
  await p.waitForFunction(() => !document.querySelector(".stop"));
  console.log(await p.locator(".job").allTextContents());
  assert.equal(await p.locator(".done").count(), 2);
  await p.click(".clear");
  await p.setInputFiles("[type=file]", files);
  await p.click(".primary");
  await p.waitForFunction(() => !document.querySelector(".stop"));
  const jobs = await p.locator(".job").allTextContents();
  console.log(jobs);
  assert.equal(await p.locator(".done").count(), 4);
  await p.waitForTimeout(3500);
  await p.screenshot({ path: dir + "/results.png", fullPage: true });
  async function save(locator) {
    const [d] = await Promise.all([
      p.waitForEvent("download"),
      locator.click(),
    ]);
    const path = dir + "/" + d.suggestedFilename();
    await d.saveAs(path);
    return fs.readFileSync(path);
  }
  const individual = [];
  for (const link of await p.locator(".save").all())
    individual.push(await save(link));
  const buttons = await p.locator(".file-download").all();
  assert.equal(buttons.length, 4);
  for (const [i, button] of buttons.entries())
    assert.deepEqual(await save(button), individual[i]);
  const separate = [];
  const collect = (d) => separate.push(d);
  p.on("download", collect);
  await p.locator(".separate-all").press("Enter");
  for (let i = 0; i < 100 && separate.length < 4; i++)
    await p.waitForTimeout(100);
  p.off("download", collect);
  assert.equal(separate.length, 4);
  const names = new Set();
  for (const d of separate) {
    const name = d.suggestedFilename();
    assert.ok(!names.has(name) && !name.endsWith(".zip"));
    names.add(name);
    assert.deepEqual(
      fs.readFileSync(await d.path()),
      fs.readFileSync(dir + "/" + name),
    );
  }
  console.log("PASS Download All saved four byte-identical separate files");
  const zip = unzipSync(await save(p.locator(".zip-option")));
  assert.equal(Object.keys(zip).length, 4);
  const outputs = {};
  for (const [name, bytes] of Object.entries(zip)) {
    const i = Number(name.split("-")[0]) - 1;
    assert.ok(bytes.length > 0 && bytes.length < fs.statSync(files[i]).size);
    assert.ok(Buffer.from(bytes).equals(individual[i]));
    outputs[name] = bytes.length;
  }
  assert.deepEqual(issues, []);
  const report = {
    browser: b.version(),
    protocol: "file:",
    online: false,
    sha256: createHash("sha256")
      .update(fs.readFileSync(artifact))
      .digest("hex"),
    outputs,
    issues,
  };
  fs.writeFileSync(dir + "/report.json", JSON.stringify(report, null, 2));
  console.log(report);
} finally {
  console.log("errors", issues);
  await b.close();
}
