import { launch, files, url, evidence } from "./browser.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
const b = await launch();
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  await p.addInitScript({ path: "node_modules/axe-core/axe.min.js" });
  await p.goto(url);
  await p.setInputFiles("[type=file]", files[0]);
  await p.waitForSelector(".ready");
  await p.selectOption(".mode", "target");
  await p.getByRole("button", { name: "Edit shared settings" }).click();
  await p.waitForSelector(".editor");
  const editor = p.getByRole("dialog", { name: "Shared settings" });
  for (const n of [20, 50, 100, 200, 500, 1000]) {
    await editor
      .getByRole("button", {
        name: n === 1000 ? "1 MB" : n + " KB",
        exact: true,
      })
      .click();
    assert.equal(+(await p.inputValue("[name=bytes]")), n === 1000 ? 1 : n);
  }
  const violations = await p.evaluate(async () =>
    (await axe.run(document.querySelector("dialog"))).violations.map((x) => [
      x.id,
      x.nodes.map((n) => n.target),
    ]),
  );
  console.log("axe", violations);
  for (const bytes of [193954, 193953]) {
    await p.locator(".editor select:not([name])").selectOption("1000000");
    await p.fill("[name=bytes]", String(bytes / 1e6));
    await p.click(".editor .primary");
    await p.click("aside .primary");
    await p.waitForSelector(".job.done,.job.error");
    console.log(bytes, await p.innerText(".job"));
    if (bytes === 193954) {
      const [d] = await Promise.all([
        p.waitForEvent("download"),
        p.click(".save"),
      ]);
      assert.equal(fs.statSync(await d.path()).size, bytes);
      await p.click("[aria-label^=Retry]");
      await p.click(".overview button");
    } else {
      assert.equal(await p.locator(".save").count(), 0);
      assert.match(await p.innerText(".job"), /Target missed/);
    }
  }
  await p.click("[aria-label^=Retry]");
  await p.click(".overview button");
  await p.selectOption("[name=policy]", "approx");
  await p.click(".editor .primary");
  await p.click("aside .primary");
  await p.waitForSelector(".job.done");
  console.log(await p.innerText(".job"));
  assert.match(await p.innerText(".job"), /Target missed/);
  assert.equal(await p.locator(".save").count(), 1);
  assert.deepEqual(violations, []);
  console.log("PASS exact byte limit and one byte under");
} finally {
  await b.close();
}
