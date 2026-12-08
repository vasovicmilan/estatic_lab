import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ratio-"));
process.env.UPLOAD_PUBLIC_PATH = dir;
const { mediaRatioClass, readWebpSize } = await import("../../../src/utils/image-ratio.util.js");

const make = (name, width, height, options = {}, channels = 3) =>
  sharp({ create: { width, height, channels, background: { r: 200, g: 100, b: 80, alpha: 0.5 } } })
    .webp(options)
    .toFile(path.join(dir, "images", name));

describe("mediaRatioClass", () => {
  before(async () => {
    fs.mkdirSync(path.join(dir, "images"));
    await make("square.webp", 800, 800);
    await make("wide.webp", 750, 671);
    await make("lossless.webp", 400, 800, { lossless: true });
    await make("alpha.webp", 800, 600, {}, 4);
  });

  it("čita dimenzije za lossy, lossless i alpha WebP", () => {
    const size = (n) => readWebpSize(fs.readFileSync(path.join(dir, "images", n)).subarray(0, 30));
    assert.deepEqual(size("wide.webp"), { width: 750, height: 671 });
    assert.deepEqual(size("lossless.webp"), { width: 400, height: 800 });
    assert.deepEqual(size("alpha.webp"), { width: 800, height: 600 });
  });

  it("vraća klasu sa korakom 0.02 i istim granicama kao media-viewer.js", () => {
    assert.equal(mediaRatioClass("/images/square.webp"), "mv-r-100");
    assert.equal(mediaRatioClass("/images/wide.webp"), "mv-r-112");
    assert.equal(mediaRatioClass("/images/lossless.webp"), "mv-r-56");
    assert.equal(mediaRatioClass("/images/alpha.webp"), "mv-r-134");
  });

  it("vraća prazno za nepostojeće, spoljne i sumnjive putanje", () => {
    assert.equal(mediaRatioClass("/images/nema.webp"), "");
    assert.equal(mediaRatioClass("https://example.com/x.webp"), "");
    assert.equal(mediaRatioClass("/images/../../etc/passwd"), "");
    assert.equal(mediaRatioClass(null), "");
  });
});
