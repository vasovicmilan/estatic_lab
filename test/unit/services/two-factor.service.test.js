import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import userRepo from "../../../src/repositories/user.repository.js";
import twoFactorService from "../../../src/services/two-factor.service.js";
import { encrypt } from "../../../src/services/crypto.service.js";
import { totpAtStep, getTimeStep, generateTotpSecret } from "../../../src/utils/totp.util.js";

const USER_ID = "64b000000000000000000001";
const ORIGINAL = process.env.ADMIN_2FA_REQUIRED;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ADMIN_2FA_REQUIRED;
  else process.env.ADMIN_2FA_REQUIRED = ORIGINAL;
});

describe("two-factor.service - isRequiredFor", () => {
  it("is required for accounts with admin panel access", () => {
    delete process.env.ADMIN_2FA_REQUIRED;
    assert.equal(twoFactorService.isRequiredFor(["access_admin_panel", "manage_users"]), true);
  });

  it("is not required for ordinary users, employees or partners", () => {
    delete process.env.ADMIN_2FA_REQUIRED;
    assert.equal(twoFactorService.isRequiredFor([]), false);
    assert.equal(twoFactorService.isRequiredFor(["view_own_appointments"]), false);
    assert.equal(twoFactorService.isRequiredFor(undefined), false);
  });

  it("can be switched off with ADMIN_2FA_REQUIRED=false", () => {
    process.env.ADMIN_2FA_REQUIRED = "false";
    assert.equal(twoFactorService.isRequiredFor(["access_admin_panel"]), false);
  });
});

describe("two-factor.service - enrollment", () => {
  it("saves the secret ENCRYPTED and the recovery codes only as hashes after a valid first code", async (t) => {
    const secret = generateTotpSecret();
    const saveMock = t.mock.method(userRepo, "saveTwoFactor", async () => ({}));
    const code = totpAtStep(secret, getTimeStep());

    const codes = await twoFactorService.confirmEnrollment(USER_ID, secret, code);

    assert.equal(codes.length, 8);
    for (const c of codes) assert.match(c, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
    const saved = saveMock.mock.calls[0].arguments[1];
    assert.notEqual(saved.secretEncrypted, secret, "secret must not be stored in the clear");
    assert.equal(saved.recoveryHashes.length, 8);
    for (const h of saved.recoveryHashes) assert.match(h, /^[0-9a-f]{64}$/);
    assert.ok(!saved.recoveryHashes.some((h) => codes.includes(h)), "plain recovery codes are never stored");
    assert.equal(saved.lastStep, getTimeStep(), "the enrollment code counts as used");
  });

  it("does not save anything when the first code is wrong", async (t) => {
    const saveMock = t.mock.method(userRepo, "saveTwoFactor", async () => ({}));
    const result = await twoFactorService.confirmEnrollment(USER_ID, generateTotpSecret(), "000000");
    assert.equal(result, null);
    assert.equal(saveMock.mock.calls.length, 0);
  });
});

describe("two-factor.service - verifyLoginCode", () => {
  function mockState(t, overrides = {}) {
    const secret = overrides.secret || generateTotpSecret();
    t.mock.method(userRepo, "findTwoFactorState", async () => ({
      twoFactor: { enabled: true, secret: encrypt(secret), recoveryCodes: [], lastStep: null, ...overrides.twoFactor },
    }));
    // Brojač neuspeha živi u bazi; ovde ga beležimo u nizu poziva umesto u pravoj bazi.
    overrides.failureMock = t.mock.method(userRepo, "registerTwoFactorFailure", async () => ({ failedAttempts: 1, lockedUntil: null }));
    overrides.clearMock = t.mock.method(userRepo, "clearTwoFactorFailures", async () => ({}));
    return secret;
  }

  it("accepts a current TOTP code and records the step", async (t) => {
    const secret = mockState(t);
    const advance = t.mock.method(userRepo, "advanceTwoFactorStep", async () => true);

    const result = await twoFactorService.verifyLoginCode(USER_ID, totpAtStep(secret, getTimeStep()));

    assert.deepEqual(result, { ok: true, method: "totp" });
    assert.equal(advance.mock.calls[0].arguments[1], getTimeStep());
  });

  it("rejects the same code twice (replay), including a lost race on the atomic update", async (t) => {
    const secret = mockState(t);
    t.mock.method(userRepo, "advanceTwoFactorStep", async () => false);
    const result = await twoFactorService.verifyLoginCode(USER_ID, totpAtStep(secret, getTimeStep()));
    assert.equal(result.ok, false);
  });

  it("rejects a wrong code and never touches the step", async (t) => {
    mockState(t);
    const advance = t.mock.method(userRepo, "advanceTwoFactorStep", async () => true);
    const result = await twoFactorService.verifyLoginCode(USER_ID, "123456");
    assert.equal(result.ok, false);
    assert.equal(advance.mock.calls.length, 0);
  });

  it("accepts a recovery code once, normalised (case, dash, spaces) and reports how many are left", async (t) => {
    t.mock.method(userRepo, "findTwoFactorState", async () => ({ twoFactor: { enabled: true, secret: encrypt(generateTotpSecret()), recoveryCodes: ["a", "b", "c"] } }));
    const consume = t.mock.method(userRepo, "consumeRecoveryCode", async () => true);

    const result = await twoFactorService.verifyLoginCode(USER_ID, "ABCDE-fghjk");

    assert.deepEqual(result, { ok: true, method: "recovery", recoveryLeft: 2 });
    const hashArg = consume.mock.calls[0].arguments[1];
    assert.match(hashArg, /^[0-9a-f]{64}$/);
    // isti kod u drugom zapisu daje isti heš
    await twoFactorService.verifyLoginCode(USER_ID, " abcde fghjk ");
    assert.equal(consume.mock.calls[1].arguments[1], hashArg);
  });

  it("rejects a recovery code that was already used", async (t) => {
    mockState(t);
    t.mock.method(userRepo, "consumeRecoveryCode", async () => false);
    const result = await twoFactorService.verifyLoginCode(USER_ID, "abcde-fghjk");
    assert.equal(result.ok, false);
  });

  it("fails closed when the account has no 2FA configured", async (t) => {
    t.mock.method(userRepo, "findTwoFactorState", async () => ({ twoFactor: { enabled: false } }));
    assert.equal((await twoFactorService.verifyLoginCode(USER_ID, "123456")).ok, false);
  });

  it("registers every wrong code in the database with the 5 / 15 min policy", async (t) => {
    const o = {};
    mockState(t, o);
    await twoFactorService.verifyLoginCode(USER_ID, "111111");
    assert.equal(o.failureMock.mock.calls.length, 1);
    assert.equal(o.failureMock.mock.calls[0].arguments[0], USER_ID);
    assert.deepEqual(o.failureMock.mock.calls[0].arguments[1], { maxFailures: 5, lockMs: 15 * 60 * 1000 });
  });

  it("refuses even a correct code while the lock stored in the database is active", async (t) => {
    const o = { twoFactor: { lockedUntil: new Date(Date.now() + 60_000) } };
    const secret = mockState(t, o);
    const advance = t.mock.method(userRepo, "advanceTwoFactorStep", async () => true);

    const result = await twoFactorService.verifyLoginCode(USER_ID, totpAtStep(secret, getTimeStep()));

    assert.deepEqual(result, { ok: false, locked: true });
    assert.equal(advance.mock.calls.length, 0, "a locked account never reaches the code check");
    assert.equal(o.failureMock.mock.calls.length, 0, "attempts during a lock are not counted again");
    assert.equal(await twoFactorService.isLocked(USER_ID), true);
  });

  it("an expired lock no longer blocks, and a correct code clears the leftovers", async (t) => {
    const o = { twoFactor: { lockedUntil: new Date(Date.now() - 1000), failedAttempts: 0 } };
    const secret = mockState(t, o);
    t.mock.method(userRepo, "advanceTwoFactorStep", async () => true);

    const result = await twoFactorService.verifyLoginCode(USER_ID, totpAtStep(secret, getTimeStep()));

    assert.deepEqual(result, { ok: true, method: "totp" });
    assert.equal(o.clearMock.mock.calls.length, 1);
    assert.equal(await twoFactorService.isLocked(USER_ID), false);
  });

  it("a successful code clears earlier failures stored in the database", async (t) => {
    const o = { twoFactor: { failedAttempts: 4 } };
    const secret = mockState(t, o);
    t.mock.method(userRepo, "advanceTwoFactorStep", async () => true);
    assert.equal((await twoFactorService.verifyLoginCode(USER_ID, totpAtStep(secret, getTimeStep()))).ok, true);
    assert.equal(o.clearMock.mock.calls.length, 1);
  });

  it("a successful code with no earlier failures does not write the failure fields", async (t) => {
    const o = {};
    const secret = mockState(t, o);
    t.mock.method(userRepo, "advanceTwoFactorStep", async () => true);
    await twoFactorService.verifyLoginCode(USER_ID, totpAtStep(secret, getTimeStep()));
    assert.equal(o.clearMock.mock.calls.length, 0);
  });
});

describe("two-factor.service - reset and recovery codes", () => {
  it("reset clears the stored 2FA through the repository", async (t) => {
    const clear = t.mock.method(userRepo, "clearTwoFactor", async () => ({}));
    await twoFactorService.resetForUser(USER_ID);
    assert.equal(clear.mock.calls[0].arguments[0], USER_ID);
  });

  it("regenerating codes needs 2FA to be enabled", async (t) => {
    t.mock.method(userRepo, "replaceRecoveryCodes", async () => ({ modifiedCount: 0 }));
    await assert.rejects(() => twoFactorService.regenerateRecoveryCodes(USER_ID), /nije uključena/);
  });

  it("regenerating codes returns 8 new plain codes and stores only hashes", async (t) => {
    const replace = t.mock.method(userRepo, "replaceRecoveryCodes", async () => ({ modifiedCount: 1 }));
    const codes = await twoFactorService.regenerateRecoveryCodes(USER_ID);
    assert.equal(codes.length, 8);
    assert.equal(replace.mock.calls[0].arguments[1].length, 8);
  });
});
