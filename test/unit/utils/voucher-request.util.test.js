import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isVoucherTopic, parseVoucherRequest, buildVoucherRequestBlock, composeContactMessage, VOUCHER_TOPIC } from "../../../src/utils/voucher-request.util.js";

const base = { topic: VOUCHER_TOPIC, voucherKind: "service", voucherService: "Relaks masaža 60 min", voucherRecipientEmail: " Ana@Example.com ", voucherPayment: "salon" };

describe("voucher-request.util", () => {
  it("recognises the topic regardless of case and spaces, and nothing else", () => {
    assert.equal(isVoucherTopic("Poklon vaučer"), true);
    assert.equal(isVoucherTopic("  poklon VAUČER "), true);
    assert.equal(isVoucherTopic("Poklon"), false);
    assert.equal(isVoucherTopic(undefined), false);
  });

  it("parses and cleans the fields, dropping unknown kinds and payments", () => {
    const r = parseVoucherRequest({ ...base, voucherKind: "x", voucherPayment: "bitcoin", voucherAmount: "5.000 rsd" });
    assert.equal(r.kind, null);
    assert.equal(r.payment, null);
    assert.equal(r.recipientEmail, "ana@example.com");
    assert.equal(parseVoucherRequest({ voucherAmount: "5000" }).amount, 5000);
    assert.equal(parseVoucherRequest({ voucherAmount: "5.000" }).amount, 5000);
    assert.equal(parseVoucherRequest({ voucherAmount: "-3" }).amount, null);
    assert.equal(parseVoucherRequest({ voucherAmount: "12.5x" }).amount, null);
  });

  it("builds a readable block for a service voucher paid electronically", () => {
    const block = buildVoucherRequestBlock({ ...base, voucherRecipientName: "Ana", voucherFrom: "Milan", voucherNote: "Srećan Božić", voucherPayment: "elektronski" });
    assert.match(block, /Zahtev za poklon vaučer/);
    assert.match(block, /Vrsta: Vaučer za uslugu/);
    assert.match(block, /Usluga: Relaks masaža 60 min/);
    assert.match(block, /Email primaoca: ana@example\.com/);
    assert.match(block, /Ime primaoca: Ana/);
    assert.match(block, /Od koga \(potpis\): Milan/);
    assert.match(block, /Poruka na vaučeru: Srećan Božić/);
    assert.match(block, /Elektronska uplata/);
  });

  it("builds the amount variant with the sum", () => {
    const block = buildVoucherRequestBlock({ ...base, voucherKind: "amount", voucherAmount: "5000" });
    assert.match(block, /Vaučer na iznos/);
    assert.match(block, /Iznos: 5000 RSD/);
    assert.ok(!block.includes("Usluga:"));
    assert.match(block, /Uplata u salonu/);
  });

  it("appends the block to the visitor's own message, only for the voucher topic", () => {
    const msg = composeContactMessage({ ...base, message: "Zdravo, treba mi do petka." });
    assert.match(msg, /^Zdravo, treba mi do petka\.\n\n--- Zahtev za poklon vaučer ---/);
    assert.equal(composeContactMessage({ ...base, message: "" }).startsWith("--- Zahtev"), true);
    assert.equal(composeContactMessage({ topic: "Masaža", message: " Zanima me masaža ", voucherKind: "amount" }), "Zanima me masaža");
  });
});
