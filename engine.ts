import "./budget";
import {
  checkTrailer,
  checkPageStreams,
  inspectPages,
  checkReference,
  verifyPDF,
  plainJPEG,
} from "./preservation";
import {
  target,
  defaults,
  type Options,
  type Report,
  type SizeRange,
} from "./settings";
import { png, exactPNG, checkedPNG } from "./png";
import { subsetPDFFonts } from "./pdf-fonts";
import { isScannedPDF } from "./scan-pdf";
import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFHexString,
  PDFRawStream,
  PDFDict,
  PDFArray,
  PDFNumber,
  PDFNull,
} from "pdf-lib";
import { Zip, ZipPassThrough, zlibSync } from "fflate";
// Blob construction already snapshots its input. Avoid a second full buffer copy.
function asBytes(bytes: Uint8Array) {
  return bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : bytes.slice();
}
const send = (data: object) => self.postMessage(data);
const progress = (label: string, n?: number) => send({ label, n });
import { fail, identify, mime, validateImageHeader } from "./detect";
async function picture(
  file: Blob,
  q: number,
  kind: string,
  limit: boolean,
  estimate = false,
  embedded = false,
  o = defaults,
  ratio = 1,
  report?: Report,
) {
  if (!embedded) progress("Reading image");
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  const { width: w, height: h } = bitmap;
  if (
    w * h > (kind === "png" ? 12000000 : 24000000) ||
    Math.max(w, h) > 12000
  ) {
    bitmap.close();
    fail("Image exceeds 24 MP or 12,000 px");
  }
  // Use only the decoded candidate as the source of completed dimensions.
  async function verified(result: Blob, width: number, height: number) {
    progress("Checking image");

    const check = await createImageBitmap(result);
    try {
      if (check.width !== width || check.height !== height)
        fail("Invalid output dimensions");
      if (report) {
        report.before = w + "×" + h;
        report.after = check.width + "×" + check.height;
      }
      return result;
    } finally {
      check.close();
    }
  }
  if (kind === "png" && o.pngExact) {
    bitmap.close();
    return verified(await exactPNG(await checkedPNG(file), o.strip), w, h);
  }
  const max = embedded ? o.pdfMax : limit ? 1920 : o.max;
  const x = embedded ? 0 : o.width,
    y = embedded ? 0 : o.height;
  const scale = Math.min(
    1,
    max ? max / Math.max(w, h) : 1,
    x ? x / w : 1,
    y ? y / h : 1,
  );
  const free = !embedded && !o.lock;
  const width = Math.max(
      1,
      Math.round((free ? Math.min(w, x || w) : w * scale) * ratio),
    ),
    height = Math.max(
      1,
      Math.round((free ? Math.min(h, y || h) : h * scale) * ratio),
    );
  const cw = estimate ? Math.min(width, 512) : width,
    ch = estimate ? Math.min(height, 512) : height;
  const canvas = new OffscreenCanvas(cw, ch),
    ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    bitmap,
    Math.floor((cw - width) / 2),
    Math.floor((ch - height) / 2),
    width,
    height,
  );
  bitmap.close();
  if (!embedded) progress("Encoding pixels");
  const result =
    kind === "png"
      ? png(ctx, cw, ch, q, (n) =>
          n === 1 ? progress("Writing PNG") : progress("Filtering rows", n),
        )
      : await canvas.convertToBlob({ type: mime[kind], quality: q / 100 });
  canvas.width = canvas.height = 1;
  if (result.type !== mime[kind])
    fail("Encoder unavailable. Try current Chrome or Edge.");
  if (estimate) {
    const bytes = Math.round((result.size * width * height) / (cw * ch));
    send({ estimate: { low: bytes, high: bytes } });
  }
  return embedded || estimate ? result : verified(result, width, height);
}
async function documentFile(
  file: File,
  q: number,
  o: Options,
  report: Report,
  fontAsset?: string,
  onEstimate?: (range: SizeRange | undefined) => void,
) {
  progress("Parsing PDF");
  const input = await file.arrayBuffer();
  // Include unreferenced earlier revisions and direct dictionaries.
  const decoder = new TextDecoder("latin1");
  for (let i = 0; i < input.byteLength; i += 65536) {
    const text = decoder.decode(
      new Uint8Array(input, i, Math.min(input.byteLength - i, 65636)),
    );
    if (/\/ByteRange\b|\/DocMDP\b|\/Sig\b/.test(text))
      fail("Signed PDFs are skipped to protect signatures");
  }
  checkTrailer(input);
  const doc = await PDFDocument.load(input, {
    throwOnInvalidObject: true,
    ignoreEncryption: true,
    updateMetadata: false,
  });
  if (doc.isEncrypted) fail("Encrypted PDF. Supply an unlocked copy.");
  const all = doc.context.enumerateIndirectObjects(),
    name = PDFName.of;
  const objects = all.filter(([, o]) => o instanceof PDFRawStream);
  inspectPages(doc);
  await checkPageStreams(doc);
  const seen = new WeakSet<object>();
  let simpleFontUsage = true;
  function guard(obj: unknown, depth = 0) {
    checkReference(doc, obj);
    if (
      !(
        obj instanceof PDFDict ||
        obj instanceof PDFArray ||
        obj instanceof PDFRawStream
      ) ||
      seen.has(obj)
    )
      return;
    if (depth > 64) fail("Complex PDF structure unsupported");
    seen.add(obj);
    if (obj instanceof PDFRawStream) return guard(obj.dict, depth + 1);
    if (obj instanceof PDFArray) {
      for (const item of obj.asArray()) guard(item, depth + 1);
      return;
    }
    for (const [k, item] of obj.entries()) {
      checkReference(doc, item);
      const v = doc.context.lookup(item);
      const key = k.decodeText();
      if (
        ["AP", "PatternType", "CharProcs"].includes(key) ||
        (key === "Font" && v instanceof PDFArray) ||
        (key === "Subtype" && String(v) === "/Form")
      )
        simpleFontUsage = false;
      if (key === "A" && v instanceof PDFDict) {
        const action = String(v.lookup(name("S")));
        if (v.has(name("Next")) || !["/URI", "/GoTo"].includes(action))
          fail("Unsupported PDF action");
        if (action === "/URI") {
          const uri = v.lookup(name("URI"));
          if (
            !(uri instanceof PDFString || uri instanceof PDFHexString) ||
            !/^(https?:\/\/|mailto:)/i.test(uri.decodeText())
          )
            fail("Unsupported link");
        }
      }
      if (key === "OpenAction" && obj !== doc.catalog)
        fail("Unexpected PDF opening action.");
      if (
        ["ByteRange", "DocMDP", "Perms"].includes(key) ||
        (v instanceof PDFName &&
          ["Sig", "DocTimeStamp"].includes(v.decodeText()))
      )
        fail("Signed PDFs are skipped to protect signatures");
      if (
        [
          "EF",
          "XFA",
          "JavaScript",
          "JS",
          "AA",
          "RichMedia",
          "3D",
          "EmbeddedFile",
          "FileAttachment",
          "AF",
          "Launch",
          "OCProperties",
          "Collection",
          "OutputIntents",
          "EmbeddedFiles",
          "RichMediaContent",
          "AcroForm",
        ].includes(key)
      )
        fail("Specialist PDF or form unsupported. Use a standard copy.");
      if (
        v instanceof PDFName &&
        [
          "EmbeddedFile",
          "Filespec",
          "GoToE",
          "ImportData",
          "Rendition",
          "Launch",
          "RichMedia",
          "3D",
          "FileAttachment",
          "Movie",
          "Sound",
          "Redact",
          "Widget",
          "JavaScript",
          "GoToR",
          "SubmitForm",
        ].includes(v.decodeText())
      )
        fail("Interactive or specialist PDF. Export a standard copy.");
      guard(item, depth + 1);
    }
  }
  for (const [, obj] of all) guard(obj);
  let fonts = 0;
  const strongerPDF = o.mode === "advanced" && o.pdfSubset;
  if (strongerPDF && simpleFontUsage && fontAsset) {
    progress("Optimizing embedded fonts");
    try {
      fonts = await subsetPDFFonts(doc, fontAsset);
    } catch {
      /* Preserve fonts if analysis is inconclusive. */
    }
  }
  const layout = (d: PDFDocument) =>
    JSON.stringify(
      d
        .getPages()
        .map((p) => [
          p.ref.toString(),
          p.getMediaBox(),
          p.getCropBox(),
          p.getRotation().angle,
          p.node.Annots()?.size(),
        ]),
    );
  const originalLayout = layout(doc);
  let optimized = 0;
  let pixels = 0;
  let skippedByBudget = 0;
  let autoScan = false;
  if (o.mode === "quick") {
    try {
      autoScan = await isScannedPDF(doc);
    } catch {
      /* Keep the standard PDF path. */
    }
  }
  const scanMode = autoScan || (o.mode === "advanced" && o.pdfScans);
  const scanCap = o.pdfMax || (q <= 45 ? 1280 : q <= 75 ? 1680 : 1920);
  const imageOptions =
    o.mode === "quick" ? { ...o, pdfMax: autoScan ? scanCap : 0 } : o;
  const imageQuality = autoScan
    ? o.pdfMax
      ? o.pdfQ
      : q <= 75
        ? Math.min(q, 55)
        : q
    : q;
  if (onEstimate) {
    onEstimate(
      autoScan
        ? await estimateScan(file.size, objects, imageQuality, imageOptions)
        : undefined,
    );
    return file;
  }
  const pixelBudget = scanMode ? 500_000_000 : 120_000_000;
  const unwrapBudget = { remaining: 64 * 1024 * 1024 };
  for (let i = 0; i < objects.length; i++) {
    const [ref, raw] = objects[i],
      s = raw as PDFRawStream,
      d = s.dict;
    const value = (key: string) => String(d.get(name(key)));
    const encoding = pdfJPEGEncoding(s);
    const wrappedJPEG = encoding === "wrapped";
    let jpeg = s.contents;
    if (String(d.lookup(name("Subtype"))) === "/Image") {
      const w = Number(String(d.lookup(name("Width")))),
        h = Number(String(d.lookup(name("Height"))));
      if (
        !Number.isSafeInteger(w) ||
        !Number.isSafeInteger(h) ||
        Math.min(w, h) < 1 ||
        Math.max(w, h) > 12000 ||
        w * h > 24000000
      )
        fail("PDF image exceeds safe dimensions");
      if (wrappedJPEG) {
        const unwrapped = await unwrapJPEG(s.contents, unwrapBudget);
        if (!unwrapped) {
          skippedByBudget++;
          continue;
        }
        jpeg = unwrapped;
      }
      if (encoding) {
        const header = await validateImageHeader(
          new Blob([asBytes(jpeg.subarray(0, 1048576))]),
          "jpg",
        );
        if (header.w !== w || header.h !== h)
          fail("Inconsistent PDF photograph dimensions");
      }
    }
    let bytes: Uint8Array | undefined;
    if (encoding && eligiblePDFJPEG(s, wrappedJPEG) && plainJPEG(jpeg)) {
      try {
        const surface = +value("Width") * +value("Height");
        if (
          scanMode
            ? pixels + surface > pixelBudget
            : (pixels += surface) > pixelBudget
        ) {
          skippedByBudget++;
          continue;
        }
        if (scanMode) pixels += surface;
        const blob = new Blob([asBytes(jpeg)], { type: "image/jpeg" });
        const dimensions = await createImageBitmap(blob);
        const safe =
          dimensions.width === +value("Width") &&
          dimensions.height === +value("Height");
        dimensions.close();
        if (!safe) continue;
        const out = await picture(
          blob,
          imageQuality,
          "jpg",
          false,
          false,
          true,
          imageOptions,
        );
        if (out.size < s.contents.length) {
          const bmp = await createImageBitmap(out);
          try {
            bytes = new Uint8Array(await out.arrayBuffer());
            d.set(name("Width"), PDFNumber.of(bmp.width));
            d.set(name("Height"), PDFNumber.of(bmp.height));
            if (wrappedJPEG) {
              d.set(name("Filter"), name("DCTDecode"));
              d.delete(name("DecodeParms"));
            }
            optimized++;
          } finally {
            bmp.close();
          }
        }
      } catch {
        /* Keep streams which cannot be decoded safely. */
      }
    } else if (
      value("Type") !== "/Metadata" &&
      !d.has(name("Filter")) &&
      !d.has(name("DecodeParms")) &&
      s.contents.length > 128
    ) {
      const packed = zlibSync(s.contents, { level: 9 });
      if (packed.length + 25 < s.contents.length) {
        bytes = packed;
        d.set(name("Filter"), name("FlateDecode"));
      }
    }
    if (bytes && bytes.length < s.contents.length)
      doc.context.assign(ref, PDFRawStream.of(d, bytes));
    if (i % Math.max(1, Math.floor(objects.length / 100)) === 0)
      progress("Optimizing streams", (i + 1) / objects.length);
  }
  progress("Rebuilding PDF");
  const result = await doc.save({
    useObjectStreams: true,
    updateFieldAppearances: false,
  });
  if (layout(await verifyPDF(doc, result)) !== originalLayout)
    fail("PDF page structure changed");
  report.detail =
    doc.getPageCount() +
    " page(s) · " +
    optimized +
    " JPEG(s) optimized" +
    (autoScan ? " · scan detected · ≤" + scanCap + " px" : "") +
    (strongerPDF ? " · " + fonts + " font(s) subset" : "") +
    (scanMode && skippedByBudget
      ? " · " + skippedByBudget + " kept at processing limit"
      : "");
  if (autoScan) report.actualQuality = imageQuality;
  return new Blob([asBytes(result)], { type: "application/pdf" });
}
function pdfJPEGEncoding(stream: PDFRawStream) {
  const name = PDFName.of;
  const filter = stream.dict.lookup(name("Filter"));
  if (String(filter) === "/DCTDecode") return "direct";
  if (!(filter instanceof PDFArray)) return;
  if (filter.size() === 1 && String(filter.lookup(0)) === "/DCTDecode")
    return "direct";
  if (
    filter.size() === 2 &&
    String(filter.lookup(0)) === "/FlateDecode" &&
    String(filter.lookup(1)) === "/DCTDecode" &&
    supportedWrappedJPEGParameters(stream.dict.lookup(name("DecodeParms")))
  )
    return "wrapped";
}

function eligiblePDFJPEG(stream: PDFRawStream, wrapped: boolean) {
  const d = stream.dict;
  const value = (key: string) => String(d.lookup(PDFName.of(key)));
  const has = (key: string) => d.has(PDFName.of(key));
  return (
    value("Subtype") === "/Image" &&
    value("ColorSpace") === "/DeviceRGB" &&
    value("BitsPerComponent") === "8" &&
    !["Decode", "Mask", "SMask", "SMaskInData"].some(has) &&
    (wrapped || !has("DecodeParms")) &&
    stream.contents.length > 8000 &&
    Number(value("Width")) * Number(value("Height")) <= 16000000
  );
}

async function estimateScan(
  original: number,
  objects: [unknown, unknown][],
  quality: number,
  options: Options,
): Promise<SizeRange | undefined> {
  const name = PDFName.of;
  const scans: {
    stream: PDFRawStream;
    wrapped: boolean;
    width: number;
    height: number;
    end: number;
  }[] = [];
  let streamBytes = 0;
  let pixels = 0;
  for (const [, stream] of objects) {
    if (!(stream instanceof PDFRawStream)) continue;
    const encoding = pdfJPEGEncoding(stream);
    const wrapped = encoding === "wrapped";
    if (!encoding || !eligiblePDFJPEG(stream, wrapped)) continue;
    if (!wrapped && !plainJPEG(stream.contents)) continue;
    const width = Number(String(stream.dict.lookup(name("Width"))));
    const height = Number(String(stream.dict.lookup(name("Height"))));
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      Math.min(width, height) < 1 ||
      Math.max(width, height) > 12000
    )
      return;
    streamBytes += stream.contents.length;
    pixels += width * height;
    scans.push({ stream, wrapped, width, height, end: streamBytes });
  }
  // Sparse eligible streams or a batch that would hit the encoder budget
  // do not provide enough information for a useful size range.
  if (
    !scans.length ||
    streamBytes > original ||
    streamBytes < original / 2 ||
    pixels > 500_000_000
  )
    return;
  const samples = Math.min(6, scans.length);
  const ratios = [];
  const budget = { remaining: 24 * 1024 * 1024 };
  let sampledPixels = 0;
  const selected = new Set(
    Array.from({ length: samples }, (_, i) =>
      scans.find(({ end }) => end >= ((i + 0.5) * streamBytes) / samples)!,
    ),
  );
  for (const { stream, wrapped, width, height } of selected) {
    if ((sampledPixels += width * height) > 48_000_000) break;
    const jpeg = wrapped
      ? await unwrapJPEG(stream.contents, budget)
      : stream.contents;
    if (!jpeg || !plainJPEG(jpeg)) return;
    const image = new Blob([asBytes(jpeg)], { type: "image/jpeg" });
    const header = await validateImageHeader(image, "jpg");
    if (header.w !== width || header.h !== height) return;
    const encoded = await picture(
      image,
      quality,
      "jpg",
      false,
      false,
      true,
      options,
    );
    ratios.push(Math.min(1, encoded.size / stream.contents.length));
  }
  if (ratios.length < Math.min(3, samples)) return;
  const overhead = original - streamBytes;
  // Pad the observed smallest and largest ratios for unsampled content and
  // PDF container changes. These are approximate bounds, not target limits.
  return {
    low: Math.max(
      1,
      Math.floor((overhead + streamBytes * Math.min(...ratios)) * 0.85),
    ),
    high: Math.min(
      original,
      Math.ceil((overhead + streamBytes * Math.max(...ratios)) * 1.15),
    ),
  };
}
// A null Flate entry means no predictor. Accept only the non-decoding Quality
// hint for JPEG. Keep ColorTransform and other custom parameters untouched.
function supportedWrappedJPEGParameters(parameters: unknown) {
  if (parameters === undefined || parameters === PDFNull) return true;
  if (
    !(parameters instanceof PDFArray) ||
    parameters.size() !== 2 ||
    parameters.lookup(0) !== PDFNull
  )
    return false;
  const dct = parameters.lookup(1);
  if (dct === PDFNull) return true;
  if (!(dct instanceof PDFDict)) return false;
  const quality = dct.lookup(PDFName.of("Quality"));
  return (
    dct.entries().length === 0 ||
    (dct.entries().length === 1 &&
      quality instanceof PDFNumber &&
      quality.asNumber() >= 0 &&
      quality.asNumber() <= 100)
  );
}

async function unwrapJPEG(input: Uint8Array, budget: { remaining: number }) {
  if (!budget.remaining) return;
  let offset = 0,
    size = 0;
  const chunks: Uint8Array[] = [];
  const reader = new ReadableStream<BufferSource>({
    pull(controller) {
      if (offset >= input.length) return controller.close();
      controller.enqueue(input.slice(offset, offset + 1024));
      offset += 1024;
    },
  })
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      budget.remaining -= Math.min(budget.remaining, value.length);
      size += value.length;
      if (size > 8 * 1024 * 1024 || !budget.remaining) return;
      chunks.push(value);
    }
    const jpeg = new Uint8Array(size);
    offset = 0;
    for (const chunk of chunks) {
      jpeg.set(chunk, offset);
      offset += chunk.length;
    }
    return jpeg;
  } catch {
    fail("Damaged wrapped JPEG in PDF. Keep the original.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
// Allow trailing NUL padding without accepting a thumbnail EOI inside EXIF.
// Camera JPEGs can carry auxiliary data after the primary image. Find the
// structural end marker, skipping metadata segments and escaped scan bytes.
async function primaryJPEG(file: Blob) {
  const invalid = () =>
    fail("Incomplete JPEG image. Export a fresh photograph.");
  let offset = 0;
  let start = 0;
  let bytes = new Uint8Array(0);
  async function refill() {
    if (offset >= file.size) invalid();
    start = offset;
    bytes = new Uint8Array(
      await file.slice(start, start + 64 * 1024).arrayBuffer(),
    );
  }
  async function readByte() {
    if (offset >= start + bytes.length) await refill();
    return bytes[offset++ - start];
  }
  async function readMarkerCode() {
    let marker = await readByte();
    while (marker === 0xff) marker = await readByte();
    return marker;
  }
  async function endScan() {
    let hasData = false;
    for (;;) {
      if (offset >= start + bytes.length) await refill();
      const from = offset - start;
      const index = bytes.indexOf(0xff, from);
      if (index < 0) {
        hasData = true;
        offset = start + bytes.length;
        continue;
      }
      hasData ||= index > from;
      offset = start + index + 1;
      const marker = await readMarkerCode();
      if (marker === 0) hasData = true;
      else if (marker < 0xd0 || marker > 0xd7) {
        if (!hasData) invalid();
        return marker;
      }
    }
  }
  if ((await readByte()) !== 0xff || (await readByte()) !== 0xd8) invalid();
  let scanned = false;
  let marker = 0;
  for (;;) {
    if (!marker) {
      if ((await readByte()) !== 0xff) invalid();
      marker = await readMarkerCode();
    }
    if (marker === 0xd9) {
      if (!scanned) invalid();
      return offset === file.size ? file : file.slice(0, offset, "image/jpeg");
    }
    if (marker < 0xc0 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7))
      invalid();
    const length = ((await readByte()) << 8) | (await readByte());
    if (length < 2 || offset + length - 2 > file.size) invalid();
    offset += length - 2;
    if (marker === 0xda) {
      if (length < 6) invalid();
      marker = await endScan();
      scanned = true;
    } else marker = 0;
  }
}
async function optimize(
  file: File,
  kind: string,
  o: Options,
  q: number,
  limit: boolean,
  fontAsset?: string,
) {
  const report: Report = { attempts: 0 };
  const goal = target(o),
    pdf = kind === "pdf",
    exact = kind === "png" && o.pngExact;
  if (kind === "png" && !exact) await checkedPNG(file);
  const input = kind === "jpg" ? await primaryJPEG(file) : file;
  const ceiling = goal ? 95 : q;
  let best: Blob | undefined;
  {
    let low = pdf ? o.pdfQ : o.imageQ,
      high = ceiling;
    let ratio = 1,
      quality = goal ? low : q;
    // Always test the authorized floor before refining toward higher quality.
    const budget = !goal || exact ? 1 : pdf ? 4 : 6;
    for (let i = 0; i < budget; i++) {
      const info: Report = { attempts: ++report.attempts };
      progress(
        "Pass " +
          info.attempts +
          " · " +
          (exact ? "checking pixels" : "quality " + quality),
      );
      const candidate = pdf
        ? await documentFile(file, quality, o, info, fontAsset)
        : await picture(
            input,
            quality,
            kind,
            limit,
            false,
            false,
            o,
            ratio,
            info,
          );
      if (!candidate.size) fail("Empty result");
      const hit = goal && candidate.size <= goal && candidate.size < file.size;
      if (!best || hit || candidate.size < best.size) {
        best = candidate;
        const attempts = report.attempts;
        Object.assign(report, info, { attempts });
        if (!exact)
          report.detail = [
            info.detail,
            "Q" + (info.actualQuality ?? quality),
            input.size < file.size
              ? "Still image only · extra data removed"
              : "",
          ]
            .filter(Boolean)
            .join(" · ");
        else report.detail = "Lossless · scanlines verified";
      }
      if (!goal || exact) break;
      if (hit) low = quality + 1;
      else if (quality === low && best.size > goal) {
        if (pdf || !o.shrink || ratio <= 0.25) break;
        ratio = Math.max(
          0.25,
          ratio *
            Math.max(
              0.5,
              Math.min(0.9, Math.sqrt(goal / candidate.size) * 0.95),
            ),
        );
        continue;
      } else high = quality - 1;
      if (low > high) break;
      quality = Math.ceil((low + high) / 2);
    }
  }
  if (!best?.size) fail("Empty result");
  if ((await identify(best)) !== kind)
    fail("Output format check failed. Keep the original.");
  report.miss = !!goal && Math.min(file.size, best.size) > goal;
  return { out: best, report };
}
self.onmessage = async ({ data }) => {
  const { file, q, limit, mode } = data;
  try {
    if (mode === "zip") {
      // Stored entries need CRCs but never a whole-batch JS buffer.
      const parts: Blob[] = [];
      let finished = false;
      const zip = new Zip((error, chunk, final) => {
        if (error) throw error;
        parts.push(new Blob([asBytes(chunk)]));
        finished = final;
      });
      const block = 1024 * 1024;
      for (const f of data.files as File[]) {
        const entry = new ZipPassThrough(f.name);
        zip.add(entry);
        for (let offset = 0; offset < f.size; offset += block) {
          const slice = f.slice(offset, offset + block);
          entry.push(
            new Uint8Array(await slice.arrayBuffer()),
            offset + block >= f.size,
          );
        }
        if (!f.size) entry.push(new Uint8Array(), true);
      }
      zip.end();
      if (!finished) fail("Incomplete ZIP. Download individually.");
      send({ zip: new Blob(parts, { type: "application/zip" }) });
      return;
    }
    const kind = await identify(file);
    if (kind !== "pdf") await validateImageHeader(file, kind);
    if (mode === "estimate") {
      if (kind === "pdf") {
        await documentFile(
          file,
          q,
          data.options ?? defaults,
          { attempts: 0 },
          undefined,
          (estimate) =>
            send(estimate ? { estimate } : { error: "Estimate unavailable" }),
        );
      } else {
        const input = kind === "jpg" ? await primaryJPEG(file) : file;
        await picture(input, q, kind, limit, true, false, data.options);
      }
      return;
    }
    send(
      await optimize(
        file,
        kind,
        data.options ?? defaults,
        q,
        limit,
        data.fontAsset,
      ),
    );
  } catch (e) {
    send({
      error:
        e instanceof Error ? e.message.slice(0, 140) : "Cannot process file",
    });
  }
};

// Main thread owns the script URL until this handshake or disposal.
send({ ready: true });
