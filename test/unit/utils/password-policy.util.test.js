import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_BYTES,
  getPasswordProblem,
  isPasswordAcceptable,
} from "../../../src/utils/password-policy.util.js";

describe("password-policy.util", () => {
  it("minimalna dužina je 10", () => {
    assert.equal(PASSWORD_MIN_LENGTH, 10);
  });

  it("prihvata lozinku sa malim slovom, velikim slovom, brojem i dovoljnom dužinom", () => {
    assert.equal(getPasswordProblem("Lozinka1234"), null);
    assert.equal(isPasswordAcceptable("MojaLozinka#2026"), true);
  });

  it("prihvata lozinku od tačno 10 karaktera", () => {
    assert.equal(getPasswordProblem("Abcdefgh12"), null);
  });

  it("odbija prekratku lozinku i navodi dužinu", () => {
    const msg = getPasswordProblem("Abc12345");
    assert.match(msg, /najmanje 10 karaktera/);
    assert.ok(!/malo slovo|veliko slovo|broj/.test(msg), msg);
  });

  it("odbija lozinku bez velikog slova", () => {
    assert.match(getPasswordProblem("lozinka12345"), /veliko slovo/);
  });

  it("odbija lozinku bez malog slova", () => {
    assert.match(getPasswordProblem("LOZINKA12345"), /malo slovo/);
  });

  it("odbija lozinku bez broja", () => {
    assert.match(getPasswordProblem("LozinkaLozinka"), /broj/);
  });

  it("navodi SVA pravila koja lozinka krši u jednoj poruci", () => {
    const msg = getPasswordProblem("abc");
    assert.match(msg, /najmanje 10 karaktera/);
    assert.match(msg, /veliko slovo/);
    assert.match(msg, /broj/);
    assert.ok(!/malo slovo/.test(msg), "malo slovo je ispunjeno");
    assert.match(msg, / i bar jedan broj$/);
  });

  it("srpska slova (č, ć, š, đ, ž) se računaju kao mala i velika slova", () => {
    assert.equal(getPasswordProblem("Šđčćž12345"), null);
    assert.equal(getPasswordProblem("ŠĐČĆŽ12345x"), null);
  });

  it("ćirilica se računa kao slova", () => {
    assert.equal(getPasswordProblem("Лозинка12345"), null);
  });

  it("odbija lozinku koja prelazi 72 bajta (bcrypt odseca ostatak)", () => {
    const ok = "Aa1" + "x".repeat(PASSWORD_MAX_BYTES - 3);
    assert.equal(getPasswordProblem(ok), null);
    assert.match(getPasswordProblem(ok + "x"), /predugačka/);
  });

  it("dugačka lozinka sa višebajtnim slovima se računa u bajtovima", () => {
    // 40 x "š" = 80 bajtova
    assert.match(getPasswordProblem("Aa1" + "š".repeat(40)), /predugačka/);
  });

  it("ne baca grešku za null, undefined ili broj, već ih odbija", () => {
    assert.ok(getPasswordProblem(undefined));
    assert.ok(getPasswordProblem(null));
    assert.ok(getPasswordProblem(12345678901));
  });
});
