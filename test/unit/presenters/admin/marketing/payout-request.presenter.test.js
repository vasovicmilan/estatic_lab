import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  preparePayoutRequestListData,
  preparePayoutRequestDetailsData,
} from "../../../../../src/presenters/admin/marketing/payout-request.presenter.js";

// Input shape mirrors mapPayoutRequestForAdminDetail's real output (see
// payout-request.mapper.js) - presenters only ever receive already-mapped data.
function buildMappedRequest(overrides = {}) {
  return {
    id: "req-1",
    earnerType: "Zaposleni",
    earnerName: "Marko Markovic",
    iznos: "2000 RSD",
    status: "Zatrazeno",
    statusRaw: "requested",
    napomena: null,
    vreme: { zatrazeno: "01.01.2026. 10:00", odobreno: null, isplaceno: null, odbijeno: null },
    ...overrides,
  };
}

describe("preparePayoutRequestListData", () => {
  it("carries items and pagination through unmodified", () => {
    const result = { data: [buildMappedRequest()], page: 1, totalPages: 3 };
    const view = preparePayoutRequestListData(result, { status: "requested" });

    assert.equal(view.items.length, 1);
    assert.equal(view.pagination.totalPages, 3);
  });

  it("offers separate status and earner-type filters", () => {
    const view = preparePayoutRequestListData({ data: [], page: 1, totalPages: 1 });
    const filterNames = view.topbar.filters.map((f) => f.name);

    assert.ok(filterNames.includes("status"));
    assert.ok(filterNames.includes("earnerType"));
  });

  it("preselects the status filter's current value from the query", () => {
    const view = preparePayoutRequestListData({ data: [], page: 1, totalPages: 1 }, { status: "paid" });
    const statusFilter = view.topbar.filters.find((f) => f.name === "status");

    assert.equal(statusFilter.value, "paid");
  });
});

describe("preparePayoutRequestDetailsData - actionsByStatus", () => {
  it("offers approve/mark-paid/reject for a 'requested' request", () => {
    const view = preparePayoutRequestDetailsData(buildMappedRequest({ statusRaw: "requested" }));
    const actions = view.sidebar.find((s) => s.title === "Promena statusa").data.actions;
    const labels = actions.map((a) => a.label);

    assert.deepEqual(labels.sort(), ["Odbij", "Odobri", "Označi kao isplaćeno"].sort());
  });

  it("offers only mark-paid/reject for an already-'approved' request - no re-approving", () => {
    const view = preparePayoutRequestDetailsData(buildMappedRequest({ statusRaw: "approved" }));
    const actions = view.sidebar.find((s) => s.title === "Promena statusa").data.actions;
    const labels = actions.map((a) => a.label);

    assert.deepEqual(labels.sort(), ["Odbij", "Označi kao isplaćeno"].sort());
    assert.ok(!labels.includes("Odobri"), "an already-approved request must not be offered 'Odobri' again");
  });

  it("offers no actions at all for a 'paid' request - a terminal state", () => {
    const view = preparePayoutRequestDetailsData(buildMappedRequest({ statusRaw: "paid" }));
    const actions = view.sidebar.find((s) => s.title === "Promena statusa").data.actions;

    assert.deepEqual(actions, []);
  });

  it("offers no actions at all for a 'rejected' request - also terminal", () => {
    const view = preparePayoutRequestDetailsData(buildMappedRequest({ statusRaw: "rejected" }));
    const actions = view.sidebar.find((s) => s.title === "Promena statusa").data.actions;

    assert.deepEqual(actions, []);
  });

  it("shows '-' placeholders for timestamps that haven't happened yet", () => {
    const view = preparePayoutRequestDetailsData(buildMappedRequest());
    const timeSection = view.sidebar.find((s) => s.title === "Vreme");
    const odobreno = timeSection.rows.find((r) => r.label === "Odobreno");

    assert.equal(odobreno.value, "-");
  });

  it("shows the real timestamp once a stage has actually happened", () => {
    const view = preparePayoutRequestDetailsData(
      buildMappedRequest({ statusRaw: "paid", vreme: { zatrazeno: "01.01.2026.", odobreno: "02.01.2026.", isplaceno: "03.01.2026.", odbijeno: null } })
    );
    const timeSection = view.sidebar.find((s) => s.title === "Vreme");

    assert.equal(timeSection.rows.find((r) => r.label === "Odobreno").value, "02.01.2026.");
    assert.equal(timeSection.rows.find((r) => r.label === "Isplaćeno").value, "03.01.2026.");
  });

  it("uses the earner's name as the last breadcrumb", () => {
    const view = preparePayoutRequestDetailsData(buildMappedRequest({ earnerName: "Ana Anic" }));
    assert.equal(view.breadcrumbs.at(-1).label, "Ana Anic");
  });
});
describe("preparePayoutRequestListData (tabs per earner type)", () => {
  const empty = { data: [], page: 1, totalPages: 1 };
  const totals = {
    requested: { count: 1, sum: 1000 }, approved: { count: 1, sum: 2000 }, paid: { count: 3, sum: 9000 }, rejected: { count: 0, sum: 0 },
    pending: { count: 2, sum: 3000 },
  };

  it("offers Svi / Partneri / Zaposleni tabs and marks the current one", () => {
    const view = preparePayoutRequestListData(empty, {}, { earnerType: "partner", totals });
    assert.deepEqual(view.tabs.map((t) => [t.label, t.url, t.active]), [
      ["Svi", "/admin/isplate", false],
      ["Partneri", "/admin/isplate/partneri", true],
      ["Zaposleni", "/admin/isplate/zaposleni", false],
    ]);
    assert.equal(view.pagination.basePath, "/admin/isplate/partneri");
  });

  it("a typed tab drops the Tip column and filter and shows the paid date", () => {
    const view = preparePayoutRequestListData(empty, {}, { earnerType: "employee", totals });
    const keys = view.columns.map((c) => c.key);
    assert.ok(!keys.includes("earnerType"));
    assert.ok(keys.includes("isplaceno"));
    assert.ok(!view.topbar.filters.some((f) => f.name === "earnerType"));
  });

  it("the Svi tab keeps the Tip column and filter", () => {
    const view = preparePayoutRequestListData(empty, {}, { earnerType: null });
    assert.ok(view.columns.some((c) => c.key === "earnerType"));
    assert.ok(view.topbar.filters.some((f) => f.name === "earnerType"));
    assert.equal(view.summary, null);
  });

  it("shows paid / pending / rejected totals and keeps the profile filters on submit", () => {
    const view = preparePayoutRequestListData(empty, {}, { earnerType: "partner", totals });
    assert.equal(view.summary.length, 3);
    assert.equal(view.summary[1].count, 2);
    assert.deepEqual(view.topbar.keepParams, ["partnerId", "employeeId"]);
  });

  it("links the earner name on the details page to the profile", () => {
    const details = preparePayoutRequestDetailsData(buildMappedRequest({ earnerProfileUrl: "/admin/zaposleni/detalji/abc" }));
    const row = details.sections[0].rows.find((r) => r.label === "Ime");
    assert.match(row.html, /href="\/admin\/zaposleni\/detalji\/abc"/);
  });
});

describe("preparePayoutRequestListData (monthly chart)", () => {
  const empty = { data: [], page: 1, totalPages: 1 };
  const monthly = { labels: ["nov 26", "dec 26"], partner: [1000, 0], employee: [0, 500] };

  it("stacks partners and employees on the Svi tab", () => {
    const { chart } = preparePayoutRequestListData(empty, {}, { earnerType: null, monthly });
    assert.deepEqual(chart.datasets.map((d) => d.label), ["Partneri", "Zaposleni"]);
    assert.equal(chart.stacked, true);
    assert.equal(chart.empty, false);
  });

  it("a typed tab charts only its own series", () => {
    const { chart } = preparePayoutRequestListData(empty, {}, { earnerType: "employee", monthly });
    assert.deepEqual(chart.datasets.map((d) => d.label), ["Zaposleni"]);
    assert.equal(chart.stacked, false);
  });

  it("flags an all-zero chart as empty and omits the chart without data", () => {
    const zero = { labels: ["dec 26"], partner: [0], employee: [0] };
    assert.equal(preparePayoutRequestListData(empty, {}, { monthly: zero }).chart.empty, true);
    assert.equal(preparePayoutRequestListData(empty, {}, {}).chart, null);
  });
});
