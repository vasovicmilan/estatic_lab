import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildValidatorHarness } from "../../helpers/validator-harness.js";
import {
  validateRegister,
  validateLogin,
  validateResetPassword,
  validateChangePassword,
  validateSetPassword,
} from "../../../src/middlewares/validators/auth.validator.js";

const WEAK_CASES = [
  ["prekratka", "Abc1234"],
  ["bez velikog slova", "lozinka12345"],
  ["bez malog slova", "LOZINKA12345"],
  ["bez broja", "LozinkaLozinka"],
];

function registerBody(password) {
  return { email: "novi@example.com", password, passwordConfirm: password, firstName: "Marko", lastName: "Markovic" };
}

describe("pravila za lozinku u validatorima", () => {
  for (const [label, weak] of WEAK_CASES) {
    it(`registracija odbija lozinku ${label} i vraća poruku sa pravilima`, async () => {
      const res = await buildValidatorHarness(validateRegister).post("/test").send(registerBody(weak));
      assert.equal(res.status, 400);
      assert.match(res.body.errors.password, /^Lozinka mora imati/);
    });

    it(`reset lozinke odbija lozinku ${label}`, async () => {
      const agent = buildValidatorHarness(validateResetPassword, { path: "/test/:token" });
      const res = await agent.post("/test/tok").send({ newPassword: weak, confirmPassword: weak });
      assert.equal(res.status, 400);
      assert.match(res.body.errors.newPassword, /^Lozinka mora imati/);
    });

    it(`promena lozinke odbija novu lozinku ${label}`, async () => {
      const res = await buildValidatorHarness(validateChangePassword)
        .post("/test").send({ oldPassword: "staraLozinka1", newPassword: weak, confirmPassword: weak });
      assert.equal(res.status, 400);
      assert.match(res.body.errors.newPassword, /^Lozinka mora imati/);
    });

    it(`prvo postavljanje lozinke odbija lozinku ${label}`, async () => {
      const res = await buildValidatorHarness(validateSetPassword).post("/test").send({ newPassword: weak, confirmPassword: weak });
      assert.equal(res.status, 400);
      assert.match(res.body.errors.newPassword, /^Lozinka mora imati/);
    });
  }

  it("sva četiri toka prihvataju lozinku koja ispunjava pravila", async () => {
    const good = "Lozinka1234";
    assert.equal((await buildValidatorHarness(validateRegister).post("/test").send(registerBody(good))).status, 200);
    assert.equal((await buildValidatorHarness(validateResetPassword, { path: "/test/:token" }).post("/test/tok").send({ newPassword: good, confirmPassword: good })).status, 200);
    assert.equal((await buildValidatorHarness(validateChangePassword).post("/test").send({ oldPassword: "stara", newPassword: good, confirmPassword: good })).status, 200);
    assert.equal((await buildValidatorHarness(validateSetPassword).post("/test").send({ newPassword: good, confirmPassword: good })).status, 200);
  });

  it("registracija odbija lozinku dužu od 72 bajta", async () => {
    const res = await buildValidatorHarness(validateRegister).post("/test").send(registerBody("Aa1" + "x".repeat(70)));
    assert.equal(res.status, 400);
    assert.match(res.body.errors.password, /predugačka/);
  });

  it("prijava NE proverava pravila: stariji nalozi sa slabom lozinkom moraju da mogu da se prijave", async () => {
    const res = await buildValidatorHarness(validateLogin).post("/test").send({ email: "stari@example.com", password: "abc" });
    assert.equal(res.status, 200);
  });

  it("promena lozinke ne proverava POSTOJEĆU (staru) lozinku po pravilima", async () => {
    const res = await buildValidatorHarness(validateChangePassword)
      .post("/test").send({ oldPassword: "abc", newPassword: "Lozinka1234", confirmPassword: "Lozinka1234" });
    assert.equal(res.status, 200);
  });
});
