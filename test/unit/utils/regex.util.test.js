import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { escapeRegex } from "../../../src/utils/regex.util.js";

describe("escapeRegex", () => {
  it("turns any text into a pattern that matches exactly that text", () => {
    for (const text of ["(", "+381 64", "a.b*c?", "[x]{2}|^$\\", "obican tekst"]) {
      assert.match(`pre ${text} posle`, new RegExp(escapeRegex(text)));
    }
    assert.doesNotMatch("abc", new RegExp(escapeRegex("a.c")));
  });

  it("copes with a missing value", () => {
    assert.equal(escapeRegex(undefined), "");
  });
});
