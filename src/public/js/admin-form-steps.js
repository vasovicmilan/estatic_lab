// Dugačke admin forme kao koraci. Markup dolazi sa servera kao obične sekcije
// (data-form-step-start na naslovu sekcije) - bez JavaScript-a forma se i dalje vidi cela.
// Ovde se sekcije pretvaraju u korake: traka sa koracima, Nazad / Dalje, skok na prvu grešku.
(function () {
  // Ako app.min.css nije ponovo izgrađen (npm run build:css) na serveru, koraci bi se prikazali kao
  // gola numerisana lista. Zato se osnovni stilovi ubace odavde samo kada stylesheet nedostaje.
  var FALLBACK_CSS = ".form-steps-nav { display: flex; gap: .5rem; list-style: none; padding: 0 0 .25rem; margin: 0 0 .5rem; overflow-x: auto; scrollbar-width: thin; }\n.form-steps-nav li { flex: 0 0 auto; }\n.form-steps-tab { display: inline-flex; align-items: center; gap: .5rem; padding: .4rem .75rem; border: 1px solid var(--bs-border-color, #dee2e6); border-radius: 999px; background: #fff; color: var(--bs-secondary-color, #6c757d); font-size: .875rem; white-space: nowrap; cursor: pointer; }\n.form-steps-tab:hover { border-color: var(--bs-primary, #0d6efd); color: var(--bs-primary, #0d6efd); }\n.form-steps-num { display: inline-flex; align-items: center; justify-content: center; width: 1.4rem; height: 1.4rem; border-radius: 50%; background: var(--bs-light, #f8f9fa); border: 1px solid var(--bs-border-color, #dee2e6); font-size: .75rem; font-weight: 600; }\n.form-steps-tab.active { background: var(--bs-primary, #0d6efd); border-color: var(--bs-primary, #0d6efd); color: #fff; }\n.form-steps-tab.active .form-steps-num { background: rgba(255, 255, 255, .2); border-color: transparent; color: #fff; }\n.form-steps-tab.done .form-steps-num { background: var(--bs-success, #198754); border-color: var(--bs-success, #198754); color: #fff; }\n.form-steps-tab.has-error { border-color: var(--bs-danger, #dc3545); color: var(--bs-danger, #dc3545); }\n.form-steps-tab.has-error .form-steps-num { background: var(--bs-danger, #dc3545); border-color: var(--bs-danger, #dc3545); color: #fff; }\n.form-steps-progress { height: 4px; background: var(--bs-border-color, #dee2e6); border-radius: 2px; margin-bottom: 1.25rem; overflow: hidden; }\n.form-steps-progress-fill { height: 100%; background: var(--bs-primary, #0d6efd); transition: width .2s ease; }\n.form-step[hidden] { display: none !important; }\n@media (max-width: 575.98px) { .form-steps-label { max-width: 7rem; overflow: hidden; text-overflow: ellipsis; } }\n.admin-form-actions{position:sticky;bottom:0;z-index:5;background:#fff;padding-bottom:.75rem;margin-top:1rem}";

  function ensureStyles(probe) {
    if (window.getComputedStyle(probe).display === "flex") return;
    var style = document.createElement("style");
    style.textContent = FALLBACK_CSS;
    document.head.appendChild(style);
  }

  function init(form) {
    var row = form.querySelector(":scope > .row");
    if (!row) return;

    var groups = [];
    Array.prototype.slice.call(row.children).forEach(function (child) {
      var title = child.getAttribute("data-form-step-start");
      if (title !== null) {
        groups.push({ title: title, nodes: [] });
        child.classList.add("d-none"); // naslov sekcije je zamenjen trakom koraka
      }
      if (groups.length) groups[groups.length - 1].nodes.push(child);
    });
    if (groups.length < 2) return;

    var isEdit = !!form.querySelector('input[name="_method"][value="PUT"]');
    var current = 0;

    var shell = document.createElement("div");
    shell.className = "form-steps";

    var nav = document.createElement("ol");
    nav.className = "form-steps-nav";
    nav.setAttribute("aria-label", "Koraci forme");

    var bar = document.createElement("div");
    bar.className = "form-steps-progress";
    var barFill = document.createElement("div");
    barFill.className = "form-steps-progress-fill";
    bar.appendChild(barFill);

    var panels = document.createElement("div");

    groups.forEach(function (group, index) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "form-steps-tab";
      btn.innerHTML = '<span class="form-steps-num"></span><span class="form-steps-label"></span>';
      btn.querySelector(".form-steps-num").textContent = String(index + 1);
      btn.querySelector(".form-steps-label").textContent = group.title;
      btn.addEventListener("click", function () { go(index); });
      li.appendChild(btn);
      nav.appendChild(li);
      group.tab = btn;

      var panel = document.createElement("div");
      panel.className = "row g-3 form-step";
      panel.setAttribute("data-step-index", String(index));
      group.nodes.forEach(function (n) { panel.appendChild(n); });
      panels.appendChild(panel);
      group.panel = panel;
    });

    var actions = document.createElement("div");
    actions.className = "form-steps-actions d-flex justify-content-between gap-2 mt-2";
    var prev = document.createElement("button");
    prev.type = "button";
    prev.className = "btn btn-outline-secondary";
    prev.innerHTML = '<i class="bi bi-arrow-left"></i> Nazad';
    var next = document.createElement("button");
    next.type = "button";
    next.className = "btn btn-primary";
    next.innerHTML = 'Dalje <i class="bi bi-arrow-right"></i>';
    prev.addEventListener("click", function () { go(current - 1); });
    next.addEventListener("click", function () { go(current + 1); });
    actions.appendChild(prev);
    actions.appendChild(next);

    shell.appendChild(nav);
    shell.appendChild(bar);
    shell.appendChild(panels);
    shell.appendChild(actions);
    row.replaceWith(shell);
    ensureStyles(nav);

    var submitBar = form.querySelector("[data-submit-btn]");
    submitBar = submitBar ? submitBar.closest(".border-top") : null;

    function hasError(group) {
      return Array.prototype.some.call(group.panel.querySelectorAll("[data-field-error]"), function (el) {
        return !el.classList.contains("d-none") && el.textContent.trim() !== "";
      });
    }

    function render() {
      groups.forEach(function (group, index) {
        group.panel.hidden = index !== current;
        group.tab.classList.toggle("active", index === current);
        group.tab.classList.toggle("done", index < current);
        group.tab.classList.toggle("has-error", hasError(group));
        if (index === current) group.tab.setAttribute("aria-current", "step");
        else group.tab.removeAttribute("aria-current");
      });
      barFill.style.width = ((current + 1) / groups.length) * 100 + "%";
      prev.disabled = current === 0;
      next.hidden = current === groups.length - 1;
      // nova forma: Sačuvaj tek na poslednjem koraku; izmena: uvek dostupno
      if (submitBar) submitBar.style.setProperty("display", !isEdit && current !== groups.length - 1 ? "none" : "", "important");
    }

    function go(index) {
      current = Math.max(0, Math.min(groups.length - 1, index));
      render();
      keepStepsInView();
    }

    // Ne skačemo na vrh forme pri svakom koraku (to je skrivalo meni i pomeralo ekran). Pomeramo samo
    // ako je traka sa koracima ispala iz vidljivog dela - i tada tek toliko da se vidi ispod lepljivog menija.
    function stickyOffset() {
      var offset = 0;
      document.querySelectorAll("header, nav, .sticky-top, .fixed-top").forEach(function (el) {
        var st = window.getComputedStyle(el);
        if ((st.position === "fixed" || st.position === "sticky") && el.getBoundingClientRect().top <= 1) {
          offset = Math.max(offset, el.getBoundingClientRect().bottom);
        }
      });
      return offset;
    }

    function keepStepsInView() {
      var top = nav.getBoundingClientRect().top;
      var min = stickyOffset() + 8;
      if (top < min) window.scrollBy({ top: top - min, behavior: "smooth" });
      else if (top > window.innerHeight - 80) window.scrollBy({ top: top - min, behavior: "smooth" });
    }

    function openFirstError() {
      for (var i = 0; i < groups.length; i++) {
        if (hasError(groups[i])) { current = i; render(); return true; }
      }
      return false;
    }

    // nevalidno polje u skrivenom koraku: otvori taj korak
    form.addEventListener("invalid", function (e) {
      for (var i = 0; i < groups.length; i++) {
        if (groups[i].panel.contains(e.target)) { if (i !== current) { current = i; render(); } break; }
      }
    }, true);

    form.addEventListener("submit", function () { setTimeout(openFirstError, 0); });

    // Enter u polju ne sme da snimi nepotpunu novu formu - samo ide na sledeći korak
    form.addEventListener("keydown", function (e) {
      if (isEdit || e.key !== "Enter" || e.target.tagName !== "INPUT" || current === groups.length - 1) return;
      e.preventDefault();
      go(current + 1);
    });

    if (!openFirstError()) render();
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("form[data-stepped]").forEach(init);
  });
})();
