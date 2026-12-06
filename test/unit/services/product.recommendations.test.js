import { describe, it } from "node:test";
import assert from "node:assert/strict";
import productRepo from "../../../src/repositories/product.repository.js";
import couponRepo from "../../../src/repositories/coupon.repository.js";
import * as productService from "../../../src/services/product.service.js";
import * as couponService from "../../../src/services/coupon.service.js";
import { buildProduct, buildProductVariation, id } from "../../helpers/factories.js";
import { inferProductKind, composeVariationLabel } from "../../../src/utils/variation.util.js";

const product = (overrides = {}) => buildProduct({ isActive: true, variations: [buildProductVariation({ stock: 3, isActive: true })], ...overrides });

describe("inferProductKind", () => {
  it("reads the kind from what a product already has", () => {
    assert.equal(inferProductKind({ variations: [] }), null);
    assert.equal(inferProductKind({ variations: [{ size: "M", color: "Crna" }] }), "apparel");
    assert.equal(inferProductKind({ variations: [{ size: "38" }] }), "footwear");
    assert.equal(inferProductKind({ variations: [{ size: "28" }] }), "apparel");
    assert.equal(inferProductKind({ variations: [{ color: "Crna" }] }), "accessory");
    assert.equal(inferProductKind({ variations: [{ label: "Standard" }] }), "single");
    assert.equal(inferProductKind({ variations: [{ label: "50 ml" }, { label: "100 ml" }] }), "named");
    assert.equal(inferProductKind({ priceOnRequest: true, variations: [{ label: "A" }] }), "equipment");
  });

  it("keeps a typed name when there is no size or color", () => {
    assert.equal(composeVariationLabel({ label: "250 ml" }), "250 ml");
  });
});

describe("product recommendations", () => {
  it("falls back to the same category when no similar products are picked", async (t) => {
    const category = id();
    const self = product({ categories: [category], relatedProducts: [], crossSellProducts: [] });
    const other = product({ categories: [category] });
    t.mock.method(productRepo, "findProductById", async () => self);
    const find = t.mock.method(productRepo, "findProducts", async () => ({ data: [self, other] }));

    const result = await productService.getProductRecommendations(self._id);

    assert.deepEqual(result.similar.map((p) => p.id), [String(other._id)]);
    assert.deepEqual(result.crossSell, []);
    assert.equal(find.mock.calls[0].arguments[0].filters.isActive, true);
  });

  it("never suggests what is already in the cart, inactive or sold out", async (t) => {
    const inCart = product();
    const good = product();
    const inactive = product({ isActive: false });
    const soldOut = product({ variations: [buildProductVariation({ stock: 0, isActive: true })] });
    inCart.crossSellProducts = [good._id, inactive._id, soldOut._id, inCart._id];
    const all = new Map([inCart, good, inactive, soldOut].map((p) => [String(p._id), p]));
    t.mock.method(productRepo, "findProductsByIds", async (ids) => ids.map((x) => all.get(String(x))));

    const result = await productService.getCrossSellForProducts([String(inCart._id)]);

    assert.deepEqual(result.map((p) => p.id), [String(good._id)]);
  });
});

describe("welcome coupon", () => {
  it("is created so that it also works on shop orders", async (t) => {
    t.mock.method(couponRepo, "findCouponByCode", async () => null);
    const create = t.mock.method(couponRepo, "createCoupon", async (data) => ({ _id: id(), ...data }));

    await couponService.ensureWelcomeCoupon();

    const created = create.mock.calls[0].arguments[0];
    assert.equal(created.productDiscount.discountValue, created.discountValue);
    assert.equal(created.maxUsesPerUser, 1);
  });
});
