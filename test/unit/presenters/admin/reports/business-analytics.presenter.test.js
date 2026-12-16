import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { prepareBusinessAnalyticsData } from "../../../../../src/presenters/admin/reports/business-analytics.presenter.js";
import { getAnalytics } from "../../../../../src/services/business-analytics.service.js";
import analyticsRepo from "../../../../../src/repositories/business-analytics.repository.js";

const NOW = new Date("2026-12-16T12:00:00.000Z");

async function build(t, repoOverrides = {}, modules = {}) {
  for (const name of Object.keys(analyticsRepo)) t.mock.method(analyticsRepo, name, repoOverrides[name] || (async () => []));
  return prepareBusinessAnalyticsData(await getAnalytics({ now: NOW, modules }));
}

describe("prepareBusinessAnalyticsData", () => {
  it("offers every range and marks the active one", async (t) => {
    const view = await build(t);
    assert.deepEqual(view.ranges.map((r) => r.key), ["30d", "90d", "mesec", "6m", "12m"]);
    assert.equal(view.ranges.filter((r) => r.active).length, 1);
    assert.equal(view.ranges.find((r) => r.active).key, "30d");
    assert.equal(view.ranges[0].url, "/admin/poslovni-izvestaji/analitika?period=30d");
  });

  it("builds one section per enabled module and leaves out disabled ones", async (t) => {
    const all = await build(t);
    assert.deepEqual(all.sections.map((s) => s.id), ["termini", "paketi", "prodavnica", "kuponi"]);
    const shopOnly = await build(t, {}, { booking: false });
    assert.deepEqual(shopOnly.sections.map((s) => s.id), ["prodavnica", "kuponi"]);
  });

  it("marks empty charts and reports no chart at all when there is no data", async (t) => {
    const view = await build(t);
    assert.ok(view.sections.every((s) => s.charts.every((c) => c.empty)));
    assert.equal(view.hasChart, false);
  });

  it("shows service comparison as a stacked horizontal chart plus a table with the loss share", async (t) => {
    const view = await build(t, {
      appointmentsByServiceAndStatus: async () => [
        { serviceId: "s1", name: "Masaža", status: "completed", count: 6, listValue: 18000 },
        { serviceId: "s1", name: "Masaža", status: "cancelled", count: 2, listValue: 6000 },
        { serviceId: "s1", name: "Masaža", status: "confirmed", count: 2, listValue: 6000 },
      ],
    });
    const section = view.sections.find((s) => s.id === "termini");
    const comparison = section.charts.find((c) => c.horizontal);
    assert.equal(comparison.labels[0], "Masaža");
    assert.equal(comparison.stacked, true);
    assert.deepEqual(comparison.datasets.map((d) => d.label), ["Završeno", "Zakazano", "Otkazano", "Odbijeno", "Nije došao"]);
    assert.equal(comparison.datasets[0].data[0], 6);
    assert.equal(view.hasChart, true);

    const row = section.table.rows[0];
    assert.equal(row[0], "Masaža");
    // 2 lost of 8 settled (10 total - 2 still booked) = 25%
    assert.match(row[row.length - 1], /2 \(25/);
  });

  it("colors the change by whether the direction is good: more cancellations is bad", async (t) => {
    let call = 0;
    const view = await build(t, {
      appointmentStatusTotals: async () => (++call === 1 ? [{ status: "cancelled", count: 4, listValue: 0, paid: 0 }] : [{ status: "cancelled", count: 2, listValue: 0, paid: 0 }]),
    });
    const lost = view.sections[0].kpis.find((k) => k.label.startsWith("Otkazano"));
    assert.equal(lost.change.tone, "danger");
    assert.match(lost.change.text, /100/);
  });

  it("says there is nothing to compare against when the previous period was empty", async (t) => {
    const view = await build(t, { appointmentStatusTotals: async (from) => (from.getTime() === NOW.getTime() ? [] : [{ status: "completed", count: 1, listValue: 0, paid: 0 }]) });
    assert.ok(view.sections[0].kpis.every((k) => typeof k.change.text === "string"));
  });
});
