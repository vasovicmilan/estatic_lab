import { describe, it } from "node:test";
import assert from "node:assert/strict";
import siteContentRepo from "../../../src/repositories/site-content.repository.js";
import * as siteContentService from "../../../src/services/site-content.service.js";
import { DEFAULT_CLUB_PAGE } from "../../../src/config/site-content-defaults.js";
import { buildSectionPayload } from "../../../src/controllers/web/admin/marketing/site-content.controller.js";

const DOC = { about: {}, faq: {}, privacyPolicy: {}, termsAndConditions: {}, partnership: {}, homeIntro: {}, whyUs: [], teamIntro: {} };

describe("club page content", () => {
  it("fills an old document with the defaults", async (t) => {
    t.mock.method(siteContentRepo, "findOrCreateSiteContent", async () => DOC);
    const content = await siteContentService.getSiteContent();
    assert.deepEqual(content.clubPage, DEFAULT_CLUB_PAGE);
  });

  it("saves what the admin form sends, including emptied blocks", async (t) => {
    let saved;
    t.mock.method(siteContentRepo, "findOrCreateSiteContent", async () => DOC);
    t.mock.method(siteContentRepo, "updateSiteContent", async (d) => { saved = d; });
    const body = { ...DEFAULT_CLUB_PAGE, paragraphs: "a\n\nb", highlights: "[]", steps: "[]", faq: JSON.stringify(DEFAULT_CLUB_PAGE.faq) };
    await siteContentService.updateClubPage(buildSectionPayload("clubPage", body));
    assert.deepEqual(saved.clubPage.paragraphs, ["a", "b"]);
    assert.deepEqual(saved.clubPage.steps, []);
    assert.equal(saved.clubPage.faq.length, DEFAULT_CLUB_PAGE.faq.length);
  });

  it("rejects an unsafe button link and a half-filled row", async (t) => {
    t.mock.method(siteContentRepo, "findOrCreateSiteContent", async () => DOC);
    t.mock.method(siteContentRepo, "updateSiteContent", async () => {});
    const bad = (patch) => assert.rejects(() => siteContentService.updateClubPage({ ...DEFAULT_CLUB_PAGE, ...patch }), (e) => e.statusCode === 400);
    await bad({ ctaUrl: "javascript:alert(1)" });
    await bad({ steps: [{ title: "a", text: "" }] });
  });
});
