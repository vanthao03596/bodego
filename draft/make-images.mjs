// Draws the pictures of the sample shop: node make-images.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire("/")("playwright");

const C = {
  trang: "#efe9dc",
  be: "#cdb892",
  xanh: "#8a9a7b",
  dat: "#b5694a",
  cham: "#3a4a72",
  den: "#3c3d42",
  hong: "#cf9d94",
  nau: "#7b5a41",
};
const dark = (hex, by = 0.82) =>
  "#" +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(hex.slice(i, i + 2), 16) * by)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
const buttons = (x, from, to, n, c) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<circle cx="${x}" cy="${from + ((to - from) * i) / (n - 1)}" r="3.4" fill="${c}"/>`,
  ).join("");
const folds = (d, c) =>
  `<g fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round" opacity=".45">${d.map((one) => `<path d="${one}"/>`).join("")}</g>`;

// Each is drawn on a field of 400 by 500.
const kinds = {
  somi: (
    c,
  ) => `<path d="M140 110 L92 138 L58 236 L104 254 L118 214 L116 410 Q200 424 284 410 L282 214 L296 254 L342 236 L308 138 L260 110 Q200 146 140 110Z" fill="${c}"/>
    <path d="M160 106 Q200 148 240 106 L226 98 Q200 116 174 98Z" fill="${dark(c, 0.72)}"/>
    <path d="M160 104 L200 150 L182 168 L146 116Z M240 104 L200 150 L218 168 L254 116Z" fill="${dark(c, 0.93)}"/>
    <path d="M200 150 V417" stroke="${dark(c)}" stroke-width="2.5"/>${buttons(208, 180, 392, 6, dark(c, 0.68))}
    ${folds(["M146 250 Q140 320 148 392", "M252 240 Q262 320 250 390", "M170 330 Q166 370 172 404"], dark(c))}
    <path d="M118 214 L122 176 M282 214 L278 176" stroke="${dark(c)}" stroke-width="2.5" fill="none"/>`,
  dai: (
    c,
  ) => `<path d="M140 104 L98 130 L52 330 L92 342 L122 220 L118 410 Q200 424 282 410 L278 220 L308 342 L348 330 L302 130 L260 104 Q200 140 140 104Z" fill="${c}"/>
    <path d="M160 100 Q200 142 240 100 L226 92 Q200 110 174 92Z" fill="${dark(c, 0.72)}"/>
    <path d="M160 98 L200 144 L182 162 L146 110Z M240 98 L200 144 L218 162 L254 110Z" fill="${dark(c, 0.93)}"/>
    <path d="M200 144 V417" stroke="${dark(c)}" stroke-width="2.5"/>${buttons(208, 176, 392, 7, dark(c, 0.68))}
    <path d="M56 314 L96 326 M344 314 L304 326" stroke="${dark(c)}" stroke-width="3"/><path d="M228 196 h34 v40 l-17 8 l-17 -8z" fill="${dark(c, 0.93)}"/>
    ${folds(["M146 260 Q140 330 148 392", "M256 270 Q262 330 252 390", "M92 200 Q80 250 76 300", "M308 200 Q320 250 324 300"], dark(c))}`,
  dam: (
    c,
  ) => `<path d="M150 82 L136 150 Q134 190 152 214 L92 432 Q200 456 308 432 L248 214 Q266 190 264 150 L250 82 L232 82 Q200 132 168 82Z" fill="${c}"/>
    <path d="M152 214 Q200 226 248 214 L246 200 Q200 212 154 200Z" fill="${dark(c, 0.84)}"/>
    ${folds(["M170 232 Q146 330 134 430", "M200 236 V442", "M230 232 Q254 330 266 430", "M184 236 Q172 340 166 436", "M216 236 Q228 340 234 436"], dark(c))}`,
  quan: (
    c,
  ) => `<path d="M138 80 H262 L268 130 L296 430 H224 L200 200 L176 430 H104 L132 130Z" fill="${c}"/>
    <path d="M138 80 H262 L264 104 H136Z" fill="${dark(c, 0.86)}"/><path d="M190 92 q-14 40 -8 56 M210 92 q14 40 8 56" stroke="${dark(c, 0.7)}" stroke-width="4" fill="none" stroke-linecap="round"/>
    ${folds(["M150 150 Q138 290 132 420", "M250 150 Q262 290 268 420", "M200 110 V196"], dark(c))}`,
  short: (
    c,
  ) => `<path d="M122 140 H278 L306 344 H216 L200 236 L184 344 H94Z" fill="${c}"/><path d="M122 140 H278 L281 164 H119Z" fill="${dark(c, 0.86)}"/>
    <path d="M192 152 q-12 34 -6 50 M208 152 q12 34 6 50" stroke="${dark(c, 0.7)}" stroke-width="4" fill="none" stroke-linecap="round"/>${folds(["M140 190 Q128 270 124 334", "M260 190 Q272 270 276 334"], dark(c))}`,
  vay: (
    c,
  ) => `<path d="M144 100 H256 L320 414 Q200 440 80 414Z" fill="${c}"/><path d="M144 100 H256 L261 124 H139Z" fill="${dark(c, 0.86)}"/>
    ${folds(["M164 134 Q138 280 122 414", "M188 134 Q176 290 172 424", "M212 134 Q224 290 228 424", "M236 134 Q262 280 278 414"], dark(c))}`,
};
const ground = (id, a, b) =>
  `<defs><linearGradient id="${id}" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><filter id="s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="9" stdDeviation="9" flood-color="#4a3f2c" flood-opacity=".28"/></filter></defs>`;
const hanger = (y) =>
  `<path d="M200 ${y - 44} q-2 -18 12 -18 q14 0 12 14 q-2 10 -24 18 V${y - 18} L128 ${y + 14} M200 ${y - 18} L272 ${y + 14}" fill="none" stroke="#6b5a45" stroke-width="5" stroke-linecap="round"/>`;
const single = (kind, color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" width="800" height="1000">${ground("g", "#ece8df", "#dcd5c6")}<rect width="400" height="500" fill="url(#g)"/><g filter="url(#s)">${kinds[kind](C[color])}</g></svg>`;

const onRack = (list) =>
  list
    .map(
      ([kind, color, x, s]) =>
        `<g transform="translate(${x} 96) scale(${s})" filter="url(#s)">${hanger(96)}${kinds[kind](C[color])}</g>`,
    )
    .join("");
const rack = (list, a, b) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 1000" width="1500" height="1000">${ground("g", a, b)}<rect width="1500" height="1000" fill="url(#g)"/><path d="M0 0 H620 L240 1000 H0Z" fill="#fff" opacity=".16"/><rect y="138" width="1500" height="11" rx="5" fill="#6b5a45"/>${onRack(list)}</svg>`;
const roll = (x, y, w, c) =>
  `<g filter="url(#s)"><rect x="${x}" y="${y}" width="${w}" height="132" rx="66" fill="${c}"/><ellipse cx="${x + w - 58}" cy="${y + 66}" rx="58" ry="66" fill="${dark(c, 0.88)}"/><ellipse cx="${x + w - 58}" cy="${y + 66}" rx="38" ry="44" fill="none" stroke="${dark(c, 0.72)}" stroke-width="5"/><ellipse cx="${x + w - 58}" cy="${y + 66}" rx="17" ry="20" fill="${dark(c, 0.6)}"/><path d="M${x + 60} ${y + 30} H${x + w - 140} M${x + 40} ${y + 98} H${x + w - 150}" stroke="${dark(c, 0.88)}" stroke-width="4" stroke-linecap="round"/></g>`;
const rolls = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 1000" width="1500" height="1000">${ground("g", "#e7e0d2", "#cfc5b0")}<rect width="1500" height="1000" fill="url(#g)"/><rect y="868" width="1500" height="132" fill="#b79f7c"/><rect y="868" width="1500" height="12" fill="#a08863"/>${roll(170, 738, 1130, C.trang)}${roll(230, 608, 1040, C.xanh)}${roll(190, 478, 1080, C.dat)}${roll(290, 348, 930, C.cham)}${roll(340, 218, 820, C.be)}</svg>`;

const files = {
  "rao-1": rack(
    [
      ["somi", "trang", 130, 1.45],
      ["somi", "xanh", 460, 1.45],
      ["somi", "dat", 790, 1.45],
    ],
    "#efe9dc",
    "#d3c6ab",
  ),
  "rao-2": rack(
    [
      ["dam", "cham", 130, 1.5],
      ["dam", "hong", 450, 1.5],
      ["dam", "be", 770, 1.5],
    ],
    "#e3e6e4",
    "#bcc6c4",
  ),
  vai: rolls,
};
for (const [kind, colors] of Object.entries({
  somi: ["trang", "xanh", "dat"],
  dai: ["cham", "trang", "be"],
  dam: ["hong", "cham"],
  quan: ["be", "den", "nau"],
  short: ["xanh", "be"],
  vay: ["dat", "den"],
}))
  for (const color of colors) files[`${kind}-${color}`] = single(kind, color);
files.trong = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 1000" width="1500" height="1000"><rect width="1500" height="1000" fill="#dcd6ca"/><g fill="none" stroke="#9b9384" stroke-width="16" stroke-linejoin="round" stroke-linecap="round"><rect x="600" y="370" width="300" height="250" rx="26"/><circle cx="690" cy="455" r="28"/><path d="M612 592 L712 510 L780 566 L826 528 L890 586"/></g></svg>`;
files.logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 100" width="840" height="200"><g fill="none" stroke="#3f4a2f" stroke-width="5" stroke-linecap="round"><circle cx="50" cy="50" r="40"/><path d="M50 76 V44 M50 58 Q32 56 30 38 Q48 38 50 58 M50 50 Q68 48 70 28 Q52 30 50 50"/></g><text x="108" y="66" font-family="Lora, Georgia, serif" font-size="48" font-weight="600" fill="#3f4a2f">tiệm linen</text></svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, svg] of Object.entries(files)) {
  const url = await page.evaluate(
    async ({ svg, alpha }) => {
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d").drawImage(img, 0, 0);
      return canvas.toDataURL("image/webp", alpha ? 0.95 : 0.82);
    },
    { svg, alpha: name === "logo" },
  );
  const { writeFile } = await import("node:fs/promises");
  await writeFile(
    new URL(`./images/${name}.webp`, import.meta.url),
    Buffer.from(url.split(",")[1], "base64"),
  );
}
await browser.close();
