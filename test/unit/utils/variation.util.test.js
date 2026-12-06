import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { composeVariationLabel, sizeRank } from "../../../src/utils/variation.util.js";
import ProductVariationSchema from "../../../src/models/schemas/product-variation.schema.js";

const Probe = mongoose.models.VariationProbe || mongoose.model("VariationProbe", new mongoose.Schema({ variations: [ProductVariationSchema] }));

describe("variation.util", () => {
  it("composes the label from size and color, otherwise falls back", () => {
    assert.equal(composeVariationLabel({ size: "M", color: "Crna", label: "x" }), "M / Crna");
    assert.equal(composeVariationLabel({ size: "XL" }), "XL");
    assert.equal(composeVariationLabel({ label: "Poklon kesa" }), "Poklon kesa");
    assert.equal(composeVariationLabel({}), "Standard");
  });

  it("sorts sizes by garment order, unknown ones last", () => {
    assert.ok(sizeRank("S") < sizeRank("L"));
    assert.ok(sizeRank("nepoznata") > sizeRank("35"));
  });

  it("schema composes the label, blanks optional values and rejects a bad color", async () => {
    const doc = new Probe({ variations: [{ size: "S", color: "Roze", colorHex: "", waist: "", price: 1, stock: 1 }] });
    await doc.validate();
    assert.equal(doc.variations[0].label, "S / Roze");
    assert.equal(doc.variations[0].colorHex, null);
    assert.equal(doc.variations[0].waist, null);

    const bad = new Probe({ variations: [{ color: "Roze", colorHex: "roze", price: 1, stock: 1 }] });
    await assert.rejects(() => bad.validate(), /#rrggbb/);
  });
});
