// Original procedural landscape plates. No image inputs, downloaded fonts or network requests.
import { launch } from "./browser.mjs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import fs from "node:fs";
const browser = await launch();
try {
  const page = await browser.newPage({ offline: true });
  const draw = async (variant, type, quality) =>
    Buffer.from(
      await page.evaluate(
        ([variant, type, quality]) => {
          const c = document.createElement("canvas"),
            w = (c.width = variant === 4 ? 1 : variant === 0 ? 1600 : 1200),
            h = (c.height = variant === 4 ? 1 : Math.round((w * 2) / 3));
          const g = c.getContext("2d");
          if (variant === 4) {
            g.fillStyle = "#1455ef";
            g.fillRect(0, 0, 1, 1);
            return c.toDataURL().split(",")[1];
          }
          let seed = 198703 + variant * 77;
          const rand = () =>
            (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
          g.scale(w / 1200, h / 800);
          const warm = variant % 2 === 1;
          function gradient(y, t, a, b) {
            const p = g.createLinearGradient(0, y, 0, t);
            p.addColorStop(0, a);
            p.addColorStop(1, b);
            return p;
          }
          function rect(x, y, a, b, color) {
            g.fillStyle = color;
            g.fillRect(x, y, a, b);
          }
          rect(
            0,
            0,
            1200,
            800,
            gradient(
              0,
              470,
              warm ? "#483f85" : "#147ebe",
              warm ? "#ffbb86" : "#ffecd4",
            ),
          );
          const sun = warm ? 448 : 758;
          g.fillStyle = "#fff4ce";
          g.beginPath();
          g.arc(sun, 295, 89, 0, 7);
          g.fill();
          for (let j = 0; j < 52; j++)
            rect(
              rand() * 1200,
              100 + rand() * 239,
              20 + rand() * 170,
              rand() * 3,
              "#ffffff45",
            );
          for (let layer = 0; layer < 5; layer++) {
            const ridge = Array(15)
              .fill(0)
              .map(
                (_, i) =>
                  410 +
                  layer * 40 -
                  (65 + rand() * 169) * (0.32 + Math.abs(i - 7) / 8),
              );
            const color = (
              warm
                ? ["#e49a91", "#b96c7b", "#804a6c", "#493766", "#222441"]
                : ["#9cbcd0", "#6994ae", "#326783", "#124560", "#0d3047"]
            )[layer];
            for (let x = 0; x < 1200; x++) {
              const i = Math.floor(x / 90),
                f = x / 90 - i,
                y =
                  ridge[i] * (1 - f) +
                  ridge[i + 1] * f +
                  4 * Math.sin(x * 0.12) +
                  rand() * 7;
              rect(x, y, 1, 600, color);
              if (layer === 0 && y < 258)
                rect(x, y, 1, (258 - y) * 0.48 + rand() * 9, "#ffe8d2");
              if (layer > 2 && rand() < 0.22) {
                let k = rand() * 24;
                g.fillStyle = color;
                g.beginPath();
                g.moveTo(x - 5, y + 8);
                g.lineTo(x, y - k);
                g.lineTo(x + 5, y + 8);
                g.fill();
              }
            }
          }
          rect(
            0,
            500,
            1200,
            300,
            gradient(
              500,
              800,
              warm ? "#ea9788" : "#7fc7cf",
              warm ? "#493565" : "#095679",
            ),
          );
          for (let i = 0; i < 5000; i++) {
            const x = rand() * 1200,
              y = rand() * 300;
            rect(
              x,
              500 + y,
              2 + rand() * 48,
              rand() * 3,
              Math.abs(x - sun) < rand() * (55 + y * 0.48)
                ? "#fff3b6a6"
                : i % 2
                  ? "#ffffff28"
                  : "#06194526",
            );
          }
          const boat = warm ? 716 : 488;
          g.translate(boat, 612);
          g.fillStyle = "#12233e";
          g.beginPath();
          g.moveTo(-61, 0);
          g.lineTo(55, 0);
          g.lineTo(37, 15);
          g.lineTo(-40, 15);
          g.fill();
          for (const sign of [-1, 1]) {
            g.fillStyle = sign > 0 ? "#ff784d" : "#fff8d6";
            g.beginPath();
            g.moveTo(sign * 3, -6);
            g.lineTo(sign * 3, sign > 0 ? -92 : -132);
            g.lineTo(sign * 47, -6);
            g.fill();
          }
          for (let i = 0; i < 42; i++)
            rect(
              rand() * 65 - 34,
              18 + rand() * 80,
              rand() * 21,
              2,
              "#16264060",
            );
          const pixels = g.getImageData(0, 0, w, h);
          for (let i = 0; i < pixels.data.length; i += 4) {
            const grain = (rand() - 0.5) * 13;
            for (let j = 0; j < 3; j++) pixels.data[i + j] += grain;
          }
          g.putImageData(pixels, 0, 0);
          return c.toDataURL("image/" + type, quality).split(",")[1];
        },
        [variant, type, quality],
      ),
      "base64",
    );
  fs.writeFileSync("public/Alpine.jpg", await draw(0, "jpeg", 0.99));
  fs.writeFileSync("tests/fixtures/View.png", await draw(2, "png"));
  fs.writeFileSync("tests/fixtures/Mountain.webp", await draw(3, "webp", 1));
  fs.writeFileSync("tests/fixtures/tiny.png", await draw(4, "png"));
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle("Field notes | Evening crossing");
  const p = doc.addPage([600, 790]),
    sans = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.14, 0.26),
    blue = rgb(0.12, 0.31, 0.8);
  function line(text, y, size, font = sans, color = ink) {
    p.drawText(text, { x: 48, y, size, font, color });
  }
  line(
    "SATHWIK STUDIO     /     FIELD NOTES                                          PLATE   01",
    730,
    11,
    bold,
    blue,
  );
  line("Evening crossing", 659, 45, bold);
  line("A study of light on still water", 630, 17);
  // Only our own fresh sRGB canvas plate. Embed as plain DeviceRGB without
  // Chrome's optional APP2 monitor profile, which limits PDF portability.
  const plate = await draw(1, "jpeg", 0.98);
  const marker = plate.indexOf("ICC_PROFILE\0", "ascii") - 4;
  let rgbPlate = plate;
  if (marker >= 2 && plate.readUInt16BE(marker) === 0xffe2) {
    const end = marker + 2 + plate.readUInt16BE(marker + 2);
    rgbPlate = Buffer.concat([plate.subarray(0, marker), plate.subarray(end)]);
  }
  p.drawImage(await doc.embedJpg(rgbPlate), {
    x: 48,
    y: 259,
    width: 504,
    height: 336,
  });
  line("01    /    The last sail", 212, 20, bold);
  line(
    "The wind drops first along the far shore. A narrow band of copper",
    178,
    15,
  );
  line(
    "holds the last light while the boat crosses into violet shade.",
    154,
    15,
  );
  p.drawLine({
    start: { x: 48, y: 98 },
    end: { x: 552, y: 98 },
    color: blue,
    thickness: 1,
  });
  line(
    "Original digital illustration     /     Sample document",
    66,
    11,
    sans,
    blue,
  );
  fs.writeFileSync(
    "public/Field notes.pdf",
    await doc.save({ useObjectStreams: false }),
  );
} finally {
  await browser.close();
}
