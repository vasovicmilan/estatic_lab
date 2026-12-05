// Contact form: shows the "poklon vaučer" fields when the topic is "Poklon vaučer"
// (the page is opened with /kontakt?tema=Poklon%20vaučer). Server-side validation
// is the real check; this only toggles what is visible and which fields are required.
(function () {
  var topic = document.getElementById("contact-topic");
  var box = document.getElementById("voucher-fields");
  if (!topic || !box) return;

  var kind = document.getElementById("voucher-kind");
  var serviceWrap = document.getElementById("voucher-service-wrap");
  var amountWrap = document.getElementById("voucher-amount-wrap");
  var service = document.getElementById("voucher-service");
  var amount = document.getElementById("voucher-amount");
  var email = document.getElementById("voucher-recipient-email");
  var payment = document.getElementById("voucher-payment");
  var message = document.getElementById("contact-message");
  var optional = document.getElementById("contact-message-optional");
  var wanted = String(topic.getAttribute("data-voucher-topic") || "").trim().toLowerCase();

  function sync() {
    var on = String(topic.value || "").trim().toLowerCase() === wanted;
    var k = kind.value;
    box.hidden = !on;
    serviceWrap.hidden = !(on && k === "service");
    amountWrap.hidden = !(on && k === "amount");
    // hidden inputs are disabled so they are neither validated by the browser nor submitted
    [kind, email, payment].forEach(function (el) { el.disabled = !on; el.required = on; });
    service.disabled = !(on && k === "service"); service.required = on && k === "service";
    amount.disabled = !(on && k === "amount"); amount.required = on && k === "amount";
    message.required = !on;
    if (optional) optional.hidden = !on;
  }

  topic.addEventListener("input", sync);
  kind.addEventListener("change", sync);
  sync();
})();
