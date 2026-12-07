import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { base32Encode, base32Decode, totpAtStep, verifyTotp, generateTotpSecret, buildOtpauthUri, getTimeStep } from "../../../src/utils/totp.util.js";

// RFC 6238, dodatak B: tajna "12345678901234567890" (ASCII), SHA-1; ovde se uzimaju poslednjih 6 cifara
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("totp.util", () => {
  it("base32 encode/decode round-trips", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 17, 34]);
    assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
    assert.equal(base32Encode(Buffer.from("foobar")), "MZXW6YTBOI");
  });

  it("matches the RFC 6238 SHA-1 test vectors (last 6 digits)", () => {
    const vectors = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ];
    for (const [seconds, expected] of vectors) {
      assert.equal(totpAtStep(RFC_SECRET, Math.floor(seconds / 30)), expected, `t=${seconds}`);
    }
  });

  it("accepts the current code and one step either side, rejects older/newer", () => {
    const timeMs = 1_700_000_000_000;
    const step = getTimeStep(timeMs);
    assert.equal(verifyTotp(RFC_SECRET, totpAtStep(RFC_SECRET, step), { timeMs }), step);
    assert.equal(verifyTotp(RFC_SECRET, totpAtStep(RFC_SECRET, step - 1), { timeMs }), step - 1);
    assert.equal(verifyTotp(RFC_SECRET, totpAtStep(RFC_SECRET, step + 1), { timeMs }), step + 1);
    assert.equal(verifyTotp(RFC_SECRET, totpAtStep(RFC_SECRET, step - 2), { timeMs }), null);
    assert.equal(verifyTotp(RFC_SECRET, totpAtStep(RFC_SECRET, step + 2), { timeMs }), null);
  });

  it("rejects a code from a step that was already used (replay)", () => {
    const timeMs = 1_700_000_000_000;
    const step = getTimeStep(timeMs);
    const code = totpAtStep(RFC_SECRET, step);
    assert.equal(verifyTotp(RFC_SECRET, code, { timeMs, lastUsedStep: step }), null);
    assert.equal(verifyTotp(RFC_SECRET, code, { timeMs, lastUsedStep: step - 1 }), step);
  });

  it("rejects malformed input", () => {
    for (const bad of ["", "12345", "1234567", "abcdef", null, undefined, "12 34 5x"]) {
      assert.equal(verifyTotp(RFC_SECRET, bad), null, String(bad));
    }
  });

  it("tolerates spaces typed inside the code", () => {
    const timeMs = 1_700_000_000_000;
    const code = totpAtStep(RFC_SECRET, getTimeStep(timeMs));
    assert.notEqual(verifyTotp(RFC_SECRET, `${code.slice(0, 3)} ${code.slice(3)}`, { timeMs }), null);
  });

  it("generates 160-bit base32 secrets that differ every time", () => {
    const a = generateTotpSecret();
    const b = generateTotpSecret();
    assert.match(a, /^[A-Z2-7]{32}$/);
    assert.notEqual(a, b);
  });

  it("builds an otpauth URI with issuer and account", () => {
    const uri = buildOtpauthUri({ issuer: "Estetik Lab", account: "a@b.rs", secret: "ABCDEF" });
    assert.ok(uri.startsWith("otpauth://totp/Estetik%20Lab:a%40b.rs?"));
    assert.ok(uri.includes("secret=ABCDEF"));
    assert.ok(uri.includes("issuer=Estetik+Lab"));
  });
});
