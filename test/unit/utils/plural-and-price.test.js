import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pluralSr, sessionsLabel } from "../../../src/utils/plural.util.js";
import { strikeOldPrice } from "../../../src/utils/price.util.js";
import { statusLabel } from "../../../src/utils/status-label.util.js";

describe("pluralSr / sessionsLabel", () => {
  it("handles 1, 2-4, 5+, teens and 21/22", () => {
    assert.equal(sessionsLabel(1), "1 seansa");
    assert.equal(sessionsLabel(2), "2 seanse");
    assert.equal(sessionsLabel(4), "4 seanse");
    assert.equal(sessionsLabel(5), "5 seansi");
    assert.equal(sessionsLabel(11), "11 seansi");
    assert.equal(sessionsLabel(14), "14 seansi");
    assert.equal(sessionsLabel(21), "21 seansa");
    assert.equal(sessionsLabel(22), "22 seanse");
    assert.equal(sessionsLabel(0), "0 seansi");
  });
  it("pluralSr picks the right word for any noun", () => {
    assert.equal(pluralSr(3, "dan", "dana", "dana"), "dana");
  });
});

describe("strikeOldPrice", () => {
  it("shows the old price only when it is higher than the current one", () => {
    assert.equal(strikeOldPrice(3000, 2500), 3000);
    assert.equal(strikeOldPrice(2500, 2500), null);
    assert.equal(strikeOldPrice(2000, 2500), null);
    assert.equal(strikeOldPrice(null, 2500), null);
    assert.equal(strikeOldPrice(0, 2500), null);
  });
  it("still shows an old price when the current one is missing", () => {
    assert.equal(strikeOldPrice(3000, null), 3000);
  });
});

describe("statusLabel", () => {
  it("translates known codes and leaves unknown ones untouched", () => {
    assert.equal(statusLabel("completed"), "Završeno");
    assert.equal(statusLabel("something_new"), "something_new");
  });
});
