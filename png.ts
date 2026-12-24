import { zlibSync } from "fflate";
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
function chunk(type: string, payload: Uint8Array) {
  const out = new Uint8Array(12 + payload.length),
    v = new DataView(out.buffer);
  v.setUint32(0, payload.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(payload, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < out.length - 4; i++)
    crc = crcTable[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  v.setUint32(out.length - 4, crc ^ 0xffffffff);
  return out;
}
function paeth(a: number, b: number, c: number) {
  const x = Math.abs(b - c),
    y = Math.abs(a - c),
    z = Math.abs(a + b - 2 * c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}
export function png(
  ctx: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  quality: number,
  step: (p: number) => void,
) {
  const rgba = ctx.getImageData(0, 0, width, height).data;
  let channels = 3;
  for (let i = 3; i < rgba.length; i += 4)
    if (rgba[i] !== 255) {
      channels = 4;
      break;
    }
  const levels = Math.round(2 ** (2 + quality / 23)) - 1;
  const lut = Uint8Array.from({ length: 256 }, (_, v) =>
    Math.round((Math.round((v * levels) / 255) * 255) / levels),
  );
  const stride = width * channels,
    row = new Uint8Array(stride),
    prior = new Uint8Array(stride),
    diff = new Uint8Array(stride);
  const scan = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    for (let x = 0; x < width; x++) {
      const j = 4 * (y * width + x),
        k = channels * x;
      row[k] = lut[rgba[j]];
      row[k + 1] = lut[rgba[j + 1]];
      row[k + 2] = lut[rgba[j + 2]];
      if (channels === 4) row[k + 3] = rgba[j + 3];
    }
    let best = Infinity;
    for (const filter of [1, 2, 4, 0]) {
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i < channels ? 0 : row[i - channels],
          b = prior[i];
        const prediction =
          filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 4
                ? paeth(a, b, i < channels ? 0 : prior[i - channels])
                : 0;
        const delta = (diff[i] = (row[i] - prediction) & 255);
        score += Math.min(delta, 256 - delta);
        if (score >= best) break;
      }
      if (score < best) {
        best = score;
        scan[start] = filter;
        scan.set(diff, start + 1);
      }
    }
    prior.set(row);
    if (y % 32 === 0) step((y + 1) / height);
  }
  step(1);
  const header = new Uint8Array(13),
    v = new DataView(header.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  header[8] = 8;
  header[9] = channels === 4 ? 6 : 2;
  return new Blob(
    [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", zlibSync(scan, { level: 8 })),
      chunk("IEND", new Uint8Array()),
    ],
    { type: "image/png" },
  );
}

export async function checkedPNG(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer()),
    view = new DataView(bytes.buffer);
  let count = 0,
    idat = false;
  for (let i = 8; i + 12 <= bytes.length;) {
    const n = view.getUint32(i),
      end = i + n + 12;
    if (end > bytes.length || ++count > 10000) break;
    let crc = 0xffffffff;
    for (let j = i + 4; j < end - 4; j++)
      crc = crcTable[(crc ^ bytes[j]) & 255] ^ (crc >>> 8);
    if ((crc ^ 0xffffffff) >>> 0 !== view.getUint32(end - 4))
      throw Error("PNG checksum failed. Export a fresh PNG.");
    const tag = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
    if (tag === "IDAT") idat = true;
    if (tag === "IEND" && n === 0 && end === bytes.length && idat) return bytes;
    i = end;
  }
  throw Error("Incomplete or invalid PNG. Export a fresh PNG.");
}

// Recompress the original filtered bytes, avoiding alpha premultiplication,
// color conversion and lost RGB values in completely transparent pixels.
export async function exactPNG(src: Uint8Array<ArrayBuffer>, strip: boolean) {
  const v = new DataView(src.buffer);
  if (src[24] !== 8 || src[28] !== 0)
    throw Error("Exact mode needs an 8-bit non-interlaced PNG");
  const idat: BlobPart[] = [],
    parts: BlobPart[] = [src.subarray(0, 8)];
  let index = -1,
    count = 0;
  for (let i = 8; i < src.length;) {
    const n = v.getUint32(i),
      end = i + 12 + n;
    if (end > src.length || ++count > 10000)
      throw Error("Invalid or complex PNG");
    const type = String.fromCharCode(...src.subarray(i + 4, i + 8));
    if (type === "IDAT") {
      if (index < 0) index = parts.length;
      idat.push(src.subarray(i + 8, end - 4));
    } else if (!strip || !["tEXt", "iTXt", "zTXt", "tIME"].includes(type))
      parts.push(src.subarray(i, end));
    i = end;
  }
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[
    src[25]
  ];
  const length = (1 + channels * v.getUint32(16)) * v.getUint32(20);
  if (!length || length > 4812000 * 10 || index < 0)
    throw Error("Unsupported PNG layout");
  async function inflate(blob: Blob, check?: Uint8Array) {
    const bytes = check ?? new Uint8Array(length);
    const reader = blob
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    let p = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (
          p + value.length > length ||
          (check && value.some((b, i) => bytes[p + i] !== b))
        )
          throw Error("PNG pixel check failed");
        if (!check) bytes.set(value, p);
        p += value.length;
      }
    } finally {
      await reader.cancel();
    }
    if (p !== length) throw Error("Incomplete PNG scanlines");
    return bytes;
  }
  const original = new Blob(idat);
  const bytes = await inflate(original);
  const compressed = new Blob([zlibSync(bytes, { level: 9 })]);
  const best = compressed.size < original.size ? compressed : original;
  await inflate(best, bytes);
  parts.splice(
    index,
    0,
    chunk("IDAT", new Uint8Array(await best.arrayBuffer())),
  );
  return new Blob(parts, { type: "image/png" });
}
