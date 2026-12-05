import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prepareVoucherListData, prepareVoucherFormData, prepareVoucherDetailsData } from "../../../../../src/presenters/admin/marketing/voucher.presenter.js";

describe("voucher.presenter", () => {
  it("list: has a re-send action and a 'new voucher' button, links go to /admin/vauceri", () => {
    const data = prepareVoucherListData({ data: [], total: 0, page: 1, limit: 10, totalPages: 1 }, {});
    assert.equal(data.topbar.createUrl, "/admin/vauceri/novi");
    const post = data.actions.find((a) => a.type === "post");
    assert.equal(post.suffix, "/posalji");
    assert.ok(post.confirm);
    assert.ok(data.columns.some((c) => c.key === "preostalo"));
  });

  it("form: posts to /admin/vauceri, needs the recipient email and the paid amount, offers both kinds", () => {
    const form = prepareVoucherFormData({ serviceOptions: [{ value: "1", label: "Masaža" }] });
    assert.equal(form.formAction, "/admin/vauceri");
    const field = (n) => form.fields.find((f) => f.name === n);
    assert.equal(field("recipientEmail").required, true);
    assert.equal(field("amountPaid").required, true);
    assert.deepEqual(field("kind").options.map((o) => o.value), ["service", "amount"]);
    assert.deepEqual(field("services").options, [{ value: "1", label: "Masaža" }]);
  });

  it("form keeps what the admin typed after a validation error", () => {
    const form = prepareVoucherFormData({}, { recipientEmail: "ana@example.com", kind: "amount", amount: "5000", services: "abc" });
    const field = (n) => form.fields.find((f) => f.name === n);
    assert.equal(field("recipientEmail").value, "ana@example.com");
    assert.equal(field("kind").value, "amount");
    assert.deepEqual(field("services").value, ["abc"]);
  });

  it("details: shows the remaining amount for an amount voucher and the usage table, with cancel/resend actions", () => {
    const voucher = { _id: "v1", kind: "amount", amount: 5000, code: "VAUCER-AAAAAA", label: "Vaučer", recipientEmail: "a@b.rs", amountPaid: 5000, status: "active", validUntil: new Date("2027-03-01"), createdAt: new Date(), coupon: { _id: "c1" } };
    const data = prepareVoucherDetailsData({ voucher, state: "partly_used", services: [], usage: { usages: [], releases: [], summary: { preostaliIznos: "3500 RSD" } } }, "tok");
    const main = data.sections[0].rows;
    assert.ok(main.some((r) => r.label === "Preostalo" && r.value === "3500 RSD"));
    const actions = data.sections.find((s) => s.content === "voucher-actions");
    assert.equal(actions.data.csrfToken, "tok");
    assert.equal(actions.data.id, "v1");
    assert.ok(data.sections.some((s) => s.content === "coupon-usage-table" && s.data.couponId === "c1"));
  });
});
