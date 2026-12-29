import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prepareCouponFormData } from "../../../../src/presenters/admin/marketing/coupon.presenter.js";
import { prepareBusinessPartnerFormData } from "../../../../src/presenters/admin/marketing/business-partner.presenter.js";
import { prepareExpertFormData } from "../../../../src/presenters/admin/auth/expert.presenter.js";
import { prepareCategoryFormData } from "../../../../src/presenters/admin/taxonomy/category.presenter.js";

/** { step title: [field names] }, the way admin-form-steps.js groups the fields. */
function stepsOf(view) {
  const steps = {};
  let current = null;
  for (const field of view.fields) {
    if (field.sectionTitle) steps[(current = field.sectionTitle)] = [];
    assert.ok(current, `${field.name} is before the first step and would disappear from the page`);
    steps[current].push(field.name);
  }
  return steps;
}

describe("long admin forms split into steps", () => {
  it("coupon: the discount for services and the one for products are apart, limits come last", () => {
    for (const coupon of [null, { id: "c1", code: "A" }]) {
      const view = prepareCouponFormData(coupon);
      assert.equal(view.stepped, true);
      assert.deepEqual(stepsOf(view), {
        "Kod i popust": ["code", "discountType", "discountValue", "maxDiscountAmount", "minValue"],
        "Usluge i paketi": ["applicableServices", "applicablePackages"],
        "Artikli": ["productDiscountEnabled", "productDiscountType", "productDiscountValue", "productDiscountMaxAmount", "productMinOrderValue", "applicableProducts", "excludedCategories"],
        "Partner i zaposleni": ["partner", "employee"],
        "Trajanje i ograničenja": ["validFrom", "validUntil", "maxUses", "maxUsesPerUser", "isActive"],
      });
    }
  });

  it("associate, expert and category: the same steps on create and edit, the slug only on edit", () => {
    const forms = [
      [prepareBusinessPartnerFormData, ["Osnovno", "Sadržaj", "Slika", "Lokacija i link", "SEO"], 14],
      [prepareExpertFormData, ["Osnovno", "Biografija", "Usluge", "Društvene mreže", "Slika i prikaz"], 15],
      [prepareCategoryFormData, ["Osnovno", "Opis i sadržaj", "Slika", "SEO i prikaz"], 13],
    ];
    for (const [prepare, titles, count] of forms) {
      const create = prepare(null);
      const edit = prepare({ id: "x", name: "A", slug: "a" });
      for (const view of [create, edit]) {
        assert.equal(view.stepped, true);
        assert.deepEqual(Object.keys(stepsOf(view)), titles);
      }
      const names = (view) => view.fields.map((f) => f.name);
      assert.equal(new Set(names(create)).size, count, "no field may be lost or doubled");
      assert.deepEqual(names(edit).filter((n) => !names(create).includes(n)), ["slug"]);
    }
  });
});
