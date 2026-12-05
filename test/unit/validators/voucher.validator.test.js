import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildValidatorHarness } from "../../helpers/validator-harness.js";
import { validateVoucherForm, validateVoucherCancel } from "../../../src/middlewares/validators/voucher.validator.js";

const valid = (o = {}) => ({ recipientEmail: "ana@example.com", kind: "service", services: ["64b7f0c2a1b2c3d4e5f60718"], amountPaid: "4500", ...o });

describe("voucher.validator", () => {
  it("accepts a free-treatment voucher and an amount voucher (form strings)", async () => {
    const agent = buildValidatorHarness(validateVoucherForm);
    assert.equal((await agent.post("/test").send(valid())).status, 200);
    assert.equal((await agent.post("/test").send(valid({ kind: "amount", services: undefined, amount: "5000", validUntil: "2027-03-01" }))).status, 200);
    assert.equal((await agent.post("/test").send(valid({ amountPaid: "0" }))).status, 200); // a gift from the salon
  });

  it("requires the email, a valid kind and the paid amount", async () => {
    const agent = buildValidatorHarness(validateVoucherForm);
    assert.ok((await agent.post("/test").send(valid({ recipientEmail: "" }))).body.errors.recipientEmail);
    assert.ok((await agent.post("/test").send(valid({ recipientEmail: "nije-mejl" }))).body.errors.recipientEmail);
    assert.ok((await agent.post("/test").send(valid({ kind: "poklon" }))).body.errors.kind);
    assert.ok((await agent.post("/test").send(valid({ amountPaid: "" }))).body.errors.amountPaid);
    assert.ok((await agent.post("/test").send(valid({ amountPaid: "-5" }))).body.errors.amountPaid);
  });

  it("rejects a malformed service id, an absurd amount and an over-long text", async () => {
    const agent = buildValidatorHarness(validateVoucherForm);
    assert.ok((await agent.post("/test").send(valid({ services: ["nije-id"] }))).body.errors.services);
    assert.ok((await agent.post("/test").send(valid({ kind: "amount", amount: "0.5" }))).body.errors.amount);
    assert.ok((await agent.post("/test").send(valid({ kind: "amount", amount: "99999999" }))).body.errors.amount);
    assert.ok((await agent.post("/test").send(valid({ message: "x".repeat(301) }))).body.errors.message);
    assert.ok((await agent.post("/test").send(valid({ validUntil: "sutra" }))).body.errors.validUntil);
  });

  it("turns the amounts into numbers", async () => {
    const agent = buildValidatorHarness(validateVoucherForm);
    const res = await agent.post("/test").send(valid({ kind: "amount", amount: "5000", amountPaid: "4500" }));
    assert.equal(res.status, 200);
  });

  it("limits the cancel note", async () => {
    const agent = buildValidatorHarness(validateVoucherCancel);
    assert.equal((await agent.post("/test").send({ note: "uplata vraćena" })).status, 200);
    assert.equal((await agent.post("/test").send({})).status, 200);
    assert.ok((await agent.post("/test").send({ note: "x".repeat(201) })).body.errors.note);
  });
});
