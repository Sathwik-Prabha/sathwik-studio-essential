import {
  PDFNull,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFNumber,
} from "pdf-lib";
import { fail } from "./detect";

// Refuse repaired or ambiguous inputs instead of treating pdf-lib's tolerant
// parsing as proof that a complete file was supplied.
export function checkTrailer(input: ArrayBuffer) {
  const bytes = new Uint8Array(input),
    decode = new TextDecoder("latin1");
  const tail = decode.decode(bytes.subarray(-2048));
  const pos = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!pos) fail("Missing PDF trailer. Export a complete, unsigned PDF.");
  const offset = Number(pos[1]);
  if (
    !offset ||
    offset >= bytes.length ||
    !/^(xref\b|\d+\s+\d+\s+obj\b)/.test(
      decode.decode(bytes.subarray(offset, offset + 64)),
    )
  )
    fail("Invalid PDF index. Export a fresh PDF.");
}

// Called for both the source and the serialized document. Accept only explicit
// local page destinations. A GoTo action must have no additional behavior.
function checkOpening(doc: PDFDocument, pages: Set<string>) {
  const name = PDFName.of;
  const raw = doc.catalog.get(name("OpenAction"), true);
  if (raw === undefined) return;
  const reason =
    "Unsupported PDF opening action. Use a local page destination.";
  const resolve = (value: typeof raw | undefined) => doc.context.lookup(value);
  let dest = resolve(raw);
  if (dest instanceof PDFDict) {
    const type = dest.get(name("Type"), true);
    if (
      dest.keys().some((k) => !["Type", "S", "D"].includes(k.decodeText())) ||
      (type !== undefined && resolve(type) !== name("Action")) ||
      resolve(dest.get(name("S"))) !== name("GoTo")
    )
      fail(reason);
    dest = resolve(dest.get(name("D")));
  }
  if (!(dest instanceof PDFArray)) fail(reason);
  const [page, mode, ...args] = dest.asArray();
  if (!(page instanceof PDFRef) || !pages.has(String(page))) fail(reason);
  const kind = resolve(mode);
  if (!(kind instanceof PDFName)) fail(reason);
  const values = args.map((arg) => {
    const value = resolve(arg);
    if (value === PDFNull) return null;
    if (!(value instanceof PDFNumber) || !Number.isFinite(value.asNumber()))
      fail(reason);
    return value.asNumber();
  });
  switch (kind.decodeText()) {
    case "Fit":
    case "FitB":
      if (!values.length) return;
      break;
    case "FitH":
    case "FitV":
    case "FitBH":
    case "FitBV":
      if (values.length === 1) return;
      break;
    case "XYZ":
      if (values.length === 3 && (values[2] ?? 0) >= 0) return;
      break;
    case "FitR": {
      const [left, bottom, right, top] = values;
      if (
        values.length === 4 &&
        left != null &&
        bottom != null &&
        right != null &&
        top != null &&
        left < right &&
        bottom < top
      )
        return;
    }
  }
  fail(reason);
}

export function inspectPages(doc: PDFDocument) {
  const name = PDFName.of;
  if (doc.getPageCount() > 1000) fail("PDF exceeds 1,000 pages.");
  if (!doc.getPageCount()) fail("Use a PDF with readable pages.");
  const refs = new Set<string>();
  for (const page of doc.getPages()) {
    if (refs.has(String(page.ref)))
      fail("Repeated PDF page reference. Export a fresh PDF.");
    refs.add(String(page.ref));
    const unit = page.node.lookup(name("UserUnit"));
    const scale =
      unit === undefined ? 1 : unit instanceof PDFNumber ? unit.asNumber() : 0;
    if (!Number.isFinite(scale) || scale < 1)
      fail("Unsupported PDF page scale");
    for (const box of [page.getCropBox(), page.getMediaBox()]) {
      if (
        !Object.values(box).every(Number.isFinite) ||
        box.width * scale > 14400 ||
        box.height * scale > 14400 ||
        box.width <= 0 ||
        box.height <= 0 ||
        page.getRotation().angle % 90
      )
        fail("Invalid PDF page geometry. Export a standard copy.");
    }
    const contents = page.node.get(name("Contents"));
    if (contents) {
      const streams = doc.context.lookup(contents);
      for (const item of streams instanceof PDFArray
        ? streams.asArray()
        : [streams]) {
        if (!(doc.context.lookup(item) instanceof PDFRawStream))
          fail("Broken PDF page content. Export a fresh PDF.");
      }
    }
  }
  checkOpening(doc, refs);
  const pages = doc.catalog.Pages();
  if (pages.lookup(name("Count"), PDFNumber).asNumber() !== refs.size)
    fail("PDF page count is inconsistent. Export a fresh PDF.");
}

export function checkReference(doc: PDFDocument, obj: unknown) {
  if (obj instanceof PDFRef && doc.context.lookup(obj) === undefined)
    fail("Broken PDF reference. Export a fresh, unprotected PDF.");
}

// Compare every expected indirect object, including contents, annotations,
// destinations, font programs and page resource references, after serialization.
// Only the explicit stream substitutions in the optimizer are authorized.
export async function verifyPDF(doc: PDFDocument, bytes: Uint8Array) {
  const reopened = await PDFDocument.load(bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  inspectPages(reopened);
  const a = doc.context.trailerInfo,
    b = reopened.context.trailerInfo;
  if (
    String(a.Root) !== String(b.Root) ||
    String(a.Info) !== String(b.Info) ||
    String(a.ID) !== String(b.ID)
  )
    fail("PDF catalog or document properties changed. Keep the original.");
  for (const [ref, expected] of doc.context.enumerateIndirectObjects()) {
    const actual = reopened.context.lookup(ref);
    if (expected instanceof PDFRawStream) {
      if (
        !(actual instanceof PDFRawStream) ||
        actual.dict.toString() !== expected.dict.toString() ||
        actual.contents.length !== expected.contents.length
      )
        fail("PDF stream structure changed. Keep the original.");
      const x = actual.contents,
        y = expected.contents;
      for (let i = 0; i < x.length; i++)
        if (x[i] !== y[i])
          fail("PDF stream verification failed. Keep the original.");
    } else if (!actual || actual.toString() !== expected.toString())
      fail("PDF object verification failed. Keep the original.");
  }
  return reopened;
}

// PDF decoders paint JPEG samples in the page's coordinate system. Browser
// image decoding can additionally apply EXIF orientation or ICC transforms.
export function plainJPEG(data: Uint8Array) {
  if (
    data[0] !== 255 ||
    data[1] !== 216 ||
    data.at(-2) !== 255 ||
    data.at(-1) !== 217
  )
    return false;
  let rgb = false;
  for (let i = 2; i + 4 < data.length;) {
    if (data[i++] !== 255) return false;
    const tag = data[i++];
    if (tag === 218) return rgb;
    if (tag === 226) {
      // Permit only a single RGB ICC segment with an explicit sRGB device model.
      const header = data.subarray(i + 2, i + 80);
      const str = (p: number, n: number) =>
        String.fromCharCode(...header.subarray(p, p + n));
      if (
        str(0, 12) !== "ICC_PROFILE\0" ||
        header[12] !== 1 ||
        header[13] !== 1 ||
        str(30, 4) !== "RGB " ||
        str(50, 4) !== "acsp" ||
        str(66, 4) !== "sRGB"
      )
        return false;
    } else if (tag >= 225 && tag <= 239) return false;
    const len = data[i] * 256 + data[i + 1];
    if (len < 2 || i + len > data.length) return false;
    if (tag === 192 || tag === 194) rgb = data[i + 7] === 3;
    i += len;
  }
  return false;
}

// Validate bounded Flate page programs without building a second decoded document.
export async function checkPageStreams(doc: PDFDocument) {
  const seen = new Set<PDFRawStream>();
  let remaining = 64 * 1024 * 1024;
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    if (!contents) continue;
    for (const item of contents instanceof PDFArray
      ? contents.asArray()
      : [contents]) {
      const stream = doc.context.lookup(item);
      if (!(stream instanceof PDFRawStream))
        fail("Invalid PDF page stream. Re-export the PDF.");
      if (seen.has(stream)) continue;
      seen.add(stream);
      const filter = stream.dict.lookup(PDFName.of("Filter"));
      if (!filter) {
        if ((remaining -= stream.contents.length) < 0)
          fail("PDF page data too large");
        continue;
      }
      const tags =
        filter instanceof PDFArray
          ? filter.asArray().map(String)
          : [String(filter)];
      let buf = stream.contents;
      if (tags.length === 2 && tags[0] === "/ASCII85Decode") {
        buf = unarmor(buf);
        tags.shift();
      }
      if (tags.length !== 1 || tags[0] !== "/FlateDecode")
        fail("Unsupported PDF page filter. Export standard text and images.");

      let offset = 0;
      const reader = new ReadableStream<BufferSource>({
        pull(c) {
          if (offset >= buf.length) return c.close();
          c.enqueue(buf.slice(offset, offset + 1024));
          offset += 1024;
        },
      })
        .pipeThrough(new DecompressionStream("deflate"))
        .getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if ((remaining -= value.length) < 0)
            fail("Large page programs. Split the PDF.");
        }
      } catch {
        fail(
          "Damaged or complex PDF page stream. Re-export or split the document.",
        );
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    }
  }
}

function unarmor(input: Uint8Array) {
  const out = new Uint8Array(input.length);
  let pos = 0,
    n = 0,
    x = 0;
  function emit(bytes: number) {
    if (x > 0xffffffff || pos + bytes > out.length)
      fail("Unsupported PDF page encoding. Re-export the PDF.");
    for (let i = 0; i < bytes; i++) out[pos++] = x >>> (24 - 8 * i);
    x = n = 0;
  }
  for (let i = 0; i < input.length; i++) {
    const b = input[i];
    if (b <= 32) continue;
    if (b === 126 && input[i + 1] === 62 && n !== 1) {
      if (n) {
        const count = n - 1;
        while (n++ < 5) x = x * 85 + 84;
        emit(count);
      }
      return out.subarray(0, pos);
    }
    if (b === 122 && n === 0) {
      emit(4);
      continue;
    }
    if (b < 33 || b > 117) break;
    x = x * 85 + b - 33;
    if (++n === 5) emit(4);
  }
  fail("Damaged PDF text encoding. Export a fresh copy.");
}
