import { chromium } from "playwright";
export const launch = () =>
  chromium.launch({
    chromiumSandbox: true,
    executablePath: process.env.CHROME || undefined,
    channel: process.env.CHROME
      ? undefined
      : process.env.BROWSER_CHANNEL || undefined,
  });
export const files = [
  "public/Alpine.jpg",
  "public/Field notes.pdf",
  "tests/fixtures/View.png",
  "tests/fixtures/Mountain.webp",
];
export const evidence = process.env.EVIDENCE || "evidence/essential";
export const url = process.env.URL || "http://localhost:4173/";
