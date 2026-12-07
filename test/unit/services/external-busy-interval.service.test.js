import { describe, it } from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns/promises";
import externalBusyIntervalRepo from "../../../src/repositories/external-busy-interval.repository.js";
import { syncEmployeeFromIcs } from "../../../src/services/external-busy-interval.service.js";
import { id } from "../../helpers/factories.js";

function buildEmployee(overrides = {}) {
  return { _id: id(), sredimeIcsUrl: "https://www.sredime.rs/feed.ics", ...overrides };
}

function icsText(uid, start, end, summary = "Klijent") {
  const fmt = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`, `SUMMARY:${summary}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}

function okResponse(text) {
  return new Response(text, { status: 200, headers: { "content-type": "text/calendar" } });
}

function mockPublicDns(t) {
  t.mock.method(dns, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
}

describe("external-busy-interval.service - syncEmployeeFromIcs", () => {
  it("does nothing (and never touches the network) when the employee has no configured feed URL", async (t) => {
    const fetchMock = t.mock.method(globalThis, "fetch", async () => okResponse(""));

    const result = await syncEmployeeFromIcs(buildEmployee({ sredimeIcsUrl: null }));

    assert.deepEqual(result, { synced: 0, removed: 0 });
    assert.equal(fetchMock.mock.calls.length, 0);
  });

  it("REGRESSION: passes an AbortSignal to fetch, so a slow/hanging feed can actually be aborted - not just caught if it happens to reject on its own", async (t) => {
    mockPublicDns(t);
    let capturedOptions;
    t.mock.method(globalThis, "fetch", async (url, options) => {
      capturedOptions = options;
      return okResponse("BEGIN:VCALENDAR\r\nEND:VCALENDAR");
    });
    t.mock.method(externalBusyIntervalRepo, "deleteStaleIntervals", async () => 0);

    await syncEmployeeFromIcs(buildEmployee());

    assert.ok(capturedOptions.signal instanceof AbortSignal, "fetch must be called with an AbortSignal so it can be timed out");
    assert.equal(capturedOptions.signal.aborted, false, "the signal must not already be aborted at call time");
    assert.equal(capturedOptions.redirect, "manual", "redirects must be followed by hand so every hop is checked");
  });

  it("REGRESSION: a feed fetch that aborts/times out rejects normally for that one employee, instead of hanging", async (t) => {
    mockPublicDns(t);
    t.mock.method(globalThis, "fetch", async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    });

    await assert.rejects(() => syncEmployeeFromIcs(buildEmployee()), (err) => err.name === "AbortError");
  });

  it("still parses and upserts VEVENT entries normally when the feed responds in time", async (t) => {
    mockPublicDns(t);
    const future = new Date(Date.now() + 3600000);
    t.mock.method(globalThis, "fetch", async () => okResponse(icsText("uid-1", future, new Date(future.getTime() + 1800000))));
    const upsertMock = t.mock.method(externalBusyIntervalRepo, "upsertInterval", async () => ({}));
    t.mock.method(externalBusyIntervalRepo, "deleteStaleIntervals", async () => 0);

    const result = await syncEmployeeFromIcs(buildEmployee());

    assert.equal(result.synced, 1);
    assert.equal(upsertMock.mock.calls.length, 1);
    assert.equal(upsertMock.mock.calls[0].arguments[2], "uid-1");
  });

  it("SSRF: a stored URL on a domain outside the allow-list is refused before any request is made", async (t) => {
    mockPublicDns(t);
    const fetchMock = t.mock.method(globalThis, "fetch", async () => okResponse(""));

    await assert.rejects(() => syncEmployeeFromIcs(buildEmployee({ sredimeIcsUrl: "https://evil.example.com/feed.ics" })), /odbijena/);
    assert.equal(fetchMock.mock.calls.length, 0);
  });

  it("SSRF: an allowed domain that resolves to an internal address is refused", async (t) => {
    t.mock.method(dns, "lookup", async () => [{ address: "169.254.169.254", family: 4 }]);
    const fetchMock = t.mock.method(globalThis, "fetch", async () => okResponse(""));

    await assert.rejects(() => syncEmployeeFromIcs(buildEmployee()), /internu adresu/);
    assert.equal(fetchMock.mock.calls.length, 0);
  });

  it("SSRF: a redirect to a domain outside the allow-list is not followed", async (t) => {
    mockPublicDns(t);
    const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1:3000/admin" } }));

    await assert.rejects(() => syncEmployeeFromIcs(buildEmployee()), /odbijena/);
    assert.equal(fetchMock.mock.calls.length, 1, "only the first request is sent, the redirect target is never requested");
  });

  it("follows a redirect that stays on an allowed domain", async (t) => {
    mockPublicDns(t);
    const future = new Date(Date.now() + 3600000);
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
      calls += 1;
      if (calls === 1) return new Response(null, { status: 301, headers: { location: "https://cal.sredime.rs/feed.ics" } });
      return okResponse(icsText("uid-2", future, new Date(future.getTime() + 1800000)));
    });
    t.mock.method(externalBusyIntervalRepo, "upsertInterval", async () => ({}));
    t.mock.method(externalBusyIntervalRepo, "deleteStaleIntervals", async () => 0);

    const result = await syncEmployeeFromIcs(buildEmployee());
    assert.equal(result.synced, 1);
    assert.equal(calls, 2);
  });
});
