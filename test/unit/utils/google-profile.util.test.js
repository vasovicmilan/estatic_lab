import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isGoogleProfileUrl, findGoogleProfileUrl } from "../../../src/utils/google-profile.util.js";

describe("google-profile.util", () => {
  it("recognises Google profile / maps links", () => {
    for (const u of ["https://share.google/abc", "https://g.page/estetik", "https://maps.app.goo.gl/x", "https://www.google.com/maps/place/Estetik", "https://www.google.rs/maps?cid=1"]) assert.equal(isGoogleProfileUrl(u), true, u);
  });
  it("rejects other links", () => {
    for (const u of ["https://www.instagram.com/x", "https://www.google.com/search?q=a", "javascript:alert(1)", "nije url"]) assert.equal(isGoogleProfileUrl(u), false, u);
  });
  it("finds the first one in a list and returns null otherwise", () => {
    assert.equal(findGoogleProfileUrl(["https://x.com/a", "https://share.google/z"]), "https://share.google/z");
    assert.equal(findGoogleProfileUrl([]), null);
    assert.equal(findGoogleProfileUrl(undefined), null);
  });
});
