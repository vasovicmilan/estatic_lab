import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { infoRow, badge, couponBlock } from "../../../src/utils/email-content.util.js";
import { renderTemplate } from "../../../src/services/email.service.js";

const EVIL = `<a href="https://zlo.example">Klikni</a>`;

describe("email content helpers", () => {
  it("escapes plain text in rows, badges and coupon blocks", () => {
    for (const html of [infoRow(EVIL, "x"), infoRow("Ime", EVIL), infoRow("Status", badge(EVIL, "red")), couponBlock(EVIL, EVIL)]) {
      assert.ok(!html.includes(EVIL));
      assert.match(html, /&lt;a href=/);
    }
  });

  it("keeps the badge markup inside a row", () => {
    assert.match(infoRow("Status", badge("Otkazano", "red")), /<span style=[^>]*>Otkazano<\/span>/);
  });

  it("does not let a cancellation or refusal reason carry markup", async () => {
    const order = { status: "Otkazano", razlogOtkazivanja: EVIL, razlogVracanja: EVIL, stavke: [{ naziv: EVIL, varijanta: "50ml", kolicina: 2 }], ukupnaCena: "10 RSD" };
    const html = await renderTemplate("order-status-update", { firstName: "Iva", order, status: "Otkazano", ordersUrl: "https://x.example" });
    assert.ok(!html.includes(EVIL));
    assert.match(html, /× 2/);
  });
});
