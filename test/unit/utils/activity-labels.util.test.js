import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getUserActionLabel, isUserVisibleAction, getAdminActionLabel, shortUserAgent } from "../../../src/utils/activity-labels.util.js";

describe("activity-labels.util", () => {
  it("labels known actions in Serbian and hides unknown/admin ones from customers", () => {
    assert.equal(getUserActionLabel("CART_ITEM_ADDED"), "Proizvod dodat u korpu");
    assert.equal(isUserVisibleAction("PRODUCT_UPDATED"), false);
    assert.equal(getUserActionLabel("PRODUCT_UPDATED"), null);
    assert.equal(isUserVisibleAction("toString"), false);
  });

  it("admin label composes <ENTITY>_<VERB> with the right grammatical gender", () => {
    assert.equal(getAdminActionLabel("PRODUCT_UPDATED"), "Proizvod izmenjen");
    assert.equal(getAdminActionLabel("CATEGORY_CREATED"), "Kategorija kreirana");
    assert.equal(getAdminActionLabel("POST_DELETED"), "Objava obrisana");
  });

  it("admin label uses explicit labels and falls back to the raw code for unknown actions", () => {
    assert.equal(getAdminActionLabel("EMPLOYEE_TIME_OFF_CREATED"), "Dodata nedostupnost zaposlenog");
    assert.equal(getAdminActionLabel("SOMETHING_NEW"), "SOMETHING_NEW");
  });

  it("shortUserAgent compacts browser strings", () => {
    assert.equal(shortUserAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"), "Chrome · Linux");
    assert.equal(shortUserAgent("curl/8.5.0"), "curl");
    assert.equal(shortUserAgent(null), "-");
  });
});
