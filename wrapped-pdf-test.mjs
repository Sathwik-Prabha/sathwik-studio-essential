import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName, PDFNull, PDFRawStream } from "pdf-lib";
import { launch, files } from "./browser.mjs";

const name = PDFName.of;
async function fixture(kind) {
  const doc = await PDFDocument.load(fs.readFileSync(files[1]));
  const [ref, stream] = doc.context
    .enumerateIndirectObjects()
    .find(
      ([, object]) =>
        object instanceof PDFRawStream &&
        String(object.dict.get(name("Subtype"))) === "/Image",
    );
  const data = deflateSync(stream.contents);
  if (kind === "damaged") data[data.length - 1] ^= 1;
  stream.dict.set(
    name("Filter"),
    doc.context.obj(["FlateDecode", "DCTDecode"]),
  );
  stream.dict.set(
    name("DecodeParms"),
    doc.context.obj([
      PDFNull,
      kind === "transform" ? { ColorTransform: 0 } : { Quality: 60 },
    ]),
  );
  doc.context.assign(ref, PDFRawStream.of(stream.dict, data));
  return {
    name: kind + ".pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await doc.save()),
  };
}

const browser = await launch();
try {
  const page = await browser.newPage({
    offline: true,
    reducedMotion: "reduce",
  });
  for (const kind of ["valid", "damaged", "transform"]) {
    await page.goto(pathToFileURL("Sathwik-Compressor.html").href);
    await page.locator('input[type="file"]').setInputFiles(await fixture(kind));
    await page
      .getByRole("button", { name: "Compact PDF scans · 960 px", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Compress files", exact: true })
      .click();
    await page.waitForSelector("aside.results");
    const row = await page.locator(".job").innerText();
    if (kind === "damaged") {
      assert.match(row, /Damaged wrapped JPEG/);
      assert.equal(await page.locator(".job.done").count(), 0);
      continue;
    }
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("aside .primary").click(),
    ]);
    const doc = await PDFDocument.load(fs.readFileSync(await download.path()));
    const image = doc.context
      .enumerateIndirectObjects()
      .map(([, obj]) => obj)
      .find(
        (obj) =>
          obj instanceof PDFRawStream &&
          String(obj.dict.get(name("Subtype"))) === "/Image",
      );
    if (kind === "valid") {
      assert.match(row, /1 JPEG\(s\) optimized/);
      assert.equal(String(image.dict.get(name("Filter"))), "/DCTDecode");
      assert.ok(!image.dict.has(name("DecodeParms")));
    } else {
      assert.match(
        String(image.dict.get(name("Filter"))),
        /FlateDecode.*DCTDecode/,
      );
      assert.match(
        String(image.dict.get(name("DecodeParms"))),
        /ColorTransform/,
      );
    }
  }
  console.log(
    "PASS wrapped JPEG recompression, invalid checksum rejection, and unchanged custom color transform",
  );
} finally {
  await browser.close();
}
