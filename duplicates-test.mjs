import { launch, files, url } from "./browser.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const browser = await launch();
try {
  for (const offline of [true, false]) {
    const p = await browser.newPage({ offline, reducedMotion: "reduce" });
    p.setDefaultTimeout(8000);
    await p.goto(offline ? pathToFileURL("Sathwik-Compressor.html").href : url);
    const input = p.locator("[type=file]");
    const count = async (n) => {
      await p.waitForFunction(
        (n) => document.querySelectorAll(".job.ready").length === n,
        n,
      );
      assert.equal(await p.locator(".job").count(), n);
    };
    const notice = async (n) => {
      await p
        .getByText(
          "Skipped " + n + " duplicate file" + (n === 1 ? "." : "s."),
          { exact: true },
        )
        .waitFor();
      await p.getByLabel("Dismiss", { exact: true }).click();
    };
    const addPair = () =>
      offline ? p.click(".sample") : input.setInputFiles(files.slice(0, 2));
    await addPair();
    await count(2);
    await addPair();
    await notice(2);
    await count(2);
    await input.setInputFiles(files[0]);
    await notice(1);
    await count(2);
    await p.click(".clear");
    const jpg = fs.readFileSync(files[0]);
    const file = (name, tail) => ({
      name,
      mimeType: "image/jpeg",
      buffer: Buffer.concat([jpg, Buffer.from([tail === 1 ? 10 : 32])]),
    });
    await input.setInputFiles([
      file("a.jpg", 1),
      file("copy.jpg", 1),
      file("a.jpg", 2),
    ]);
    await notice(1);
    await count(2);
    await p.evaluate(() => {
      const dt = new DataTransfer();
      const file = new File(["%PDF-invalid"], "bad.pdf");
      dt.items.add(file);
      dt.items.add(file);
      document
        .querySelector(".sky")
        .dispatchEvent(
          new DragEvent("drop", { bubbles: true, dataTransfer: dt }),
        );
    });
    await notice(1);
    assert.equal(await p.locator(".job").count(), 3);
    await p.click(".clear");
    await input.setInputFiles(
      Array.from({ length: 11 }, (_, i) => file(i + ".jpg", 1)),
    );
    await notice(10);
    await count(1);
    await p.locator('[aria-label^="Remove "]').first().click();
    await input.setInputFiles(file("0.jpg", 1));
    await count(1);
    await p.click(".primary");
    await p.waitForSelector(".done");
    await input.setInputFiles(file("renamed.jpg", 1));
    await notice(1);
    assert.equal(await p.locator(".done").count(), 1);
    await p.click(".clear");
    await input.setInputFiles(files[0]);
    await count(1);
    await p.evaluate(() => {
      const waiting = [];
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = async function () {
        if (this.size === 524288)
          await new Promise((resolve) => {
            waiting.push(resolve);
            if (waiting.length === 2)
              window.resumeRead = () => {
                Blob.prototype.arrayBuffer = read;
                waiting.forEach((r) => r());
              };
          });
        return read.call(this);
      };
    });
    await input.setInputFiles(files.slice(0, 2));
    await p.waitForFunction(() => !!window.resumeRead);
    await p.click(".clear");
    await p.evaluate(() => window.resumeRead());
    await p.waitForTimeout(250);
    assert.equal(await p.locator(".job").count(), 0);
    for (const timeOut of [false, true]) {
      await p.evaluate((timeOut) => {
        const read = Blob.prototype.arrayBuffer;
        const timer = window.setTimeout;
        const pending = [];
        Blob.prototype.arrayBuffer = function () {
          if (this.size !== 524288) return read.call(this);
          return new Promise((resolve) => {
            pending.push(() => resolve(read.call(this)));
            if (pending.length === 2) window.firstReadStalled = true;
          });
        };
        if (timeOut)
          window.setTimeout = (callback, ms, ...args) =>
            timer(callback, ms === 30_000 ? 500 : ms, ...args);
        window.finishStalledReads = () => {
          Blob.prototype.arrayBuffer = read;
          window.setTimeout = timer;
          window.firstReadStalled = false;
          for (const resolve of pending) resolve();
        };
      }, timeOut);
      await input.setInputFiles([file("incoming.jpg", 1), file("copy.jpg", 1)]);
      await p.waitForFunction(() => window.firstReadStalled);
      const cancel = p.getByRole("button", { name: "Cancel file check" });
      if (!timeOut) await cancel.click();
      await p
        .getByRole("alert")
        .getByText(
          timeOut
            ? "File check timed out. Try selecting the files again."
            : "File selection canceled.",
        )
        .waitFor();
      assert.equal(await p.locator(".choose").isEnabled(), true);
      await input.setInputFiles(files[0]);
      await count(1);
      await p.evaluate(() => window.finishStalledReads());
      await p.waitForTimeout(100);
      await count(1);
      assert.match(await p.locator(".job strong").innerText(), /Alpine.jpg/);
      await p.click(".clear");
    }
    console.log(
      "PASS",
      p.url(),
      "samples, picker, drop, duplicates, limits, clear, cancel and timeout during file checks, recovery from late reads",
    );
    await p.close();
  }
} finally {
  await browser.close();
}
