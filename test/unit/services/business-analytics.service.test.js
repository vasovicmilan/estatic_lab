import { describe, it } from "node:test";
import assert from "node:assert/strict";
import analyticsRepo from "../../../src/repositories/business-analytics.repository.js";
import service, { resolveRange, buildBuckets, percentChange, getAnalytics } from "../../../src/services/business-analytics.service.js";

const NOW = new Date("2026-12-16T12:00:00.000Z"); // Wed 16 Dec 2026, Belgrade

function mockAllRepo(t, overrides = {}) {
  const empty = async () => [];
  for (const name of Object.keys(analyticsRepo)) t.mock.method(analyticsRepo, name, overrides[name] || empty);
}

describe("business-analytics.service", () => {
  describe("resolveRange", () => {
    it("30d is 30 whole Belgrade days ending today, with an equally long previous window", () => {
      const r = resolveRange("30d", NOW);
      assert.equal(r.bucket, "day");
      assert.equal(r.to.toISOString(), "2026-12-16T23:00:00.000Z"); // start of 17 Dec, Belgrade
      assert.equal(r.from.toISOString(), "2026-11-16T23:00:00.000Z"); // start of 17 Nov: 30 days including today
      assert.equal(r.previous.to.getTime(), r.from.getTime());
      // calendar days, not 24h blocks: the previous window crosses the October DST change, so it is 1h longer in ms
      assert.equal(r.previous.from.toISOString(), "2026-10-17T22:00:00.000Z"); // start of 18 Oct (CEST)
    });

    it("mesec starts on the 1st and compares with the whole previous month", () => {
      const r = resolveRange("mesec", NOW);
      assert.equal(r.from.toISOString(), "2026-11-30T23:00:00.000Z"); // 1 Dec, Belgrade
      assert.equal(r.previous.from.toISOString(), "2026-10-31T23:00:00.000Z"); // 1 Nov
    });

    it("12m covers 12 calendar months incl. the current one, bucketed by month", () => {
      const r = resolveRange("12m", NOW);
      assert.equal(r.bucket, "month");
      assert.equal(r.from.toISOString(), "2025-12-31T23:00:00.000Z"); // 1 Jan 2026, Belgrade
    });

    it("falls back to the default for an unknown key", () => {
      assert.equal(resolveRange("nonsense", NOW).key, "30d");
    });
  });

  describe("buildBuckets", () => {
    it("returns every day of the window, oldest first", () => {
      const r = resolveRange("30d", NOW);
      const b = buildBuckets(r.from, r.to, "day");
      assert.equal(b.length, 30);
      assert.equal(b[b.length - 1].key, "2026-12-16");
      assert.equal(b[0].key, "2026-11-17");
    });

    it("returns every month of a month window", () => {
      const r = resolveRange("6m", NOW);
      const b = buildBuckets(r.from, r.to, "month");
      assert.deepEqual(b.map((x) => x.key), ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
      assert.equal(b[0].label, "jul 26");
    });
  });

  describe("percentChange", () => {
    it("is relative to the previous value and null when there is none", () => {
      assert.equal(percentChange(150, 100), 50);
      assert.equal(percentChange(50, 100), -50);
      assert.equal(percentChange(5, 0), null);
    });
  });

  describe("getAnalytics", () => {
    it("groups raw statuses into done / booked / lost and compares with the previous window", async (t) => {
      let call = 0;
      mockAllRepo(t, {
        appointmentStatusTotals: async () => {
          call++;
          return call === 1
            ? [
                { status: "completed", count: 6, listValue: 18000, paid: 17000 },
                { status: "confirmed", count: 2, listValue: 6000, paid: 0 },
                { status: "pending", count: 1, listValue: 3000, paid: 0 },
                { status: "cancelled", count: 2, listValue: 6000, paid: 0 },
                { status: "no_show", count: 1, listValue: 3000, paid: 0 },
              ]
            : [{ status: "completed", count: 4, listValue: 12000, paid: 12000 }];
        },
      });

      const { appointments } = await getAnalytics({ now: NOW, modules: { shop: false, coupons: false } });

      assert.equal(appointments.totals.counts.done, 6);
      assert.equal(appointments.totals.counts.booked, 3);
      assert.equal(appointments.kpi.total.value, 12);
      assert.equal(appointments.kpi.done.change, 50);
      assert.equal(appointments.kpi.lost.value, 3);
      assert.equal(appointments.kpi.lostValue.value, 9000);
      assert.equal(appointments.kpi.revenue.value, 17000);
      // 3 lost out of 9 that are settled (12 total - 3 still booked)
      assert.equal(appointments.kpi.lossRate.value, 33.3);
    });

    it("pivots services into one row with a count per status group, busiest first", async (t) => {
      mockAllRepo(t, {
        appointmentsByServiceAndStatus: async () => [
          { serviceId: "s1", name: "Masaža", status: "completed", count: 5, listValue: 15000 },
          { serviceId: "s1", name: "Masaža", status: "cancelled", count: 2, listValue: 6000 },
          { serviceId: "s2", name: "HIFU", status: "completed", count: 1, listValue: 9000 },
        ],
      });
      const { appointments } = await getAnalytics({ now: NOW, modules: { shop: false, coupons: false } });
      assert.deepEqual(appointments.byService.map((r) => r.name), ["Masaža", "HIFU"]);
      assert.equal(appointments.byService[0].counts.done, 5);
      assert.equal(appointments.byService[0].counts.cancelled, 2);
      assert.equal(appointments.byService[0].total, 7);
    });

    it("zero-fills the trend and maps weekday/hour load to Monday-first", async (t) => {
      mockAllRepo(t, {
        appointmentsByBucketAndStatus: async () => [{ bucket: "2026-12-16", status: "completed", count: 3 }],
        appointmentLoadByWeekdayAndHour: async () => [
          { dow: 2, hour: 10, count: 4 }, // Monday
          { dow: 1, hour: 12, count: 1 }, // Sunday
        ],
      });
      const { appointments } = await getAnalytics({ now: NOW, modules: { shop: false, coupons: false } });
      assert.equal(appointments.trend.labels.length, 30);
      assert.equal(appointments.trend.counts.done[29], 3);
      assert.equal(appointments.trend.counts.done[0], 0);
      assert.deepEqual(appointments.load.weekdays, [4, 0, 0, 0, 0, 0, 1]);
      assert.deepEqual(appointments.load.hourLabels, ["10h", "11h", "12h"]);
      assert.deepEqual(appointments.load.hours, [4, 0, 1]);
    });

    it("splits order and package statuses into their own groups, cancelled packages are not revenue", async (t) => {
      mockAllRepo(t, {
        orderStatusTotals: async () => [
          { status: "completed", count: 2, value: 4000 },
          { status: "delivered", count: 1, value: 1000 },
          { status: "processing", count: 1, value: 700 },
          { status: "cancelled", count: 1, value: 500 },
          { status: "refunded", count: 1, value: 800 },
        ],
        packageStatusTotals: async () => [
          { status: "active", count: 3, value: 30000 },
          { status: "completed", count: 1, value: 9000 },
          { status: "cancelled", count: 2, value: 18000 },
        ],
      });
      const r = await getAnalytics({ now: NOW, modules: { coupons: false } });
      assert.equal(r.orders.kpi.done.value, 3);
      assert.equal(r.orders.kpi.revenue.value, 5000);
      assert.equal(r.orders.kpi.lost.value, 2);
      assert.equal(r.orders.kpi.lostValue.value, 1300);
      assert.equal(r.packages.kpi.sold.value, 4);
      assert.equal(r.packages.kpi.revenue.value, 39000);
      assert.equal(r.packages.kpi.cancelled.value, 2);
    });

    it("sums coupon usage by where it was used and by origin", async (t) => {
      mockAllRepo(t, {
        couponUsageByBucket: async (from) => (from.getTime() === resolveRange("30d", NOW).from.getTime() ? [{ bucket: "2026-12-10", count: 5, discount: 2500 }] : [{ bucket: "2026-11-01", count: 2, discount: 1000 }]),
        couponUsageByTargetAndOrigin: async () => [
          { target: "appointment", origin: "manual", count: 3, discount: 1500 },
          { target: "order", origin: "wheel", count: 2, discount: 1000 },
        ],
        couponReleases: async () => [{ reason: "auto", count: 1, discount: 500 }],
      });
      const { coupons } = await getAnalytics({ now: NOW, modules: { booking: false, shop: false } });
      assert.equal(coupons.kpi.uses.value, 5);
      assert.equal(coupons.kpi.uses.change, 150);
      assert.equal(coupons.kpi.released.value, 1);
      assert.equal(coupons.byTarget.appointment.count, 3);
      assert.equal(coupons.byOrigin.wheel.discount, 1000);
    });

    it("does not query or return a disabled module", async (t) => {
      mockAllRepo(t);
      const r = await getAnalytics({ now: NOW, modules: { booking: false, shop: false, coupons: false } });
      assert.equal(r.appointments, null);
      assert.equal(r.packages, null);
      assert.equal(r.orders, null);
      assert.equal(r.coupons, null);
      for (const name of Object.keys(analyticsRepo)) assert.equal(analyticsRepo[name].mock.callCount(), 0, name);
    });
  });

  it("exposes the same functions on the default export", () => {
    assert.equal(typeof service.getAnalytics, "function");
  });
});
