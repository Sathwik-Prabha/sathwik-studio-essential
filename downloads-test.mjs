import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { launch, files, url } from "./browser.mjs";

const browser = await launch();
try {
  const offline = process.env.PORTABLE !== "0";
  const p = await browser.newPage({ offline, reducedMotion: "reduce" });
  const errors = [],
    received = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("download", (d) => received.push(d));
  await p.goto(offline ? pathToFileURL("Sathwik-Compressor.html").href : url);
  // Nine distinct valid 1px PNGs are too small to save 100 bytes.
  const originals = await p.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const ctx = c.getContext("2d");
    return Array.from({ length: 9 }, (_, i) => {
      ctx.fillStyle = "rgb(" + i * 25 + ",0,0)";
      ctx.fillRect(0, 0, 1, 1);
      return c.toDataURL().split(",")[1];
    });
  });
  const small = originals.map((s, i) => ({
    name: "pixel-" + i + ".png",
    mimeType: "image/png",
    buffer: Buffer.from(s, "base64"),
  }));
  await p.setInputFiles("[type=file]", [
    {
      name: "image.jpg",
      mimeType: "image/jpeg",
      buffer: fs.readFileSync(files[0]),
    },
    ...small,
  ]);
  await p.click("aside .primary");
  await p.waitForSelector("aside.results");
  assert.equal(await p.locator(".same").count(), 9);
  const check = p.locator(".original-choice input");
  const all = p.locator(".separate-all");
  async function take(n) {
    for (let i = 0; i < 100 && received.length < n; i++)
      await p.waitForTimeout(100);
    assert.equal(received.length, n);
    const result = new Map();
    for (const d of received.splice(0))
      result.set(d.suggestedFilename(), fs.readFileSync(await d.path()));
    assert.equal(result.size, n);
    return result;
  }
  await p.click(".save");
  const expected = await take(1);
  await all.click();
  assert.deepEqual(await take(1), expected);
  await check.check();
  for (const f of small) expected.set(f.name, f.buffer);
  for (let i = 0; i < 2; i++) {
    await all.press("Enter");
    assert.deepEqual(await take(10), expected);
  }
  await p.click(".zip-option");
  const zip = unzipSync((await take(1)).get("Sathwik-compressed.zip"));
  const zipped = new Map(
    Object.entries(zip).map(([k, v]) => [
      k.replace(/^\d+-/, ""),
      Buffer.from(v),
    ]),
  );
  assert.deepEqual(zipped, expected);
  console.log(
    "PASS repeated ten-file downloads and ZIP, including nine exact originals",
  );
  // Create a burst and cancel the queued group within the same event turn.
  for (const cancel of [".original-choice input", ".clear"]) {
    await p.waitForTimeout(1400);
    await check.check();
    await p.evaluate((selector) => {
      document.querySelector(".save").click();
      document.querySelector(".separate-all").click();
      document.querySelector(selector).click();
    }, cancel);
    await p.waitForTimeout(1600);
    assert.ok((await take(1)).has("image-compressed.jpg"));
    console.log("PASS no stale downloads after", cancel);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
