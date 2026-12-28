import { describe, it } from "node:test";
import assert from "node:assert/strict";
import webShopRoutes from "../../../src/routes/web/shop.routes.js";
import apiCartRoutes from "../../../src/routes/api/v1/cart.routes.js";
import { checkoutLimiter } from "../../../src/middlewares/rate-limiter.middleware.js";

// Limiters are skipped in tests, so their presence on the route is checked directly.
describe("checkout routes are rate limited", () => {
  for (const [name, router, path] of [["web", webShopRoutes, "/naplata"], ["API", apiCartRoutes, "/orders/checkout"]]) {
    it(`${name}: POST ${path}`, () => {
      const layer = router.stack.find((l) => l.route?.path === path && l.route.methods.post);
      assert.equal(layer.route.stack[0].handle, checkoutLimiter);
    });
  }
});
