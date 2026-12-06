import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveHomeFocus, getHomeSections, HOME_LAYOUTS } from "../../../src/config/home-layout.config.js";

describe("home layout", () => {
  it("puts services first when booking is on, the shop first when only the shop sells", () => {
    assert.equal(resolveHomeFocus({ booking: true, shop: true }, "auto"), "services");
    assert.equal(resolveHomeFocus({ booking: false, shop: true }, "auto"), "shop");
    assert.equal(resolveHomeFocus({ booking: false, shop: false }, "auto"), "content");
  });

  it("lets HOME_FOCUS force a layout", () => {
    assert.equal(resolveHomeFocus({ booking: true, shop: true }, "shop"), "shop");
  });

  it("shop layout shows products right before reviews and 'about us'", () => {
    const order = getHomeSections({ booking: false, shop: true }, "auto");
    assert.deepEqual(order.slice(0, 4), ["why-us", "products", "testimonials", "about"]);
    assert.ok(order.indexOf("closing-cta") < order.indexOf("blog"));
  });

  it("every layout names the same set of sections", () => {
    const sorted = (l) => [...l].sort().join();
    assert.equal(sorted(HOME_LAYOUTS.services), sorted(HOME_LAYOUTS.shop));
  });
});
