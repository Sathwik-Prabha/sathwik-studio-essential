import { launch, files, url, evidence } from "./browser.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { unzipSync } from "fflate";
import { pathToFileURL } from "node:url";
const unchanged = process.env.PAIR_SKY || "tests/fixtures/tiny.png";
const normal = process.env.PAIR_MOON || files[0];
const original = fs.readFileSync(unchanged);
const browser = await launch();
fs.mkdirSync(evidence, { recursive: true });
try {
  const offline = process.env.PORTABLE === "1";
  const p = await browser.newPage({
    offline,
    viewport: { width: 326, height: 628 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(60000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(offline ? pathToFileURL("Sathwik-Compressor.html").href : url);
  const pick = async (list) => {
    await p.setInputFiles("input[type=file]", list);
    await p.waitForSelector(".ready");
    await p.click("aside .primary");
    await p.waitForSelector("aside.results");
  };
  async function get(sel, count = 1) {
    const ds = [],
      fn = (d) => ds.push(d);
    p.on("download", fn);
    await p.locator(sel).first().click();
    for (let i = 0; i < 200 && ds.length < count; i++)
      await p.waitForTimeout(100);
    p.off("download", fn);
    assert.equal(ds.length, count);
    return Promise.all(ds.map(async (d) => fs.readFileSync(await d.path())));
  }
  const same = (a, b) => assert.ok(a.equals(b), "bytes differ");
  await pick([unchanged, normal]);
  const check = p.locator(".original-choice input");
  const title = await p.innerText(".receipt h2");
  console.log(title, await p.innerText(".receipt"));
  assert.equal(title, "1 compressed · 1 unchanged");
  assert.match(await p.innerText(".same"), /No meaningful size reduction/);
  assert.equal(await check.isChecked(), false);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.screenshot({ path: evidence + "/mixed.png", fullPage: true });
  const [saved] = await get(".save");
  same((await get(".original-save"))[0], original);
  same((await get(".separate-all"))[0], saved);
  async function zip(expected) {
    const [z] = await get(".zip-option");
    const contents = Object.values(unzipSync(z));
    assert.equal(contents.length, expected.length);
    contents.forEach((bytes, i) => same(Buffer.from(bytes), expected[i]));
    console.log(
      "ZIP",
      contents.map((b) => b.length),
    );
  }
  await zip([saved]);
  await check.check();
  assert.equal(await p.locator(".file-download").count(), 2);
  const pair = await get(".separate-all", 2);
  assert.ok(
    pair.some((b) => original.equals(b)) && pair.some((b) => saved.equals(b)),
  );
  await zip([original, saved]);
  await p.setViewportSize({ width: 1280, height: 850 });
  await p.screenshot({ path: evidence + "/included.png", fullPage: true });
  await p.click(".stronger");
  await p.waitForSelector("aside.results");
  same((await get(".done .save >> nth=-1"))[0], saved);
  if (process.env.PAIR_SKY) {
    assert.equal(await p.locator(".done").count(), 2);
    const [sky] = await get(".done .save");
    console.log("Strong", sky.length, "untouched", saved.length);
    assert.ok(sky.length < original.length);
    assert.match(await p.locator(".job").first().innerText(), /45%/);
    assert.match(await p.locator(".job").last().innerText(), /75%/);
  } else {
    assert.equal(await check.isChecked(), false);
    assert.equal(await p.locator(".stronger").count(), 0);
  }
  await p.click(".clear");
  await pick(["tests/fixtures/tiny.png"]);
  assert.equal(await p.locator(".save").count(), 0);
  same(
    (await get("aside .primary"))[0],
    fs.readFileSync("tests/fixtures/tiny.png"),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS original opt-in, separate files, ZIP, stronger retry, single unchanged",
  );
} finally {
  await browser.close();
}
