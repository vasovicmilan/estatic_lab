import fs from "fs-extra";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath, pathToFileURL } from "url";
import sharp from "sharp";
import { chromium } from "playwright";
import { BRAND } from "./brand.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const REPO = path.resolve(ROOT, "..");
const ICON_CSS = path.join(REPO, "node_modules", "bootstrap-icons", "font", "bootstrap-icons.min.css");

const COPY = {
  sr: { kicker: "Video uputstvo", desktop: "Računar", mobile: "Telefon", brand: BRAND.name },
  en: { kicker: "Video tutorial", desktop: "Computer", mobile: "Phone", brand: BRAND.name },
};

const C = BRAND.cover;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * How "interesting" an image is: mean of the per-channel standard deviations. A blank or loading frame
 * (the grey posters this replaces) is nearly flat, a real page with text, images and colour is not.
 */
export async function frameScore(file) {
  const { channels } = await sharp(file).resize({ width: 320 }).removeAlpha().stats();
  return channels.reduce((n, c) => n + c.stdev, 0) / channels.length;
}

export const MIN_SCORE = 28;

/**
 * The screen that goes on the cover. Order: the step named in covers.json -> the best step screenshot
 * of the scenario (skipping the first one, which is usually the landing page, unless it is all there
 * is) -> the best of a few frames cut from the video. null if nothing usable exists; the cover is then
 * just the title and the icon, which still beats a grey frame.
 */
export async function pickCoverShot({ scenarioId, preferredStep, videoFile, durationSec, workDir }) {
  const manifestFile = path.join(ROOT, "scenarios", scenarioId, "manifest.json");
  const shots = [];
  if (await fs.pathExists(manifestFile)) {
    const manifest = await fs.readJson(manifestFile).catch(() => []);
    for (const step of manifest) {
      const abs = path.join(ROOT, step.screenshot || "");
      if (step.screenshot && (await fs.pathExists(abs))) shots.push({ id: step.id, file: abs });
    }
  }
  if (preferredStep) {
    const hit = shots.find((s) => s.id === preferredStep);
    if (hit) return hit.file;
  }
  const scored = [];
  for (const [i, s] of shots.entries()) scored.push({ ...s, i, score: await frameScore(s.file) });
  const usable = scored.filter((s) => s.score >= MIN_SCORE);
  const pool = usable.filter((s) => s.i > 0).length ? usable.filter((s) => s.i > 0) : usable;
  if (pool.length) return pool.sort((a, b) => b.score - a.score)[0].file;

  if (videoFile && durationSec > 0) {
    let best = null;
    for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const out = path.join(workDir, `frame-${scenarioId}-${f}.jpg`);
      try {
        await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(durationSec * f), "-i", videoFile, "-frames:v", "1", "-q:v", "3", out]);
        const score = await frameScore(out);
        if (score >= MIN_SCORE && (!best || score > best.score)) best = { file: out, score };
      } catch {}
    }
    if (best) return best.file;
  }
  return null;
}

function html({ title, lang, device, icon, shotUrl, brandName }) {
  const t = COPY[lang] || COPY.sr;
  const screen =
    device === "mobile"
      ? `<div class="phone">${shotUrl ? `<img src="${shotUrl}">` : ""}</div>`
      : `<div class="browser"><div class="bar"><i></i><i></i><i></i></div>${shotUrl ? `<img src="${shotUrl}">` : ""}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(ICON_CSS).href}"><style>
*{box-sizing:border-box;margin:0}
body{width:960px;height:540px;overflow:hidden;font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:${C.text};background:linear-gradient(135deg,${C.bgFrom} 0%,${C.bgTo} 100%);position:relative}
.left{position:absolute;left:56px;top:0;bottom:0;width:${shotUrl ? "380px" : "848px"};display:flex;flex-direction:column;justify-content:center;gap:22px}
.kicker{align-self:flex-start;font-size:15px;letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:${C.kickerText};background:${C.kickerBg};border:1px solid ${C.kickerBorder};border-radius:999px;padding:6px 14px}
.icon{width:76px;height:76px;border-radius:20px;background:${C.accent};color:#fff;display:flex;align-items:center;justify-content:center;font-size:40px;box-shadow:0 10px 24px rgba(${C.accentRgb},.35)}
h1{font-family:Fraunces,Georgia,"Times New Roman",serif;font-weight:600;font-size:${title.length > 48 ? 34 : title.length > 30 ? 40 : 46}px;line-height:1.15;letter-spacing:-.01em}
.foot{font-size:16px;color:${C.muted};display:flex;gap:10px;align-items:center}.foot b{color:${C.accent}}
.browser,.phone{position:absolute;background:#fff;overflow:hidden;box-shadow:0 18px 44px rgba(${C.shadowRgb},.28)}
.browser{right:-40px;top:96px;width:480px;height:350px;border-radius:14px 0 0 14px;border:1px solid ${C.frameBorder}}
.browser .bar{height:26px;background:${C.barBg};display:flex;gap:6px;align-items:center;padding-left:12px}.bar i{width:9px;height:9px;border-radius:50%;background:${C.barDot}}
.browser img{width:100%;height:calc(100% - 26px);object-fit:cover;object-position:top left;display:block}
.phone{right:70px;top:48px;width:232px;height:444px;border-radius:30px;border:9px solid ${C.text}}
.phone img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
</style></head><body>
<div class="left"><div class="kicker">${esc(t.kicker)} · ${esc(t[device])}</div><div class="icon"><i class="bi bi-${esc(icon)}"></i></div><h1>${esc(title)}</h1><div class="foot"><b>${esc(brandName || t.brand)}</b></div></div>
${shotUrl ? screen : ""}
</body></html>`;
}

/** Renders one cover to a 960x540 JPEG. `browser` is a shared Playwright browser (launch once, reuse). */
export async function renderCover({ browser, outFile, title, lang, device, icon, shotFile, workDir }) {
  const htmlFile = path.join(workDir, `cover-${path.basename(outFile)}.html`);
  await fs.writeFile(htmlFile, html({ title, lang, device, icon, shotUrl: shotFile ? pathToFileURL(shotFile).href : null }));
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  try {
    await page.goto(pathToFileURL(htmlFile).href);
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(150);
    const tmp = `${outFile}.tmp.jpg`;
    await page.screenshot({ path: tmp, type: "jpeg", quality: 86 });
    await fs.move(tmp, outFile, { overwrite: true });
  } finally {
    await page.close();
  }
}

export async function withCoverBrowser(fn) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "tutorial-covers-"));
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    return await fn({ browser, workDir });
  } finally {
    await browser.close();
    await fs.remove(workDir).catch(() => {});
  }
}
