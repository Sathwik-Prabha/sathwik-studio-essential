import { launch, url, files } from "./browser.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
const b = await launch(),
  errors = [];
try {
  const p = await b.newPage({ reducedMotion: "reduce" });
  p.setDefaultTimeout(25000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.context().on("request", (r) => {
    if (
      /^https?:/.test(r.url()) &&
      (!r.url().startsWith(url) || r.method() !== "GET")
    )
      errors.push(r.url());
  });
  await p.goto(url);
  const click = (s) => p.click(s),
    input = (files) => p.setInputFiles("[type=file]", files),
    clear = () => click(".clear"),
    run = () => click(".primary"),
    wait = (s) => p.waitForSelector(s),
    state = (s) => wait('[data-outcome="' + s + '"]'),
    retry = () => click("[aria-label^=Retry]");
  const count = async (s, n) => assert.equal(await p.locator(s).count(), n);
  await input(files[0]);
  await wait(".ready");
  await p.evaluate(() => {
    const request = window.fetch;
    window.fetch = async (...args) => {
      if (!String(args[0]).endsWith("Alpine.jpg")) return request(...args);
      const response = await request(args[0]);
      await new Promise((r) => (window.release = r));
      return response;
    };
  });
  await click(".sample");
  await p.waitForFunction(() => !!window.release);
  await clear();
  await p.evaluate(() => window.release());
  await p.waitForTimeout(400);
  await count(".job", 0);
  console.log(
    "PASS delayed sample response ignored even when abort is ignored",
  );
  await p.reload();
  const buffer = (name, buffer) => ({
    name,
    buffer: Buffer.from(buffer),
    mimeType: "application/octet-stream",
  });
  await input([
    buffer("valid.jpg", fs.readFileSync(files[0])),
    buffer("broken.pdf", "%PDF-broken"),
  ]);
  await run();
  await state("partial");
  await count(".done", 1);
  await count(".error", 1);
  assert.match(await p.innerText(".prompt"), /Partially/);
  const [d] = await Promise.all([p.waitForEvent("download"), run()]);
  assert.ok(fs.statSync(await d.path()).size > 0);
  await count(".fly", 0);
  await click("[aria-label^=Compare]");
  await p.focus(".compare input");
  await p.keyboard.press("ArrowRight");
  assert.equal(await p.inputValue(".compare input"), "51");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("dialog").isVisible(), false);
  await clear();
  await input("tests/fixtures/tiny.png");
  await run();
  await state("unchanged");
  await count(".save", 0);
  await clear();
  await input([
    buffer("bad.png", [137, 80, 78, 71, 13, 10, 26, 10]),
    buffer("empty.jpg", []),
  ]);
  await state("failure");
  await count(".error", 2);
  await clear();
  console.log(
    "PASS partial downloads, unchanged, invalid inputs, reduced motion, keyboard",
  );
  await p.evaluate(() => {
    window.originals = { Worker, setTimeout };
    window.stale = [];
  });
  const restore = () =>
    p.evaluate(() => Object.assign(window, window.originals) && true);
  try {
    await p.evaluate(() => {
      window.Worker = class {
        constructor() {
          throw Error("simulated startup failure");
        }
      };
    });
    await input(files[1]);
    await run();
    await state("failure");
    assert.match(await p.innerText(".status"), /Worker unavailable/);
  } finally {
    await restore();
  }
  await retry();
  try {
    await p.evaluate(() => {
      const { setTimeout: later } = window.originals;
      window.Worker = class {
        terminate() {}
        postMessage() {
          window.stale.push(this.onmessage);
        }
      };
      // Capture exactly one operation's real deadline, then restore the timer immediately.
      window.setTimeout = (fn, ms, ...args) => {
        if (ms === 180000) {
          window.deadline = fn;
          window.setTimeout = later;
        }
        return later(fn, ms, ...args);
      };
    });
    await run();
    await p.waitForFunction(
      () => window.stale.length === 1 && !!window.deadline,
    );
    await p.evaluate(() => {
      window.deadline();
      delete window.deadline;
    });
    await state("failure");
    assert.match(await p.innerText(".status"), /timed out/);
  } finally {
    await restore();
  }
  assert.ok(
    await p.evaluate(
      () => Worker === originals.Worker && setTimeout === originals.setTimeout,
    ),
  );
  await retry();
  try {
    // Observe the actual delay with a forwarding spy. Never shorten the real retry.
    await p.evaluate(() => {
      const later = window.originals.setTimeout;
      window.delays = [];
      window.setTimeout = (fn, ms, ...args) => {
        window.delays.push(ms);
        return later(fn, ms, ...args);
      };
    });
    await run();
    await state("complete");
    assert.ok(await p.evaluate(() => window.delays.includes(180000)));
    console.log("PASS real PDF retry with 180000 ms deadline");
  } finally {
    await restore();
  }
  await p.evaluate(() =>
    window.stale.forEach((f) => f({ data: { error: "late failure" } })),
  );
  await count(".done", 1);
  await clear();
  await p.evaluate(() =>
    window.stale.forEach((f) => f({ data: { error: "late failure" } })),
  );
  await count(".job", 0);
  console.log(
    "PASS synchronous worker failure, simulated deadline, retry and stale callbacks",
  );
  await p.reload();
  await input(files[2]);
  for (let i = 0; i < 10; i++) {
    await run();
    await wait(".running");
    await run();
    await state("cancellation");
    await retry();
    await wait(".ready");
  }
  await run();
  await state("complete");
  await clear();
  console.log("PASS ten cancel/retry cycles and subsequent encode");
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await p.reload();
  await input(files[0]);
  await wait(".ready");
  try {
    await p.evaluate(() => {
      window.realRAF = window.requestAnimationFrame;
      window.requestAnimationFrame = () => 0;
      document.querySelector(".primary").click();
    });
    await p.waitForFunction(
      () => !!document.querySelector(".done .save"),
      null,
      {
        polling: 100,
        timeout: 15000,
      },
    );
    const [noFrames] = await Promise.all([
      p.waitForEvent("download"),
      p.evaluate(() => document.querySelector(".done .save").click()),
    ]);
    const size = fs.statSync(await noFrames.path()).size;
    assert.ok(size > 0 && size < fs.statSync(files[0]).size);
    await p.evaluate(() => document.querySelector(".clear").click());
  } finally {
    await p.evaluate(() => {
      window.requestAnimationFrame = window.realRAF;
    });
  }
  await count(".job,.fly", 0);
  console.log(
    "PASS encode, download availability and removal with animation callbacks suppressed",
  );
  await p.reload();
  await p.emulateMedia({ reducedMotion: "reduce" });
  async function padded(sizes) {
    await p.evaluate(async (sizes) => {
      const src = await (await fetch("/Alpine.jpg")).blob();
      const t = new DataTransfer();
      for (const [i, size] of sizes.entries())
        t.items.add(
          new File([src, new Uint8Array(size - src.size - i), " ".repeat(i)], i + ".jpg", {
            type: "image/jpeg",
          }),
        );
      const el = document.querySelector("[type=file]");
      el.files = t.files;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, sizes);
  }
  await padded([50000001]);
  await state("failure");
  await clear();
  await padded([50000000, 50000000, 1500000]);
  await wait(".alert");
  await count(".job", 0);
  for (const sizes of [[50000000, 50000000], Array(10).fill(10000000)]) {
    await padded(sizes);
    await run();
    await state("complete");
    await count(".done", sizes.length);
    await clear();
  }
  console.log(
    "PASS 50 MB each, 100 MB aggregate, ten-file maximum, over-limit rejection",
  );
  for (const [w, h, type, valid] of [
    [12000, 2000, "jpeg", true],
    [6000, 2000, "png", true],
    [12001, 5, "jpeg", false],
    [6001, 2000, "png", false],
    [6001, 4000, "jpeg", false],
  ]) {
    await p.evaluate(
      async ([w, h, type]) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#576989";
        ctx.fillRect(0, 0, w, h);
        const blob = await new Promise((r) => c.toBlob(r, "image/" + type));
        const t = new DataTransfer();
        t.items.add(new File([blob], "test." + type, { type: blob.type }));
        const el = document.querySelector("[type=file]");
        el.files = t.files;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      [w, h, type],
    );
    if (valid) {
      await run();
      await p.waitForFunction(() => !!document.querySelector(".same,.done"));
    } else await state("failure");
    await clear();
    console.log("PASS", w, h, type, valid ? "encoded" : "rejected");
  }
  assert.deepEqual(errors, []);
  console.log("PASS no page errors or nonlocal HTTP requests");
} finally {
  await b.close();
}
