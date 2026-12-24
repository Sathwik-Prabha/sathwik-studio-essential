export function fail(message: string): never {
  throw new Error(message);
}
const str = (a: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...a.subarray(start, end));
export async function validateImageHeader(file: Blob, kind: string) {
  const data = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
  const v = new DataView(data.buffer);
  let w = 0,
    h = 0;
  if (kind === "jpg") {
    for (let pos = 2; pos + 9 < data.length;) {
      if (data[pos++] !== 255) break;
      while (data[pos] === 255) pos++;
      const code = data[pos++];
      if (code === 0xd9 || code === 0xda) break;
      if (
        [
          192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207,
        ].includes(code)
      ) {
        h = v.getUint16(pos + 3);
        w = v.getUint16(pos + 5);
        break;
      }
      const length = v.getUint16(pos);
      if (length < 2) break;
      pos += length;
    }
  } else if (kind === "webp") {
    if (v.getUint32(4, true) + 8 !== file.size) fail("Invalid WebP length");
    // Validate the actual still bitstream as well as any extended canvas.
    let canvas: number[] | undefined,
      found = false;
    for (let p = 12; p + 8 <= data.length;) {
      const type = str(data, p, p + 4),
        length = v.getUint32(p + 4, true),
        b = p + 8;
      if (b + length > file.size) fail("Incomplete WebP chunk");
      if (type === "ANIM" || type === "ANMF")
        fail("Animated WebP is unsupported");
      if (type === "VP8X") {
        if (p !== 12 || length !== 10 || data[b] & 2)
          fail("Invalid or animated WebP");
        canvas = [
          (v.getUint32(b + 4, true) & 0xffffff) + 1,
          (v.getUint32(b + 7, true) & 0xffffff) + 1,
        ];
      }
      if (type === "VP8 " || type === "VP8L") {
        if (type === "VP8 ") {
          if (
            length < 10 ||
            data[b + 3] !== 157 ||
            data[b + 4] !== 1 ||
            data[b + 5] !== 42
          )
            fail("Invalid WebP frame");
          w = v.getUint16(b + 6, true) & 16383;
          h = v.getUint16(b + 8, true) & 16383;
        } else {
          if (length < 5 || data[b] !== 47) fail("Invalid WebP frame");
          const bits = v.getUint32(b + 1, true);
          w = (bits & 16383) + 1;
          h = ((bits >>> 14) & 16383) + 1;
        }
        found = true;
        break;
      }
      p = b + length + (length & 1);
    }
    if (!found || (canvas && (w !== canvas[0] || h !== canvas[1])))
      fail("Inconsistent or unusually large WebP header");
  } else {
    if (v.getUint32(8) !== 13 || str(data, 12, 16) !== "IHDR")
      fail("Invalid PNG header");
    w = v.getUint32(16);
    h = v.getUint32(20);
    let found = false;
    for (let p = 8; p + 8 < data.length; p += 12 + v.getUint32(p)) {
      const tag = str(data, p + 4, p + 8);
      if (tag === "acTL") fail("Animated PNG is unsupported");
      if (tag === "IDAT") {
        found = true;
        break;
      }
    }
    if (!found) fail("Invalid or unusually large PNG header");
  }
  if (!w || !h) fail("Unreadable image header");
  if (w * h > (kind === "png" ? 12000000 : 24000000) || Math.max(w, h) > 12000)
    fail("Image exceeds the pixel limit");
  return { w, h };
}

export async function identify(file: Blob) {
  const data = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  if (data.length < 8) fail("File is too short or damaged");
  const sig = (s: string, i = 0) => str(data, i, i + s.length) === s;
  if (sig("%PDF-")) return "pdf";
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return "jpg";
  if (data.length >= 24 && sig("\x89PNG\r\n\x1a\n")) {
    const v = new DataView(data.buffer);
    if (v.getUint32(16) * v.getUint32(20) > 24000000)
      fail("Image exceeds 24 megapixels");

    return "png";
  }
  if (sig("RIFF") && sig("WEBP", 8)) {
    if (sig("VP8X", 12) && data[20] & 2) fail("Animated WebP is unsupported");
    return "webp";
  }
  fail(
    "Video is unsupported. Essential accepts JPEG, PNG, WebP and PDF only. Check the file format and integrity.",
  );
}
export const mime: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

export async function detect(file: File) {
  const kind = await identify(file);
  if (["jpg", "png", "webp"].includes(kind))
    await validateImageHeader(file, kind);
  return { kind, mime: mime[kind] };
}
