import { describe, it } from "node:test";
import assert from "node:assert/strict";
import indexService from "../../../src/services/index.service.js";
import contactService from "../../../src/services/contact.service.js";
import serviceRepo from "../../../src/repositories/service.repository.js";

const person = { firstName: "Ana", lastName: "Anić", email: "ana@example.com", consent: true };

describe("index.service - poklon vaučer through the contact form", () => {
  it("stores the voucher details inside the message and leaves normal messages alone", async (t) => {
    const sent = [];
    t.mock.method(contactService, "submitContact", async (data) => { sent.push(data); return {}; });

    await indexService.submitContactForm({ ...person, topic: "Poklon vaučer", message: "", voucherKind: "amount", voucherAmount: "5000", voucherRecipientEmail: "mama@example.com", voucherPayment: "elektronski" }, {});
    assert.match(sent[0].message, /Iznos: 5000 RSD/);
    assert.match(sent[0].message, /Email primaoca: mama@example\.com/);
    assert.match(sent[0].message, /Elektronska uplata/);

    await indexService.submitContactForm({ ...person, topic: "Masaža", message: "Zanima me termin" }, {});
    assert.equal(sent[1].message, "Zanima me termin");
  });

  it("a voucher request needs no free text, an ordinary one still does", async (t) => {
    t.mock.method(contactService, "submitContact", async () => ({}));
    await indexService.submitContactForm({ ...person, topic: "Poklon vaučer", voucherKind: "service", voucherService: "Masaža", voucherRecipientEmail: "a@b.rs", voucherPayment: "salon" }, {});
    await assert.rejects(() => indexService.submitContactForm({ ...person, topic: "Masaža", message: "" }, {}), (e) => e.statusCode === 400);
  });

  it("offers the names of the active services for the form", async (t) => {
    const mock = t.mock.method(serviceRepo, "findServices", async () => ({ data: [{ name: "Relaks masaža" }, { name: "" }, { name: "HIFU lice" }] }));
    assert.deepEqual(await indexService.getVoucherServiceOptions(), ["Relaks masaža", "HIFU lice"]);
    assert.deepEqual(mock.mock.calls[0].arguments[0].filters, { isActive: true });
  });
});
