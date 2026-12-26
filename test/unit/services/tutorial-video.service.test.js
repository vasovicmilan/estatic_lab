import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs-extra";
import os from "os";
import path from "path";
import * as svc from "../../../src/services/tutorial-video.service.js";

const guest = undefined;
const user = { permissions: [] };
const partner = { permissions: [], isPartner: true };
const employee = { permissions: [], isEmployee: true };
const admin = { permissions: ["access_admin_panel"] };

const item = (id, audience, order = 1) => ({
  id,
  audience,
  order,
  title: { sr: id, en: id },
  intro: { sr: "", en: "" },
  variants: {
    desktop: { durationSec: 10, files: { sr: `${id}/desktop.sr.mp4`, en: `${id}/desktop.en.mp4` }, poster: `${id}/desktop.jpg` },
    mobile: { durationSec: 10, files: { sr: `${id}/mobile.sr.mp4` }, poster: null },
  },
});

describe("tutorial-video.service", () => {
  let dir;
  const prevDir = process.env.TUTORIALS_DIR;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "tut-"));
    process.env.TUTORIALS_DIR = dir;
    svc.resetTutorialCache();
    const items = [item("a-public", "public"), item("b-user", "user"), item("c-partner", "partner"), item("d-employee", "employee"), item("e-admin", "admin")];
    await fs.writeJson(path.join(dir, "manifest.json"), { items });
    for (const i of items) {
      await fs.outputFile(path.join(dir, i.id, "desktop.sr.mp4"), "x");
      await fs.outputFile(path.join(dir, i.id, "desktop.jpg"), "x");
    }
  });

  afterEach(async () => {
    if (prevDir === undefined) delete process.env.TUTORIALS_DIR;
    else process.env.TUTORIALS_DIR = prevDir;
    svc.resetTutorialCache();
    await fs.remove(dir);
  });

  const ids = async (u) => (await svc.getCatalogForUser(u)).sections.flatMap((s) => s.items.map((i) => i.id));

  it("guest sees only public", async () => assert.deepEqual(await ids(guest), ["a-public"]));
  it("user sees public + user", async () => assert.deepEqual(await ids(user), ["a-public", "b-user"]));
  it("partner sees public + user + partner", async () => assert.deepEqual(await ids(partner), ["a-public", "b-user", "c-partner"]));
  it("employee sees public + user + employee", async () => assert.deepEqual(await ids(employee), ["a-public", "b-user", "d-employee"]));
  it("admin sees everything", async () => assert.equal((await ids(admin)).length, 5));

  it("trainer tutorials: whoever runs club sessions sees them, others do not", () => {
    const trainer = { permissions: ["manage_club_schedule"] };
    assert.equal(svc.canView(trainer, "trainer"), true);
    assert.equal(svc.canView(user, "trainer"), false);
    assert.equal(svc.canView(employee, "trainer"), false);
    assert.equal(svc.canView(admin, "trainer"), true);
  });

  it("canView follows the same rules", () => {
    assert.equal(svc.canView(guest, "user"), false);
    assert.equal(svc.canView(user, "partner"), false);
    assert.equal(svc.canView(partner, "employee"), false);
    assert.equal(svc.canView(admin, "employee"), true);
  });

  it("resolveFile returns the file and its audience for a known entry", async () => {
    const f = await svc.resolveFile({ id: "e-admin", device: "desktop", lang: "sr", kind: "video" });
    assert.equal(f.audience, "admin");
    assert.equal(f.contentType, "video/mp4");
  });

  it("resolveFile rejects unknown ids, devices, languages and missing files", async () => {
    assert.equal(await svc.resolveFile({ id: "nope", device: "desktop", lang: "sr", kind: "video" }), null);
    assert.equal(await svc.resolveFile({ id: "a-public", device: "tv", lang: "sr", kind: "video" }), null);
    assert.equal(await svc.resolveFile({ id: "a-public", device: "desktop", lang: "de", kind: "video" }), null);
    // listed in the manifest but not on disk
    assert.equal(await svc.resolveFile({ id: "a-public", device: "mobile", lang: "sr", kind: "video" }), null);
  });

  it("resolveFile never leaves the tutorials folder, even with a hostile manifest path", async () => {
    const bad = item("evil", "public");
    bad.variants.desktop.files.sr = "../../etc/passwd";
    await fs.writeJson(path.join(dir, "manifest.json"), { items: [bad] });
    svc.resetTutorialCache();
    assert.equal(await svc.resolveFile({ id: "evil", device: "desktop", lang: "sr", kind: "video" }), null);
  });

  it("missing manifest means an empty catalog, not an error", async () => {
    await fs.remove(path.join(dir, "manifest.json"));
    svc.resetTutorialCache();
    assert.equal((await svc.getCatalogForUser(admin)).total, 0);
  });

  it("catalog counts how many tutorials exist in each version, so the page does not promise both", async () => {
    const { stats, total } = await svc.getCatalogForUser(admin);
    assert.equal(total, 5);
    assert.deepEqual(stats, { both: 5, desktopOnly: 0, mobileOnly: 0 });
    const m = await fs.readJson(path.join(dir, "manifest.json"));
    delete m.items[0].variants.mobile;
    await fs.writeJson(path.join(dir, "manifest.json"), m);
    svc.resetTutorialCache();
    assert.deepEqual((await svc.getCatalogForUser(admin)).stats, { both: 4, desktopOnly: 1, mobileOnly: 0 });
  });

  it("poster: per-language cover when present, default cover otherwise; version is exposed", async () => {
    const m = await fs.readJson(path.join(dir, "manifest.json"));
    m.items[0].variants.desktop.posters = { sr: "a-public/desktop.sr.jpg", en: "a-public/desktop.en.jpg" };
    m.items[0].variants.desktop.version = "abc123";
    await fs.writeJson(path.join(dir, "manifest.json"), m);
    await fs.outputFile(path.join(dir, "a-public", "desktop.en.jpg"), "x");
    svc.resetTutorialCache();
    const en = await svc.resolveFile({ id: "a-public", device: "desktop", lang: "en", kind: "poster" });
    assert.ok(en.absPath.endsWith("desktop.en.jpg"));
    // an unknown language falls back to the default poster instead of failing
    const other = await svc.resolveFile({ id: "a-public", device: "desktop", lang: "xx", kind: "poster" });
    assert.ok(other.absPath.endsWith("desktop.jpg"));
    const cat = await svc.getCatalogForUser(guest);
    assert.equal(cat.sections[0].items[0].variants.desktop.posterVersion, "abc123");
  });

  describe("module filter", () => {
    const withModule = (it_, module) => ({ ...it_, module });
    const FEAT = { blog: true, shop: true, booking: false, coupons: true, partners: true };

    it("isModuleActive: no module is always shown; unknown key is hidden; | means any of", () => {
      assert.equal(svc.isModuleActive(undefined, FEAT), true);
      assert.equal(svc.isModuleActive("", FEAT), true);
      assert.equal(svc.isModuleActive("shop", FEAT), true);
      assert.equal(svc.isModuleActive("booking", FEAT), false);
      assert.equal(svc.isModuleActive("booking|shop", FEAT), true);
      assert.equal(svc.isModuleActive("nepostoji", FEAT), false);
    });

    it("the catalogue and the files follow the installation's modules (default test env: all three on)", async () => {
      const items = [item("g-general", "public"), withModule(item("h-shop", "public", 2), "shop"), withModule(item("i-off", "public", 3), "nepostoji")];
      await fs.writeJson(path.join(dir, "manifest.json"), { items });
      for (const i of items) await fs.outputFile(path.join(dir, i.id, "desktop.sr.mp4"), "x");
      svc.resetTutorialCache();
      assert.deepEqual(await ids(guest), ["g-general", "h-shop"]);
      assert.ok(await svc.resolveFile({ id: "h-shop", device: "desktop", lang: "sr", kind: "video" }));
      assert.equal(await svc.resolveFile({ id: "i-off", device: "desktop", lang: "sr", kind: "video" }), null);
    });
  });
});
