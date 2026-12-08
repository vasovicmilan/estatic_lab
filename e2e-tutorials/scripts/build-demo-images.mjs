// Crta demo slike za tutorijale (usluge, proizvodi, paket, blog, kategorija, ekspert, saradnik)
// u bojama iz brand.json i snima ih u e2e-tutorials/fixtures/images/*.jpg.
// Pokretanje: node e2e-tutorials/scripts/build-demo-images.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const brand = JSON.parse(fs.readFileSync(path.join(root, "brand.json"), "utf8"));
const OUT = path.join(root, "fixtures", "images");
const c = brand.cover;
const P = {
  cream: c.bgFrom, sand: c.bgTo, clay: c.accent, deep: c.kickerText, blush: c.kickerBg, line: c.kickerBorder,
  ink: c.text, sage: "#8a9a7b", leaf: "#5f7056", dark: "#2f3a2b", white: "#fffdf9",
};

const fontFile = path.resolve(root, "../src/public/fonts/web/fraunces-latin-opsz-italic.woff2");
const fontCss = fs.existsSync(fontFile)
  ? `@font-face{font-family:"Brand";src:url(data:font/woff2;base64,${fs.readFileSync(fontFile).toString("base64")})}`
  : "";

// ---------- sitni delovi ----------
const rect = (x, y, w, h, r, fill, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
const circle = (x, y, r, fill, extra = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
const pathD = (d, fill = "none", extra = "") => `<path d="${d}" fill="${fill}" ${extra}/>`;
const stroke = (color, width) => `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
const shadow = (x, y, rx) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${rx * 0.11}" fill="${P.ink}" opacity="0.13" filter="url(#soft)"/>`;
const spark = (x, y, s, fill = P.clay) =>
  `<path transform="translate(${x} ${y}) scale(${s / 10}) translate(-10 -10)" d="M10 1C10 6 15 8 19 8C15 8 10 10 10 19C10 10 5 8 1 8C5 8 10 6 10 1Z" fill="${fill}"/>`;
const leafShape = (x, y, len, angle, fill = P.leaf) =>
  `<g transform="translate(${x} ${y}) rotate(${angle})">${pathD(`M0 0C${len * 0.3} ${-len * 0.28} ${len * 0.75} ${-len * 0.24} ${len} 0C${len * 0.75} ${len * 0.24} ${len * 0.3} ${len * 0.28} 0 0Z`, fill)}${pathD(`M4 0H${len * 0.85}`, "none", stroke(P.cream, 2) + ' opacity="0.5"')}</g>`;
const sprig = (x, y, s, angle = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})">${pathD("M0 0C20 -80 10 -170 50 -260", "none", stroke(P.leaf, 5))}${[
    [8, -50, -150], [14, -80, -25], [18, -125, -145], [22, -160, -30], [32, -205, -135], [38, -225, -45], [50, -260, -85],
  ].map(([px, py, a], i) => leafShape(px, py, 78, a, i % 2 ? P.sage : P.leaf)).join("")}</g>`;
const dropper = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">
  ${shadow(0, 232, 150)}
  ${rect(-105, -60, 210, 290, 46, P.clay)}
  ${rect(-105, -60, 56, 290, 28, P.white, 'opacity="0.16"')}
  ${rect(-74, 25, 148, 130, 14, P.cream)}
  ${spark(0, 62, 15)}
  ${rect(-44, 96, 88, 9, 4, P.deep)}${rect(-30, 118, 60, 7, 3, P.line)}
  ${rect(-48, -108, 96, 52, 10, P.dark)}
  ${rect(-34, -190, 68, 86, 30, P.dark)}
</g>`;
const jar = (x, y, s, body = P.blush) => `<g transform="translate(${x} ${y}) scale(${s})">
  ${shadow(0, 112, 170)}
  ${rect(-140, -30, 280, 140, 42, body)}
  ${rect(-140, -30, 62, 140, 30, P.white, 'opacity="0.35"')}
  ${rect(-150, -92, 300, 66, 20, P.dark)}
  ${spark(0, 24, 17)}
  ${rect(-52, 56, 104, 8, 4, P.deep)}
</g>`;
const towel = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">
  ${shadow(0, 92, 190)}
  ${rect(-170, 22, 340, 70, 34, P.white)}${rect(-170, 56, 340, 8, 4, P.line)}
  ${rect(-150, -46, 300, 70, 34, P.sand, `stroke="${P.line}" stroke-width="3"`)}${rect(-150, -14, 300, 8, 4, P.clay, 'opacity="0.45"')}
</g>`;
const stones = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">
  ${shadow(0, 106, 190)}
  <ellipse cx="0" cy="62" rx="165" ry="52" fill="${P.dark}"/>
  <ellipse cx="8" cy="-26" rx="122" ry="42" fill="${P.leaf}"/>
  <ellipse cx="-6" cy="-98" rx="84" ry="34" fill="${P.sage}"/>
  <ellipse cx="-2" cy="-152" rx="46" ry="23" fill="${P.clay}"/>
</g>`;

// ---------- lice u profilu (usluge) ----------
const face = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">
  ${pathD("M-60 -230C60 -250 150 -170 148 -62C147 -30 165 -8 188 28C196 42 186 52 160 55C166 72 160 86 146 92C158 104 152 122 132 126C142 168 112 192 66 186C34 182 8 190 4 215L2 300H-150L-146 150C-212 90 -232 -30 -190 -118C-164 -184 -120 -220 -60 -230Z", "#e8bea6")}
  ${pathD("M-70 -246C55 -272 150 -200 155 -92C90 -118 40 -150 12 -192C-2 -118 -62 -62 -120 -52C-82 10 -104 96 -150 150C-238 70 -262 -62 -196 -158C-164 -206 -122 -238 -70 -246Z", P.deep)}
  ${circle(-184, -170, 74, P.deep)}
  ${pathD("M84 -34q26 16 52 2", "none", stroke(P.ink, 7))}
  ${pathD("M80 -72q32 -18 66 -4", "none", stroke(P.deep, 7))}
  ${pathD("M104 106q20 8 38 -2", "none", stroke(P.deep, 8))}
  ${circle(62, 48, 30, P.clay, 'opacity="0.28"')}
</g>`;

// ---------- scene (platno W×H, motiv u sredini da preživi isecanje na karticama) ----------
const scenes = {
  // pozadina naslovne strane: sajt je zatamni i preko leve strane ispiše beli tekst,
  // zato je leva polovina mirna, a sadržaj prostorije je desno i malo ispod sredine
  hero: [1600, 900, () =>
    `${rect(0, 0, 1600, 900, 0, "#a9806a")}${rect(0, 690, 1600, 210, 0, "#7d5a47")}` +
    // lučni prozor i polica
    `${pathD("M905 600V300C905 190 985 120 1090 120C1195 120 1275 190 1275 300V600Z", P.sand)}${pathD("M1090 122V600M905 330H1275", "none", stroke("#d2b19c", 10))}` +
    `${rect(1330, 300, 220, 14, 7, P.deep)}${jar(1385, 262, 0.34, P.white)}${jar(1475, 268, 0.28, P.blush)}` +
    // sto za tretmane
    `${shadow(1010, 800, 440)}${rect(660, 640, 26, 150, 10, P.dark)}${rect(1300, 640, 26, 150, 10, P.dark)}` +
    `${rect(600, 575, 790, 80, 34, P.white)}${rect(610, 625, 770, 46, 20, P.clay)}${rect(640, 530, 190, 62, 31, P.blush)}` +
    `${towel(1210, 540, 0.62)}${stones(1465, 730, 0.62)}${sprig(1505, 690, 1.5, 14)}${sprig(560, 780, 0.9, -20)}${spark(820, 250, 30)}${spark(870, 330, 14, P.sage)}`],
  "usluga-tretman-lica": [1200, 900, (W, H) =>
    `${circle(600, 430, 330, P.blush)}${face(570, 450, 1.15)}${[[870, 250, 1], [930, 350, 0.7], [850, 420, 0.5]].map(([x, y, k]) => pathD(`M${x} ${y - 46 * k}C${x + 34 * k} ${y} ${x + 34 * k} ${y + 34 * k} ${x} ${y + 34 * k}C${x - 34 * k} ${y + 34 * k} ${x - 34 * k} ${y} ${x} ${y - 46 * k}Z`, P.clay, 'opacity="0.85"')).join("")}${sprig(230, 800, 1.35, -14)}${jar(955, 690, 0.62, P.white)}`],
  "usluga-hifu": [1200, 900, () =>
    `${circle(600, 440, 330, P.blush)}${face(430, 460, 1.1)}${[70, 125, 180].map((r, i) => pathD(`M${835} ${470 - r}A${r} ${r} 0 0 0 ${835} ${470 + r}`, "none", stroke(P.clay, 12) + ` opacity="${0.9 - i * 0.24}"`)).join("")}<g transform="translate(945 470) rotate(24)">${rect(-52, -70, 104, 140, 40, P.dark)}${rect(-30, 60, 60, 250, 28, P.white, `stroke="${P.line}" stroke-width="3"`)}${rect(-70, -34, 28, 68, 12, P.clay)}${circle(0, 112, 11, P.clay)}</g>${spark(240, 220, 34)}${spark(300, 300, 16, P.sage)}`],
  "usluga-laser": [1200, 900, () =>
    `${circle(600, 430, 330, P.blush)}${pathD("M130 640C300 560 470 600 640 590C820 580 950 520 1080 540C1100 600 1080 670 1000 680C820 700 700 760 520 755C370 750 240 760 150 780Z", "#e8bea6")}${shadow(600, 800, 420)}<g transform="translate(650 330) rotate(-32)">${rect(-90, -70, 180, 140, 44, P.dark)}${rect(60, -46, 280, 92, 42, P.white, `stroke="${P.line}" stroke-width="3"`)}${rect(-118, -42, 34, 84, 12, P.clay)}${circle(150, 0, 12, P.clay)}</g>${[0, 1, 2, 3, 4].map((i) => pathD(`M${548 + i * 6} ${372 + i * 22}L${430 + i * 30} 590`, "none", stroke(P.clay, 6) + ' opacity="0.55" stroke-dasharray="4 18"')).join("")}${[0, 1, 2, 3, 4].map((i) => spark(425 + i * 36, 600 + (i % 2) * 14, 13)).join("")}${sprig(1010, 420, 1, 24)}`],
  "usluga-masaza": [1200, 900, () =>
    `${circle(600, 410, 330, P.blush)}${stones(600, 560, 1.35)}${sprig(270, 770, 1.4, -22)}${sprig(930, 770, 1.1, 30)}${towel(935, 720, 0.7)}${spark(600, 190, 30)}`],
  "proizvod-serum": [1200, 1200, () =>
    `${circle(600, 560, 390, P.blush)}${rect(230, 880, 740, 70, 18, P.white)}${sprig(300, 880, 1.45, -16)}${dropper(600, 640, 1.2)}${circle(850, 840, 44, P.sand, `stroke="${P.line}" stroke-width="4"`)}${circle(912, 862, 24, P.clay)}`],
  "proizvod-cetkica": [1200, 1200, () =>
    `${circle(600, 580, 390, P.blush)}${shadow(610, 925, 320)}<g transform="translate(600 600) rotate(38)">${rect(-34, 40, 68, 390, 34, P.dark)}${rect(-46, -50, 92, 120, 14, P.line)}${rect(-46, -6, 92, 10, 4, P.clay)}${pathD("M-46 -50C-120 -190 -90 -320 0 -360C90 -320 120 -190 46 -50Z", P.clay)}${[-34, -12, 12, 34].map((dx) => pathD(`M${dx * 0.8} -66Q${dx * 2.1} -200 ${dx * 0.5} -320`, "none", stroke(P.white, 4) + ' opacity="0.45"')).join("")}</g>${jar(320, 860, 0.7, P.white)}`],
  "proizvod-krema": [1200, 1200, () =>
    `${circle(600, 560, 390, P.blush)}${rect(220, 860, 760, 76, 18, P.white)}${sprig(900, 860, 1.5, 20)}${jar(560, 730, 1.55)}${spark(330, 390, 36)}${spark(400, 480, 18, P.sage)}`],
  "proizvod-masina": [1200, 1200, () =>
    `${circle(600, 570, 400, P.blush)}${shadow(600, 962, 330)}${rect(340, 260, 520, 680, 46, P.white, `stroke="${P.line}" stroke-width="5"`)}${rect(340, 260, 520, 150, 46, P.sand)}${rect(390, 305, 190, 62, 14, P.dark)}${circle(690, 336, 30, P.clay)}${circle(780, 336, 30, P.sage)}${circle(600, 665, 180, P.dark)}${circle(600, 665, 138, P.sage)}${pathD("M470 690C530 640 590 735 660 690C700 665 725 680 735 695C720 765 665 803 600 803C535 803 485 760 470 690Z", P.leaf)}${circle(545, 610, 24, P.white, 'opacity="0.6"')}${rect(390, 930, 60, 34, 8, P.dark)}${rect(750, 930, 60, 34, 8, P.dark)}`],
  paket: [1200, 900, () =>
    `${circle(600, 420, 330, P.blush)}${shadow(600, 760, 330)}${rect(360, 430, 480, 320, 26, P.clay)}${rect(330, 360, 540, 100, 22, P.deep)}${rect(562, 360, 76, 390, 0, P.cream)}${pathD("M600 358C520 230 420 250 450 320C475 372 555 360 600 358ZM600 358C680 230 780 250 750 320C725 372 645 360 600 358Z", P.cream, `stroke="${P.line}" stroke-width="4"`)}${sprig(255, 750, 1.2, -20)}${stones(945, 690, 0.55)}${spark(870, 215, 34)}${spark(310, 260, 20, P.sage)}`],
  kategorija: [1200, 900, () =>
    `${circle(600, 430, 340, P.blush)}${rect(180, 700, 840, 56, 18, P.white)}${sprig(250, 700, 1.3, -12)}${dropper(440, 470, 0.98)}${jar(710, 610, 0.8, P.white)}${towel(930, 635, 0.66)}${spark(800, 250, 34)}`],
  "blog-nega-koze": [1600, 900, () =>
    `${circle(1130, 330, 300, P.blush)}${rect(1000, 90, 300, 430, 150, P.white, `stroke="${P.clay}" stroke-width="12"`)}${pathD("M1050 250L1150 150M1050 330L1220 160", "none", stroke(P.line, 12))}${rect(0, 690, 1600, 210, 0, P.sand)}${rect(0, 690, 1600, 10, 0, P.line)}${sprig(250, 700, 1.7, -14)}${dropper(560, 468, 0.96)}${jar(830, 590, 0.9, P.blush)}${towel(1180, 605, 0.92)}${sprig(1450, 700, 1.15, 22)}${spark(780, 230, 40)}${spark(860, 310, 20, P.sage)}`],
  ekspert: [900, 1100, () =>
    `${circle(450, 470, 330, P.blush)}${pathD("M120 1100C130 840 270 750 450 750C630 750 770 840 780 1100Z", P.leaf)}${pathD("M345 765L450 905L555 765L520 740H380Z", P.white)}${rect(396, 600, 108, 170, 50, "#dcae95")}${circle(450, 250, 90, P.deep)}${pathD("M255 500C250 330 330 250 450 250C570 250 650 330 645 500C648 600 625 660 590 690H310C275 660 252 600 255 500Z", P.deep)}<ellipse cx="450" cy="500" rx="140" ry="172" fill="#e8bea6"/>${pathD("M308 470C310 350 385 318 470 318C545 322 592 380 592 462C505 458 440 425 408 372C390 420 355 455 308 470Z", P.deep)}${pathD("M377 500q20 14 42 0M481 500q20 14 42 0", "none", stroke(P.ink, 7))}${pathD("M410 590q40 30 80 0", "none", stroke(P.deep, 9))}${circle(368, 560, 24, P.clay, 'opacity="0.28"')}${circle(532, 560, 24, P.clay, 'opacity="0.28"')}${spark(600, 900, 22, P.white)}`],
  saradnik: [1200, 900, () =>
    `${circle(600, 430, 340, P.blush)}${rect(190, 720, 820, 52, 16, P.white)}<g transform="translate(450 500)">${pathD("M-45 -250H45V-110L160 160C180 205 150 220 110 220H-110C-150 220 -180 205 -160 160L-45 -110Z", P.white, `stroke="${P.dark}" stroke-width="10" stroke-linejoin="round"`)}${pathD("M-108 45C-40 10 40 85 108 45L148 160C160 195 140 205 105 205H-105C-140 205 -160 195 -148 160Z", P.clay)}${rect(-60, -272, 120, 30, 10, P.dark)}${circle(-20, 110, 18, P.white, 'opacity="0.7"')}${circle(40, 150, 11, P.white, 'opacity="0.7"')}</g><g transform="translate(720 560)">${rect(-55, -180, 110, 340, 54, P.white, `stroke="${P.dark}" stroke-width="10"`)}${rect(-44, -20, 88, 168, 42, P.sage)}${rect(-72, -200, 144, 30, 10, P.dark)}</g>${sprig(880, 720, 1.35, 18)}${spark(300, 240, 34)}`],
  naslovna: [1200, 630, () =>
    `${circle(600, 315, 250, P.blush)}${sprig(190, 600, 1.2, -16)}${sprig(1010, 600, 1.2, 18)}${spark(600, 220, 52)}<text x="600" y="395" text-anchor="middle" font-family="Brand, Georgia, serif" font-style="italic" font-size="108" fill="${P.ink}">${brand.name}</text>`],
};

function svg(name) {
  const [W, H, draw] = scenes[name];
  const mark = name === "naslovna" || name === "ekspert" || name === "hero" ? "" :
    `<text x="${W / 2}" y="${H - 38}" text-anchor="middle" font-family="Brand, Georgia, serif" font-style="italic" font-size="34" fill="${P.deep}" opacity="0.75">${brand.name}</text>`;
  return { W, H, markup: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${P.cream}"/><stop offset="1" stop-color="${P.sand}"/></linearGradient>
    <filter id="soft" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="9"/></filter></defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>${draw(W, H)}${mark}</svg>` };
}

fs.mkdirSync(OUT, { recursive: true });
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage();
for (const name of Object.keys(scenes)) {
  const { W, H, markup } = svg(name);
  await page.setViewportSize({ width: W, height: H });
  await page.setContent(`<style>${fontCss}html,body{margin:0}svg{display:block}</style>${markup}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: "jpeg", quality: 88 });
}
await browser.close();
console.log(`Snimljeno ${Object.keys(scenes).length} slika u ${OUT}`);
