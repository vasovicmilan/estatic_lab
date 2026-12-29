import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDetailTabs } from "../../../../src/presenters/admin/detail-tabs.presenter.js";
import { prepareSiteSettingsFormData } from "../../../../src/presenters/admin/marketing/site-settings.presenter.js";

describe("buildDetailTabs", () => {
  const tabs = [{ id: "pregled", label: "Pregled" }, { id: "uplate", label: "Uplate" }];

  it("puts every card in its tab, keeps the ones without a tab on top and drops an empty tab", () => {
    const view = buildDetailTabs([{ title: "Status" }, { title: "Kupac", tab: "pregled" }], tabs);
    assert.deepEqual(view.top.map((c) => c.title), ["Status"]);
    assert.deepEqual(view.tabs.map((t) => [t.id, t.cards.map((c) => c.title)]), [["pregled", ["Kupac"]]]);
  });

  it("refuses a card that names an unknown tab, so nothing disappears from the page", () => {
    assert.throws(() => buildDetailTabs([{ title: "Kupac", tab: "greska" }], tabs), /greska/);
  });
});

describe("site settings tabs", () => {
  it("every field belongs to a tab that is shown", () => {
    const view = prepareSiteSettingsFormData({});
    const ids = view.tabs.map((t) => t.id);
    assert.deepEqual(view.fields.filter((f) => !ids.includes(f.tab)).map((f) => f.name), []);
    assert.deepEqual(view.mainTabs.map((t) => t.id), ["zakazivanje", "firma", "prodavnica"]);
  });
});
