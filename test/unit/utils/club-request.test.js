import { describe, it } from "node:test";
import assert from "node:assert/strict";

// the club module is off in .env.test; this file runs in its own process, so it can switch it on
process.env.ENABLED_MODULES = "blog,shop,booking,club";
const { composeContactMessage } = await import("../../../src/utils/voucher-request.util.js");
const { validateContactCreate } = await import("../../../src/middlewares/validators/contact.validator.js");
const { validateNewsletterSubscribe } = await import("../../../src/middlewares/validators/newsletter.validator.js");
const { validationResult } = await import("express-validator");

const run = async (chain, body) => {
  const req = { body };
  for (const step of chain.slice(0, -1)) await step.run(req);
  return validationResult(req).array().map((e) => e.path);
};
const base = { firstName: "Ana", lastName: "Anić", email: "ana@primer.rs", consent: "true", topic: "Klub Zdrav Doručak" };

describe("club question through the contact form", () => {
  it("needs no free text when the choice is made", async () => {
    assert.deepEqual(await run(validateContactCreate, { ...base, clubInterest: "merenje", clubTime: "830" }), []);
    assert.ok((await run(validateContactCreate, { ...base })).includes("message"));
    assert.ok((await run(validateContactCreate, { ...base, clubInterest: "x", message: "Dobar dan svima" })).includes("clubInterest"));
  });

  it("writes the choice into the message, also for the short ?tema=Klub links", () => {
    const text = composeContactMessage({ topic: "Klub", clubInterest: "clanstvo", clubTime: "7", message: "Pozdrav" });
    assert.match(text, /^Pozdrav/);
    assert.match(text, /Zanima me: Članstvo u klubu/);
    assert.match(text, /Oko 7:00/);
    assert.equal(composeContactMessage({ topic: "Nešto drugo", clubInterest: "clanstvo", message: "Pozdrav" }), "Pozdrav");
  });

  it("accepts the club newsletter interest", async () => {
    assert.deepEqual(await run(validateNewsletterSubscribe, { email: "ana@primer.rs", consent: "true", interests: ["club"] }), []);
  });
});
