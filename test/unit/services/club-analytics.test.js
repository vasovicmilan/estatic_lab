import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import clubRepo from "../../../src/repositories/club-analytics.repository.js";
import { getAnalytics } from "../../../src/services/business-analytics.service.js";
import { prepareBusinessAnalyticsData, resolveAnalyticsTab } from "../../../src/presenters/admin/reports/business-analytics.presenter.js";

const NOW = new Date("2026-12-25T12:00:00Z");
const ONLY_CLUB = { booking: false, shop: false, coupons: false, club: true };

describe("club analytics", () => {
  afterEach(() => mock.restoreAll());

  function stub() {
    mock.method(clubRepo, "clubPayments", async (from) => (from < new Date("2026-11-20") ? [] : [{ bucket: "2026-12-24", plan: "10 doručaka", method: "cash", count: 2, amount: 5000 }]));
    mock.method(clubRepo, "clubVisitsByBucket", async () => [{ bucket: "2026-12-24", count: 3 }]);
    mock.method(clubRepo, "clubNewCards", async () => 1);
    mock.method(clubRepo, "clubRegistrations", async () => [
      { bucket: "2026-12-24", eventId: "e1", name: "Doručak", status: "attended", count: 4, amount: 800 },
      { bucket: "2026-12-24", eventId: "e1", name: "Doručak", status: "cancelled", count: 1, amount: 0 },
    ]);
  }

  it("sums revenue, visits and sign-ups without cancelled ones", async () => {
    stub();
    const { club, appointments } = await getAnalytics({ now: NOW, modules: ONLY_CLUB });
    assert.equal(appointments, null);
    assert.equal(club.kpi.membershipRevenue.value, 5000);
    assert.equal(club.kpi.eventRevenue.value, 800);
    assert.equal(club.kpi.visits.value, 3);
    assert.equal(club.kpi.signups.value, 4);
    assert.equal(club.byEvent[0].name, "Doručak");
  });

  it("builds the klub section and keeps the tab in the period links", async () => {
    stub();
    const { tabs, active } = resolveAnalyticsTab("klub", ONLY_CLUB);
    const view = prepareBusinessAnalyticsData(await getAnalytics({ now: NOW, modules: ONLY_CLUB }), { tabs, activeTab: active.key });
    assert.deepEqual(view.sections.map((s) => s.id), ["klub"]);
    assert.ok(view.ranges.every((r) => r.url.endsWith("&tab=klub")));
    assert.ok(view.tabs[0].active);
  });

  it("hides the klub tab when the module is off", () => {
    const { tabs, active } = resolveAnalyticsTab("klub", { booking: true, shop: true, coupons: true, club: false });
    assert.deepEqual(tabs.map((t) => t.key), ["termini", "paketi", "prodavnica", "ostalo"]);
    assert.equal(active.key, "termini");
  });
});
