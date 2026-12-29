import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { COLORS } from "../../../src/presenters/shared/analytics.presenter.js";

// WCAG 2.2 AA: 4.5:1 for text, 3:1 for icons, field borders, focus rings and chart marks.
const TEXT = 4.5;
const SHAPE = 3;

const read = (file) => fs.readFileSync(file, "utf8");
const tokens = Object.fromEntries([...read("src/public/css/variables.css").matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [name, value.trim()]));

function color(value) {
  const raw = value.startsWith("--") ? tokens[value] : value;
  assert.ok(raw, `nema boje ${value} u variables.css`);
  const ref = raw.match(/^var\((--[\w-]+)\)$/);
  if (ref) return color(ref[1]);
  const rgba = raw.match(/^rgba?\(([^)]+)\)$/);
  if (rgba) return rgba[1].split(",").map(Number);
  return [1, 3, 5].map((i) => parseInt(raw.slice(i, i + 2), 16));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(front, back) {
  const under = color(back);
  const [r, g, b, alpha = 1] = color(front);
  const over = [r, g, b].map((v, i) => v * alpha + under[i] * (1 - alpha));
  const [light, dark] = [luminance(over), luminance(under)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function assertContrast(front, back, minimum) {
  const ratio = contrast(front, back);
  assert.ok(ratio >= minimum, `${front} na ${back}: ${ratio.toFixed(2)}, a treba bar ${minimum}`);
}

const ROLES = ["primary", "secondary", "success", "info", "danger"];
const CARD = "#fffdf8";
const PAGE_BACKGROUNDS = ["#ffffff", CARD, "--bs-body-bg", "--bs-light", "--bs-secondary-bg", "--bs-tertiary-bg"];

describe("color contrast of the palette", () => {
  it("calculates like the WCAG formula", () => {
    assert.equal(contrast("#000000", "#ffffff"), 21);
    assert.equal(contrast("#bf6a4d", "#ffffff").toFixed(1), "3.9");
  });

  it("text colors are readable on every light background", () => {
    const text = [
      ...ROLES.map((r) => `--bs-${r}`),
      ...[...ROLES, "warning"].map((r) => `--bs-${r}-text-emphasis`),
      "--brass-text", "--bs-body-color", "--bs-secondary-color", "--bs-tertiary-color", "--bs-link-color", "--bs-link-hover-color", "--bs-code-color",
    ];
    for (const front of text) for (const back of PAGE_BACKGROUNDS) assertContrast(front, back, TEXT);
  });

  it("text on filled buttons and badges is readable, also on hover and press", () => {
    for (const role of ROLES) {
      assertContrast("#ffffff", `--bs-${role}`, TEXT);
      assertContrast("#ffffff", `--${role}-hover`, TEXT);
      assertContrast("#ffffff", `--${role}-active`, TEXT);
    }
    assertContrast("--bs-dark", "--bs-warning", TEXT);
  });

  it("alerts and pale badges are readable", () => {
    for (const role of [...ROLES, "warning"]) assertContrast(`--bs-${role}-text-emphasis`, `--bs-${role}-bg-subtle`, TEXT);
  });

  it("field borders, stars and the focus ring are visible", () => {
    for (const back of ["#ffffff", CARD, "--bs-body-bg", "--bs-light", "--bs-tertiary-bg"]) {
      assertContrast("--input-border", back, SHAPE);
      assertContrast("--brass-mark", back, SHAPE);
      assertContrast("--focus-outline", back, SHAPE);
    }
  });

  it("chart colors stand out from the card", () => {
    for (const value of Object.values(COLORS)) assertContrast(value, CARD, SHAPE);
  });

  it("each -rgb token matches its color", () => {
    const names = Object.keys(tokens).filter((name) => name.endsWith("-rgb"));
    assert.ok(names.length > 8);
    for (const name of names) assert.deepEqual(tokens[name].split(",").map(Number), color(name.replace("-rgb", "")), name);
  });

  it("Bootstrap is built with the same colors", () => {
    const pairs = [...read("src/assets/scss/custom-bootstrap.scss").matchAll(/^\$(\w+): (#\w+);/gm)];
    assert.ok(pairs.length >= 7);
    for (const [, name, value] of pairs) assert.equal(value, tokens[`--bs-${name}`], name);
  });
});

describe("color contrast in e-mails", () => {
  const files = fs
    .readdirSync("src/views/emails")
    .map((name) => path.join("src/views/emails", name))
    .concat("src/utils/email-content.util.js", "src/utils/campaign-content.util.js");

  // Light text stands on a button or on the dark voucher card; every other text color
  // must be readable on the darkest light background the e-mails use.
  it("grey and colored text is readable", () => {
    for (const file of files) {
      for (const [, value] of read(file).matchAll(/[^-]color:\s*(#[0-9a-f]{6})/gi)) {
        const isLight = contrast(value, "--bs-dark") >= 6;
        if (!isLight) assertContrast(value, "#f3ece0", TEXT);
        else assert.ok(contrast(value, "#ffffff") < 2.3, `${file}: ${value} je preblede za svetlu, a pretamno za tamnu pozadinu`);
      }
    }
  });
});
