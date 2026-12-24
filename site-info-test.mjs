import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { launch, url, evidence } from "./browser.mjs";

const target = process.env.PORTABLE === "1" ? pathToFileURL("Sathwik-Compressor.html").href : url;
const entries = [
  ["privacy", "Privacy"],
  ["terms", "Terms of Use"],
  ["limits", "Supported Files & Limits"],
  ["support", "Support"],
];
fs.mkdirSync(evidence, { recursive: true });
const browser = await launch();
try {
  for (const mobile of [false, true]) {
    const p = await browser.newPage({
      viewport: mobile ? { width: 326, height: 628 } : { width: 1280, height: 900 },
      hasTouch: mobile,
      reducedMotion: "reduce",
      offline: process.env.PORTABLE === "1",
    });
    const errors = [];
    p.on("pageerror", error => errors.push(error.message));
    p.on("console", entry => {
      if (entry.type() === "error") errors.push(entry.text());
    });
    await p.goto(target);
    await p.getByRole("button", { name: "Try sample files" }).click();
    await p.waitForFunction(() => document.querySelectorAll(".job.ready").length === 2);
    for (const [id, title] of entries) {
      const nav = p.getByRole("navigation", { name: "Site information" });
      const link = nav.getByRole("link", { name: title, exact: true });
      if (mobile) await link.tap();
      else await link.press("Enter");
      await p.waitForURL(location => location.hash === "#" + id);
      const heading = p.getByRole("heading", { name: title, exact: true });
      await heading.waitFor();
      assert.equal(await heading.evaluate(el => el === document.activeElement), true);
      assert.equal(await p.getByRole("heading", { name: "File compressor" }).count(), 0);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    const os = mobile ? "mobile" : "desktop";
    await p.screenshot({ path: evidence + "/" + os + "-support.png", fullPage: true });
    await p.goBack();
    await p.getByRole("heading", { name: "Supported Files & Limits" }).waitFor();
    await p.getByRole("link", { name: "Back to the compressor" }).click();
    assert.equal(await p.locator(".job.ready").count(), 2);
    await p.screenshot({ path: evidence + "/" + os + "-footer.png", fullPage: true });
    await p.click("aside .primary");
    await p.waitForFunction(() => document.querySelectorAll(".job.done").length === 2);
    const [download] = await Promise.all([
      p.waitForEvent("download"),
      p.locator(".file-download").first().click(),
    ]);
    assert.ok(fs.statSync(await download.path()).size > 0);
    await p.goto(new URL("#privacy", target).href);
    await p.getByRole("heading", { name: "Privacy", exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS", os, "navigation, focus, direct link, retained queue, compression and download");
    await p.close();
  }
} finally {
  await browser.close();
}
