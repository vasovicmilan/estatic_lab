import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import clubEventService from "../../../src/services/club-event.service.js";
import siteContentService from "../../../src/services/site-content.service.js";
import * as Club from "../../../src/controllers/web/public/club.controller.js";

describe("club page SEO", () => {
  afterEach(() => mock.restoreAll());

  it("sends FAQ and breadcrumb data and shares a club photo", async () => {
    mock.method(clubEventService, "getPublicOverview", async () => ({ events: [{ slug: "a", name: "A", type: "poseban", durationMinutes: 30, price: 0, coverImage: { img: "/images/club/a.webp" } }], sessions: [] }));
    mock.method(siteContentService, "getClubPage", async () => ({ faq: [{ pitanje: "P?", odgovor: "O" }], blogCategories: [] }));
    let asked;
    mock.method(siteContentService, "getStaticPageSeo", async (key, overrides) => ((asked = overrides), { pageTitle: "t" }));
    let rendered;
    await Club.clubPage({ session: {} }, { locals: {}, render: (view, data) => (rendered = data) }, (error) => assert.fail(error));
    assert.equal(asked.image, "/images/club/a.webp");
    assert.deepEqual(rendered.seo.jsonLd.map((b) => b["@type"]), ["FAQPage", "BreadcrumbList"]);
  });
});
