import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { getIcsUrlProblem, isAllowedIcsUrl, isPrivateAddress, getAllowedIcsHosts } from "../../../src/utils/ics-url.util.js";

const ORIGINAL = process.env.SREDIME_ICS_ALLOWED_HOSTS;
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.SREDIME_ICS_ALLOWED_HOSTS;
  else process.env.SREDIME_ICS_ALLOWED_HOSTS = ORIGINAL;
});

describe("ics-url.util", () => {
  describe("getIcsUrlProblem", () => {
    it("accepts https links on the default SrediMe domains and their subdomains", () => {
      delete process.env.SREDIME_ICS_ALLOWED_HOSTS;
      assert.equal(isAllowedIcsUrl("https://www.sredime.rs/ical/abc.ics"), true);
      assert.equal(isAllowedIcsUrl("https://sredime.com/feed.ics"), true);
      assert.equal(isAllowedIcsUrl("https://api.sredime.rs/x"), true);
    });

    it("rejects plain http, other schemes and garbage", () => {
      assert.ok(getIcsUrlProblem("http://www.sredime.rs/a.ics"));
      assert.ok(getIcsUrlProblem("file:///etc/passwd"));
      assert.ok(getIcsUrlProblem("not a url"));
      assert.ok(getIcsUrlProblem(""));
    });

    it("rejects look-alike domains (suffix must match on a dot boundary)", () => {
      assert.ok(getIcsUrlProblem("https://evilsredime.rs/a.ics"));
      assert.ok(getIcsUrlProblem("https://sredime.rs.evil.com/a.ics"));
      assert.ok(getIcsUrlProblem("https://www.sredime.rs@evil.com/a.ics"));
    });

    it("rejects IP addresses, credentials and non-standard ports", () => {
      assert.ok(getIcsUrlProblem("https://127.0.0.1/a.ics"));
      assert.ok(getIcsUrlProblem("https://[::1]/a.ics"));
      assert.ok(getIcsUrlProblem("https://user:pass@www.sredime.rs/a.ics"));
      assert.ok(getIcsUrlProblem("https://www.sredime.rs:8443/a.ics"));
    });

    it("reads the allow-list from SREDIME_ICS_ALLOWED_HOSTS", () => {
      process.env.SREDIME_ICS_ALLOWED_HOSTS = "kalendar.example.org, *.partner.test";
      assert.deepEqual(getAllowedIcsHosts(), ["kalendar.example.org", "partner.test"]);
      assert.equal(isAllowedIcsUrl("https://kalendar.example.org/f.ics"), true);
      assert.equal(isAllowedIcsUrl("https://x.partner.test/f.ics"), true);
      assert.equal(isAllowedIcsUrl("https://www.sredime.rs/f.ics"), false);
    });
  });

  describe("isPrivateAddress", () => {
    it("flags loopback, private, link-local, CGNAT and metadata addresses", () => {
      for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1"]) {
        assert.equal(isPrivateAddress(a), true, a);
      }
    });

    it("flags IPv6 loopback, unique-local, link-local and IPv4-mapped private addresses", () => {
      for (const a of ["::1", "::", "fc00::1", "fd12::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.5"]) {
        assert.equal(isPrivateAddress(a), true, a);
      }
    });

    it("lets ordinary public addresses through", () => {
      for (const a of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
        assert.equal(isPrivateAddress(a), false, a);
      }
    });

    it("refuses anything that is not an IP address", () => {
      assert.equal(isPrivateAddress("localhost"), true);
    });
  });
});
