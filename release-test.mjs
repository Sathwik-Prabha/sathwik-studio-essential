import { launch, files, evidence, url } from "./browser.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await launch();
fs.mkdirSync(evidence, { recursive: true });
try {
  const p = await browser.newPage({
    reducedMotion: "reduce",
    hasTouch: true,
    viewport: { width: 320, height: 568 },
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript({ path: "node_modules/axe-core/axe.min.js" });
  await p.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.startsWith("webgl")
        ? null
        : original.call(this, type, ...args);
    };
  });
  // Serve the production tree below a project path on loopback.
  const nested = new URL("essential/", url).href;
  await p.route("**/*", async (r) => {
    const u = r.request().url();
    if (!u.startsWith(nested)) {
      errors.push(u);
      return r.abort();
    }
    const res = await r.fetch({ url: url + u.slice(nested.length) });
    await r.fulfill({ response: res });
  });
  await p.goto(nested);
  await p.waitForSelector(".still-terrace");
  const check = async (name) => {
    const overflow = await p.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    assert.ok(overflow <= 0, name + " overflow " + overflow);
    const issues = await p.evaluate(async () =>
      (await window.axe.run()).violations.map((v) => [
        v.id,
        v.impact,
        v.nodes.map((n) => n.target),
      ]),
    );
    console.log(name, JSON.stringify(issues));
    await p.screenshot({
      path: evidence + "/" + name + ".png",
      fullPage: true,
    });
    return issues;
  };
  const issues = await check("narrow");
  await p.tap('[aria-label="Dark mode"]');
  await p.setInputFiles("[type=file]", files.slice(0, 2));
  await p.waitForSelector(".ready");
  await p.selectOption(".mode", "advanced");
  await p.waitForSelector("dialog[open]");
  issues.push(...(await check("settings")));
  await p.keyboard.press("Escape");
  await p.tap("aside .primary");
  await p.waitForSelector(".file-download");
  assert.equal(await p.locator(".file-download").count(), 2);
  // Simulate a browser silently declining subsequent automatic downloads.
  await p.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click;
    window.attempted = [];
    HTMLAnchorElement.prototype.click = function () {
      window.attempted.push(this.download);
      if (window.attempted.length === 1) click.call(this);
    };
    window.restoreClicks = () => {
      HTMLAnchorElement.prototype.click = click;
    };
  });
  const [allowed] = await Promise.all([
    p.waitForEvent("download"),
    p.tap(".separate-all"),
  ]);
  const attempted = await p.evaluate(() => {
    window.restoreClicks();
    return window.attempted;
  });
  assert.equal(attempted.length, 2);
  assert.equal(allowed.suggestedFilename(), attempted[0]);
  assert.ok(attempted.every((n) => !n.endsWith(".zip")));
  assert.ok(await p.locator(".zip-option").isEnabled());
  const [missing] = await Promise.all([
    p.waitForEvent("download"),
    p.locator(".file-download").last().tap(),
  ]);
  assert.equal(missing.suggestedFilename(), attempted[1]);
  console.log("PASS simulated download restriction and manual recovery");
  const first = p.locator(".file-download").first();
  await first.focus();
  const [single] = await Promise.all([
    p.waitForEvent("download"),
    p.keyboard.press("Enter"),
  ]);
  assert.match(single.suggestedFilename(), /\.jpg$/i);
  assert.equal(await p.locator(".zip-status").count(), 0);
  issues.push(...(await check("dark-result")));
  await p.click(".clear");
  const input = p.locator("[type=file]");
  const bytes = fs.readFileSync(files[0]),
    copy = Buffer.from(bytes);
  copy[copy.length - 5] ^= 1;
  await input.setInputFiles(files[0]);
  await p.waitForSelector(".ready");
  await p.evaluate((length) => {
    const read = Blob.prototype.arrayBuffer;
    const pending = [];
    window.release = () => pending.splice(0).forEach((f) => f());
    Blob.prototype.arrayBuffer = async function () {
      if (this.size === length)
        await new Promise((r) => {
          pending.push(r);
          window.waiting = pending.length;
        });
      return read.call(this);
    };
  }, bytes.length % 524288);
  await input.setInputFiles({
    name: "revision.jpg",
    mimeType: "image/jpeg",
    buffer: copy,
  });
  await p.waitForFunction(() => window.waiting === 2);
  await p.click(".clear");
  await p.evaluate(() => window.release());
  await p.waitForTimeout(200);
  assert.equal(await p.locator(".job").count(), 0);
  console.log("PASS clear at final comparison chunk");
  await p.setViewportSize({ width: 812, height: 375 });
  await input.setInputFiles(files[2]);
  await p.waitForSelector(".ready");
  await p.selectOption(".mode", "advanced");
  const exact = p.getByText("Lossless PNG · keep original pixels");
  await exact.click();
  await p.click(".editor .primary");
  await p.click("aside .primary");
  await p.waitForSelector(".done,.same,.error");
  console.log(await p.innerText(".job"));
  const [d] = await Promise.all([p.waitForEvent("download"), p.click(".save")]);
  const pixels = async (data) =>
    p.evaluate(async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))], {
          type: "image/png",
        }),
      );
      const c = document.createElement("canvas");
      c.width = bitmap.width;
      c.height = bitmap.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return [
        c.width,
        c.height,
        Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              ctx.getImageData(0, 0, c.width, c.height).data,
            ),
          ),
        ),
      ];
    }, data.toString("base64"));
  assert.deepEqual(
    await pixels(fs.readFileSync(await d.path())),
    await pixels(fs.readFileSync(files[2])),
  );
  console.log(
    "PASS exact PNG decoded RGBA, no WebGL, project path, touch and keyboard",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(
    issues.filter(([, impact]) => ["critical", "serious"].includes(impact)),
    [],
  );
} finally {
  await browser.close();
}
