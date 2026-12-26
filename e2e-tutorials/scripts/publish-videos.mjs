#!/usr/bin/env node
import fs from "fs-extra";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath } from "url";
import crypto from "crypto";
import { FEATURES } from "../../src/config/features.config.js";
import { loadNarration } from "./lib/narration.mjs";
import { pickCoverShot, renderCover, withCoverBrowser } from "./lib/cover.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REPO = path.resolve(ROOT, "..");
const SCENARIOS_DIR = path.join(ROOT, "scenarios");
const VIDEOS_DIR = path.join(ROOT, "videos");
const LANGS = ["sr", "en"];
const AUDIENCES = ["public", "user", "partner", "employee", "trainer", "admin"];

/**
 * Last step of the pipeline: copies ONLY the finished videos (captions burned into the pixels,
 * merged.<lang>.burned.mp4) into the folder the app serves through role-checked routes
 * (/uputstva - see src/services/tutorial-video.service.js), plus a poster frame and a
 * manifest.json. The folder is deliberately outside src/public (express.static would hand every
 * file to anyone who knows the URL). Default: <repo>/storage/tutorials, override with
 * TUTORIALS_DIR (same variable the app reads) or --out <dir>.
 *
 * Safe to re-run: files are written next to the final name and renamed into place, the manifest
 * is replaced last and atomically, and tutorials that no longer exist are removed (--keep-stale
 * to leave them). A scenario whose video is missing is skipped with a warning, it never produces
 * a half entry.
 */
const args = process.argv.slice(2);
const outArgIdx = args.indexOf("--out");
const OUT_DIR = path.resolve(outArgIdx >= 0 ? args[outArgIdx + 1] : process.env.TUTORIALS_DIR || path.join(REPO, "storage", "tutorials"));
const KEEP_STALE = args.includes("--keep-stale");

async function durationSec(file) {
  const { stdout } = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const s = Number.parseFloat(stdout.trim());
  return Number.isFinite(s) ? Math.round(s) : 0;
}

// Last-resort poster (the cover could not be rendered): a plain video frame, but never a flat grey one -
// the best-scoring of a few frames instead of a fixed second.
async function makePoster(videoFile, posterFile, durationSec) {
  const { frameScore } = await import("./lib/cover.mjs");
  const tmp = `${posterFile}.tmp.jpg`;
  let best = { at: Math.min(2, Math.max(0, durationSec / 4)), score: -1 };
  for (const f of [0.15, 0.3, 0.45, 0.6, 0.75]) {
    const at = durationSec * f;
    const probe = `${posterFile}.probe.jpg`;
    try {
      await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(at), "-i", videoFile, "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", "-q:v", "4", probe]);
      const score = await frameScore(probe);
      if (score > best.score) best = { at, score };
    } catch {}
    await fs.remove(probe).catch(() => {});
  }
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(best.at), "-i", videoFile, "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", "-q:v", "4", tmp]);
  await fs.move(tmp, posterFile, { overwrite: true });
}

async function copyAtomic(src, dest) {
  const tmp = `${dest}.tmp`;
  await fs.copy(src, tmp, { overwrite: true });
  await fs.move(tmp, dest, { overwrite: true });
}

async function publishVariant(baseId, scenarioId, device, ctx) {
  const dir = path.join(VIDEOS_DIR, scenarioId);
  const files = {};
  let firstVideo = null;
  for (const lang of LANGS) {
    const src = path.join(dir, `merged.${lang}.burned.mp4`);
    if (!(await fs.pathExists(src))) continue;
    const rel = `${baseId}/${device}.${lang}.mp4`;
    await copyAtomic(src, path.join(OUT_DIR, rel));
    files[lang] = rel;
    firstVideo ||= src;
  }
  if (!firstVideo) return null;

  const dur = await durationSec(firstVideo);
  // One cover per language (title in that language), built from the step screenshots - which never carry
  // burned-in captions - not from a video frame picked by a fixed second.
  const posters = {};
  const cfg = ctx.covers.scenarios?.[baseId] || {};
  try {
    const shot = await pickCoverShot({ scenarioId, preferredStep: cfg.shot, videoFile: firstVideo, durationSec: dur, workDir: ctx.workDir });
    if (!shot) console.warn(`  [warn] ${scenarioId}: no usable screenshot/frame for the cover - title + icon only`);
    for (const lang of LANGS) {
      const rel = `${baseId}/${device}.${lang}.jpg`;
      await renderCover({
        browser: ctx.browser, workDir: ctx.workDir, outFile: path.join(OUT_DIR, rel), lang, device,
        title: ctx.narration.title?.[lang] || ctx.narration.title?.sr || baseId,
        icon: cfg.icon || ctx.covers.defaultIcon || "play-circle",
        shotFile: shot,
      });
      posters[lang] = rel;
    }
  } catch (e) {
    console.warn(`  [warn] ${scenarioId}: cover not rendered (${e.message.split("\n")[0]}) - falling back to a video frame`);
    try {
      const rel = `${baseId}/${device}.jpg`;
      await makePoster(firstVideo, path.join(OUT_DIR, rel), dur);
      for (const lang of LANGS) posters[lang] = rel;
    } catch (e2) {
      console.warn(`  [warn] ${scenarioId}: poster not created (${e2.message.split("\n")[0]})`);
    }
  }
  const poster = posters.sr || posters.en || null;
  // the version goes into the poster URL: the cover changes -> the address changes -> nobody keeps seeing
  // the old (grey) image for the 24 h a browser/Cloudflare may cache it
  let version = null;
  if (poster) version = crypto.createHash("sha1").update(Object.values(posters).join("|")).update(await fs.readFile(path.join(OUT_DIR, poster))).digest("hex").slice(0, 10);
  return { durationSec: dur, files, poster, posters: Object.keys(posters).length ? posters : undefined, version };
}

async function main() {
  const audienceFile = await fs.readJson(path.join(ROOT, "audience.json"));
  const audience = audienceFile.scenarios || {};
  // which site module a tutorial is about (optional) - the app shows it only where that module is on
  const modules = audienceFile.modules || {};
  const knownFeatures = Object.keys(FEATURES);
  for (const [id, spec] of Object.entries(modules)) {
    const bad = String(spec).split("|").map((m) => m.trim()).filter((m) => !knownFeatures.includes(m));
    if (bad.length) console.warn(`  [warn] audience.json modules: ${id} -> unknown module "${bad.join(", ")}" (allowed: ${knownFeatures.join(", ")}) - this tutorial would be hidden everywhere`);
  }
  const dirs = (await fs.readdir(SCENARIOS_DIR, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  const baseIds = [...new Set(dirs.map((d) => d.replace(/-mobilni$/, "")))];
  const order = Object.keys(audience);
  baseIds.sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
  });

  await fs.ensureDir(OUT_DIR);
  const items = [];
  // What is already published. A scenario whose finished video is missing on THIS machine (videos/ is
  // git-ignored and may simply not be here) keeps its previous published entry and files - publishing
  // must never delete tutorials just because they were not re-rendered in this run.
  const previous = await fs.readJson(path.join(OUT_DIR, "manifest.json")).then((m) => m.items || []).catch(() => []);
  const covers = await fs.readJson(path.join(ROOT, "covers.json")).catch(() => ({ scenarios: {} }));
  await withCoverBrowser(async ({ browser, workDir }) => {

  for (const baseId of baseIds) {
    const variants = {};
    const narration = await loadNarration(baseId).catch(() => ({}));
    const ctx = { browser, workDir, covers, narration };
    const desktop = await publishVariant(baseId, baseId, "desktop", ctx);
    if (desktop) variants.desktop = desktop;
    if (dirs.includes(`${baseId}-mobilni`)) {
      const mobile = await publishVariant(baseId, `${baseId}-mobilni`, "mobile", ctx);
      if (mobile) variants.mobile = mobile;
    }
    if (Object.keys(variants).length === 0) {
      const prev = previous.find((i) => i.id === baseId);
      if (prev && (await fs.pathExists(path.join(OUT_DIR, baseId)))) {
        items.push({ ...prev, module: modules[baseId] ?? prev.module, order: items.length + 1 });
        console.warn(`  [kept] ${baseId}: no new merged.<lang>.burned.mp4 here - the already published version stays`);
      } else {
        console.warn(`  [skip] ${baseId}: no merged.<lang>.burned.mp4 (run the burn step first)`);
      }
      continue;
    }

    let who = audience[baseId];
    if (!AUDIENCES.includes(who)) {
      console.warn(`  [warn] ${baseId}: not listed in audience.json (or invalid) - published as "admin" (visible to administrators only)`);
      who = "admin";
    }
    items.push({
      id: baseId,
      audience: who,
      ...(modules[baseId] ? { module: modules[baseId] } : {}),
      order: items.length + 1,
      title: { sr: narration.title?.sr || baseId, en: narration.title?.en || narration.title?.sr || baseId },
      intro: { sr: narration.intro?.sr || "", en: narration.intro?.en || narration.intro?.sr || "" },
      variants,
    });
    console.log(`  [ok] ${baseId} (${who}${modules[baseId] ? `, modul: ${modules[baseId]}` : ""}): ${Object.keys(variants).join(" + ")}`);
  }
  });

  // Nothing at all to publish (no finished videos here, nothing published before): stop BEFORE touching the
  // output folder - the clean-up below and the manifest write would otherwise erase everything.
  if (items.length === 0) {
    console.error("Nothing to publish: no finished videos (e2e-tutorials/videos/*/merged.<lang>.burned.mp4) and nothing published before. Output folder left untouched.\nRun `npm run tutorials:all` (record + subtitles + burn + publish) first.");
    process.exit(1);
  }

  if (!KEEP_STALE) {
    // "stale" = a folder of a scenario that no longer exists in scenarios/ - NOT one that merely was not
    // rendered in this run
    const keep = new Set(baseIds);
    for (const entry of await fs.readdir(OUT_DIR, { withFileTypes: true })) {
      if (entry.isDirectory() && !keep.has(entry.name)) {
        await fs.remove(path.join(OUT_DIR, entry.name));
        console.log(`  [removed] ${entry.name} (no longer a scenario)`);
      }
    }
  }

  const manifestPath = path.join(OUT_DIR, "manifest.json");
  await fs.writeJson(`${manifestPath}.tmp`, { generatedAt: new Date().toISOString(), items }, { spaces: 2 });
  await fs.move(`${manifestPath}.tmp`, manifestPath, { overwrite: true });

  const perAudience = AUDIENCES.map((a) => `${a}: ${items.filter((i) => i.audience === a).length}`).join(", ");
  console.log(`Published ${items.length} tutorial(s) to ${OUT_DIR}\n  ${perAudience}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
