import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ensureBodyObject } from "../../../src/middlewares/empty-body.middleware.js";

describe("ensureBodyObject", () => {
  it("replaces an undefined body with an empty object", () => {
    const req = {};
    let called = false;
    ensureBodyObject(req, {}, () => { called = true; });
    assert.deepEqual(req.body, {});
    assert.equal(called, true);
  });

  it("replaces a null body with an empty object", () => {
    const req = { body: null };
    ensureBodyObject(req, {}, () => {});
    assert.deepEqual(req.body, {});
  });

  it("keeps an existing body untouched", () => {
    const body = { email: "a@b.rs" };
    const req = { body };
    ensureBodyObject(req, {}, () => {});
    assert.equal(req.body, body);
  });

  it("makes req.body.email readable on a body-less request", () => {
    const req = {};
    ensureBodyObject(req, {}, () => {});
    assert.equal(req.body.email, undefined);
  });
});
