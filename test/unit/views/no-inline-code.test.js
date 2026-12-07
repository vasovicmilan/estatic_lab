import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Pravilo projekta: u šablonima nema inline skripti, inline rukovalaca događaja (onclick, onchange...) ni
// inline stilova. Tako Content-Security-Policy može da radi bez 'unsafe-inline' u script-src
// (config/helmet.config.js), a XSS koji ubaci <script> ili onerror= ne može da se izvrši.
// E-poruke (views/emails) su izuzete: klijenti e-pošte ne podržavaju spoljne stilove, a CSP se tamo ne primenjuje.

const VIEWS = path.resolve("src/views");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : p.endsWith(".ejs") ? [p] : [];
  });
}

const files = walk(VIEWS)
  .filter((f) => !path.relative(VIEWS, f).startsWith("emails" + path.sep))
  .map((f) => ({ name: path.relative(VIEWS, f), src: fs.readFileSync(f, "utf8") }));

// uklanja EJS komentare, da primeri u komentarima ne bi bili lažni pogoci
const strip = (src) => src.replace(/<%#[\s\S]*?%>/g, "");

function offenders(re) {
  return files.filter(({ src }) => re.test(strip(src))).map(({ name }) => name);
}

describe("view templates - no inline code (CSP without 'unsafe-inline')", () => {
  it("nema <script> bloka bez src, osim podataka (type=application/json ili ld+json)", () => {
    const bad = [];
    for (const { name, src } of files) {
      const re = /<script\b([^>]*)>/gi;
      let m;
      while ((m = re.exec(strip(src)))) {
        const attrs = m[1];
        if (/\bsrc\s*=/.test(attrs)) continue;
        if (/type\s*=\s*["'](application\/json|application\/ld\+json)["']/i.test(attrs)) continue;
        bad.push(name);
      }
    }
    assert.deepEqual(bad, []);
  });

  it("nema inline rukovalaca događaja (onclick=, onchange=, onsubmit=, onload=...)", () => {
    assert.deepEqual(offenders(/\son[a-z]+\s*=\s*["']/i), []);
  });

  it("nema javascript: linkova", () => {
    assert.deepEqual(offenders(/(href|action|formaction)\s*=\s*["']\s*javascript:/i), []);
  });

  it("nema <style> bloka", () => {
    assert.deepEqual(offenders(/<style\b/i), []);
  });

  it("nema style=\"...\" atributa (koristi klase iz public/css/utilities.css)", () => {
    assert.deepEqual(offenders(/\sstyle\s*=\s*["']/i), []);
  });
});

// Isto pravilo važi za HTML koji se sastavlja u JavaScript-u: prezenteri (admin tabele i detalji) i
// skripte u public/js. style-src u CSP-u nema 'unsafe-inline', pa bi atribut style="..." ili <style> koji
// skripta ubaci bio blokiran. Izgled se menja klasama ili preko element.style.x (CSSOM), što CSP dozvoljava.
// Izuzeti su sadržaj e-poruka i kampanja (e-pošta ne podržava spoljne stilove, a CSP se tamo ne primenjuje).
function walkJs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walkJs(p) : p.endsWith(".js") && !p.endsWith(".min.js") ? [p] : [];
  });
}

describe("JS-generated HTML - no inline styles (style-src without 'unsafe-inline')", () => {
  const roots = ["src/presenters", "src/public/js"].map((r) => path.resolve(r));
  const jsFiles = roots.flatMap(walkJs).map((f) => ({ name: path.relative(process.cwd(), f), src: fs.readFileSync(f, "utf8") }));

  const hits = (re) => jsFiles.filter(({ src }) => re.test(src)).map(({ name }) => name);

  it("nema style=\"...\" atributa u HTML stringovima", () => {
    assert.deepEqual(hits(/\sstyle\s*=\s*["'\\]/i), []);
  });

  it("nema <style> elementa koji skripta ubacuje", () => {
    assert.deepEqual(hits(/createElement\(\s*["']style["']\s*\)|<style\b/i), []);
  });

  it("nema setAttribute(\"style\", ...) niti style u objektu atributa", () => {
    assert.deepEqual(hits(/setAttribute\(\s*["']style["']|\bstyle\s*:\s*[`"']/), []);
  });
});
