import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { launch, files, url } from "./browser.mjs";

const offline = process.env.PORTABLE === "1";
const target = offline ? pathToFileURL("Sathwik-Compressor.html").href : url;
const browser = await launch();
try {
  for (const mobile of [false, true]) {
    const viewport = mobile
      ? { width: 326, height: 440 }
      : { width: 1280, height: 510 };
    const context = await browser.newContext({
      viewport,
      hasTouch: mobile,
      offline,
      reducedMotion: "reduce",
    });
    const p = await context.newPage();
    p.setDefaultTimeout(12000);
    await p.goto(target);
    await p.locator('input[type="file"]').setInputFiles(files);
    await p.waitForFunction(
      () => document.querySelectorAll(".job.ready").length === 4,
    );
    const trigger = p.getByRole("button", {
      name: "File settings for Field notes.pdf",
    });
    await trigger.scrollIntoViewIfNeeded();
    const before = await p.evaluate(() => ({
      scroll: scrollY,
      width: document.documentElement.clientWidth,
    }));
    assert.ok(before.scroll > 0);
    await trigger.click();
    const dialog = p.getByRole("dialog", { name: "File settings" });
    await dialog.waitFor();
    const geometry = await dialog.boundingBox();
    const backdrop = { x: geometry.x / 2, y: viewport.height / 2 };
    let cdp;
    const swipe = async (x, y) => {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      for (let shift = 20; shift <= 120; shift += 20)
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y - shift }],
        });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    if (mobile) {
      cdp = await context.newCDPSession(p);
      await swipe(backdrop.x, backdrop.y);
    } else {
      await p.mouse.move(backdrop.x, backdrop.y);
      await p.mouse.wheel(0, 450);
    }
    await p.waitForTimeout(250);
    assert.deepEqual(
      await p.evaluate(() => ({
        scroll: scrollY,
        width: document.documentElement.clientWidth,
      })),
      before,
      "scrolling the backdrop must keep the page fixed",
    );

    const inside = {
      x: geometry.x + geometry.width / 2,
      y: geometry.y + geometry.height * 0.75,
    };
    if (mobile) await swipe(inside.x, inside.y);
    else {
      await p.mouse.move(inside.x, inside.y);
      await p.mouse.wheel(0, 600);
    }
    await p.waitForFunction(
      () => document.querySelector("dialog").scrollTop > 0,
    );
    assert.equal(await p.evaluate(() => scrollY), before.scroll);
    const apply = dialog.getByRole("button", { name: "Apply settings" });
    await apply.scrollIntoViewIfNeeded();
    await apply.click();
    await dialog.waitFor({ state: "hidden" });
    const restored = await p.evaluate((previous) => {
      const root = document.scrollingElement;
      return [
        scrollY,
        Math.min(previous, root.scrollHeight - root.clientHeight),
      ];
    }, before.scroll);
    assert.equal(restored[0], restored[1]);
    assert.ok(await trigger.evaluate((el) => el === document.activeElement));
    await p.mouse.move(backdrop.x, backdrop.y);
    await p.mouse.wheel(0, -250);
    await p.waitForFunction((previous) => scrollY < previous, restored[0]);
    console.log(
      "PASS",
      browser.version(),
      mobile ? "touch/mobile" : "wheel/desktop",
      "background locked, dialog scrolls, apply and focus restoration, page scroll resumes",
    );
    await context.close();
  }
} finally {
  await browser.close();
}
