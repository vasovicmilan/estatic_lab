// Tabovi unutar jedne strane (komponenta includes/components/page-tabs-nav.ejs).
// [data-page-tabs] obuhvata dugmad [data-tab-target] i delove [data-tab-panel="id"]; deo koji važi za
// više tabova navodi ih sve ("firma prodavnica"). Bez JavaScript-a su svi delovi vidljivi.
(function () {
  var root = document.querySelector("[data-page-tabs]");
  if (!root) return;

  var buttons = Array.prototype.slice.call(root.querySelectorAll("[data-tab-target]"));
  var panels = Array.prototype.slice.call(root.querySelectorAll("[data-tab-panel]"));
  var storageKey = "tab:" + window.location.pathname;
  var active = null;

  function open(id) {
    if (!buttons.some(function (button) { return button.dataset.tabTarget === id; })) return;
    active = id;
    buttons.forEach(function (button) {
      var isActive = button.dataset.tabTarget === id;
      button.classList.toggle("active", isActive);
      button.setAttribute("aria-selected", String(isActive));
      button.tabIndex = isActive ? 0 : -1;
      // samo vodoravno pomeranje trake sa tabovima, strana ostaje gde jeste
      if (isActive) button.closest("ul").scrollLeft = button.offsetLeft - 16;
    });
    panels.forEach(function (panel) {
      panel.hidden = panel.dataset.tabPanel.split(" ").indexOf(id) === -1;
    });
  }

  buttons.forEach(function (button, index) {
    button.addEventListener("click", function () { open(button.dataset.tabTarget); });
    button.addEventListener("keydown", function (e) {
      var step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      var next = buttons[(index + step + buttons.length) % buttons.length];
      open(next.dataset.tabTarget);
      next.focus();
    });
  });

  document.querySelectorAll("[data-open-tab]").forEach(function (button) {
    button.addEventListener("click", function () {
      open(button.dataset.openTab);
      root.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  });

  // Posle čuvanja strana se učitava ponovo: tab se pamti samo za to jedno učitavanje.
  var remembered = null;
  try {
    remembered = window.sessionStorage.getItem(storageKey);
    window.sessionStorage.removeItem(storageKey);
  } catch { /* privatni režim: otvara se prvi tab */ }

  open(buttons[0].dataset.tabTarget);
  if (remembered) open(remembered);

  document.addEventListener("submit", function () {
    try { window.sessionStorage.setItem(storageKey, active); } catch { /* isto */ }
  }, true);

  // Više formi na jednoj strani: čuvanje jedne bi tiho odbacilo izmene u drugoj, koja se ne vidi.
  if (!root.hasAttribute("data-warn-unsaved")) return;
  var changed = [];
  var submitted = null;
  function markChanged(e) {
    var form = e.target.closest("form");
    if (form && changed.indexOf(form) === -1) changed.push(form);
  }
  root.addEventListener("input", markChanged);
  root.addEventListener("change", markChanged);
  root.addEventListener("submit", function (e) { submitted = e.target; });
  window.addEventListener("beforeunload", function (e) {
    var saving = submitted;
    submitted = null;
    if (changed.some(function (form) { return form !== saving; })) e.preventDefault();
  });
})();
