// Contact form: shows the extra fields that belong to the topic - "poklon vaučer"
// (/kontakt?tema=Poklon%20vaučer) or the club. Server-side validation is the real check;
// this only toggles what is visible and which fields are required.
(function () {
  var topic = document.getElementById("contact-topic");
  var message = document.getElementById("contact-message");
  if (!topic || !message) return;
  var optional = document.getElementById("contact-message-optional");

  function byId(id) { return document.getElementById(id); }
  function norm(value) { return String(value || "").trim().toLowerCase(); }

  var voucher = byId("voucher-fields");
  var kind = byId("voucher-kind");
  var club = byId("club-fields");
  var interest = byId("club-interest");
  var time = byId("club-time");

  function syncVoucher(on) {
    var k = kind.value;
    var service = byId("voucher-service");
    var amount = byId("voucher-amount");
    voucher.hidden = !on;
    byId("voucher-service-wrap").hidden = !(on && k === "service");
    byId("voucher-amount-wrap").hidden = !(on && k === "amount");
    // hidden inputs are disabled so they are neither validated by the browser nor submitted
    [kind, byId("voucher-recipient-email"), byId("voucher-payment")].forEach(function (el) { el.disabled = !on; el.required = on; });
    service.disabled = !(on && k === "service"); service.required = on && k === "service";
    amount.disabled = !(on && k === "amount"); amount.required = on && k === "amount";
  }

  function sync() {
    var current = norm(topic.value);
    var voucherOn = !!voucher && current === norm(topic.getAttribute("data-voucher-topic"));
    var clubOn = !!club && (current === norm(topic.getAttribute("data-club-topic")) || current === "klub");
    if (voucher) syncVoucher(voucherOn);
    if (club) {
      club.hidden = !clubOn;
      interest.disabled = time.disabled = !clubOn;
      interest.required = clubOn;
    }
    message.required = !(voucherOn || clubOn);
    if (optional) optional.hidden = !(voucherOn || clubOn);
  }

  topic.addEventListener("input", sync);
  if (kind) kind.addEventListener("change", sync);
  sync();
})();
