import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { chromium } from "@playwright/test";

// Draws every form of the icon that the apps use, from packages/design/icon/icon.svg.

const ANDROID = "apps/android/icons";
const WEB = "apps/web/public";
// The part of Android's 108 units that a launcher shows. The browser's icons show the same, except the
// maskable one, which must keep the line inside a circle of 80% of its width.
const VISIBLE = "18 18 72 72";
const MASKABLE = "15 15 78 78";

const source = readFileSync("packages/design/icon/icon.svg", "utf8");
const ground = /<rect[^>]*fill="(#\w{6})"/u.exec(source)?.[1];
const strokes = [
  ...source.matchAll(/<path stroke="(#\w{6})" stroke-width="([\d.]+)" d="([^"]+)"/gu),
].map(([, color = "", width = "", d = ""]) => ({ color, width, d }));
const [remaining, played, place] = strokes;
if (!ground || !remaining || !played || !place || strokes.length > 3) {
  throw new Error(
    "icon.svg must have a ground and three strokes: left to play, played, and the Place.",
  );
}

type Stroke = typeof played & { readonly opacity?: string };
// In one color, what's left to play is fainter. Android keeps the transparency and sets the color.
const oneColor = (color: string): Array<Stroke> => [
  { ...remaining, color, opacity: "0.55" },
  { ...played, color },
  { ...place, color },
];

const svg = (viewBox: string, content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${content}</svg>\n`;
const line = (all: ReadonlyArray<Stroke>) =>
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${all
    .map(
      ({ color, width, d, opacity = "1" }) =>
        `<path stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" d="${d}"/>`,
    )
    .join("")}</g>`;

// Soundfold Dev has a light ground, which its build must set, and a band that says DEV. In one
// color, the letters are cut out of the band.
const DEV =
  "M43 76.5V84.5H45A4 4 0 0 0 45 76.5ZM56.5 76.5H52V84.5H56.5M52 80.5H56M60 76.5L63 84.5L66 76.5";
const letters = (color: string) =>
  `<path d="${DEV}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
const dev = (all: ReadonlyArray<Stroke>, band: string, ink?: string) =>
  `<g transform="translate(54 46) scale(.78) translate(-54 -54)">${line(all)}</g>
  <mask id="cut"><rect width="108" height="108" fill="#fff"/>${ink === undefined ? letters("#000") : ""}</mask>
  <rect y="70" width="108" height="38" fill="${band}" mask="url(#cut)"/>${ink === undefined ? "" : letters(ink)}`;
const devColors = [remaining, { ...played, color: ground }, { ...place, color: ground }];

const rounded = svg(
  VISIBLE,
  `<clipPath id="corners"><rect x="18" y="18" width="72" height="72" rx="18"/></clipPath><g clip-path="url(#corners)"><rect width="108" height="108" fill="${ground}"/>${line(strokes)}</g>`,
);
const square = (viewBox: string) =>
  svg(viewBox, `<rect width="108" height="108" fill="${ground}"/>${line(strokes)}`);
const layer = (content: string) => svg("0 0 108 108", content);

const images: ReadonlyArray<[file: string, size: number, drawing: string]> = [
  [`${ANDROID}/foreground.png`, 1024, layer(line(strokes))],
  [`${ANDROID}/monochrome.png`, 1024, layer(line(oneColor("#fff")))],
  [`${ANDROID}/dev-foreground.png`, 1024, layer(dev(devColors, remaining.color, ground))],
  [`${ANDROID}/dev-monochrome.png`, 1024, layer(dev(oneColor("#fff"), "#fff"))],
  // For Safari versions that can't show an SVG in a tab.
  [`${WEB}/icon-48.png`, 48, rounded],
  // iPhones and the maskable icon round the corners themselves.
  [`${WEB}/icon-180.png`, 180, square(VISIBLE)],
  [`${WEB}/icon-192.png`, 192, rounded],
  [`${WEB}/icon-512.png`, 512, rounded],
  [`${WEB}/icon-maskable-512.png`, 512, square(MASKABLE)],
];

mkdirSync(ANDROID, { recursive: true });
mkdirSync(WEB, { recursive: true });
writeFileSync(`${WEB}/icon.svg`, rounded);
// Android draws a notification's icon in one color, in 24 units.
writeFileSync(
  `${ANDROID}/notification.xml`,
  `<!-- Drawn by \`pnpm icons\`. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="64" android:viewportHeight="64">
  <group android:translateX="-22" android:translateY="-22">
${oneColor("#FFFFFFFF")
  .map(
    ({ color, width, d, opacity = "1" }) =>
      `    <path android:strokeColor="${color}" android:strokeAlpha="${opacity}" android:strokeWidth="${width}" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="${d}" />`,
  )
  .join("\n")}
  </group>
</vector>
`,
);

const browser = await chromium.launch();
try {
  await Promise.all(
    images.map(async ([file, size, drawing]) => {
      const page = await browser.newPage({ viewport: { width: size, height: size } });
      await page.setContent(`<style>body{margin:0}svg{display:block}</style>${drawing}`);
      await page.screenshot({ path: file, omitBackground: true });
    }),
  );
} finally {
  await browser.close();
}
