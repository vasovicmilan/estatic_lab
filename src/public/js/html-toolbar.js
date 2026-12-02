// Mini toolbar (bold / italic / link) for textareas that accept simple HTML, so editors don't have to
// remember tag syntax. Works on dynamically added textareas too (site-content sections are added by JS).
(function () {
  function wrap(ta, open, close, placeholder) {
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = ta.value.slice(start, end) || placeholder;
    ta.setRangeText(open + selected + close, start, end, "select");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus();
  }

  function attach(ta) {
    if (ta.dataset.htmlToolbar) return;
    ta.dataset.htmlToolbar = "1";
    const bar = document.createElement("div");
    bar.className = "btn-group btn-group-sm mb-1";
    const defs = [
      ["<b>B</b>", "Podebljano", () => wrap(ta, "<strong>", "</strong>", "tekst")],
      ["<i>I</i>", "Kurziv", () => wrap(ta, "<em>", "</em>", "tekst")],
      ['<i class="bi bi-link-45deg"></i> Link', "Dodaj link", () => {
        const url = window.prompt("Adresa linka (npr. /kontakt ili https://...)", "/");
        if (url) wrap(ta, '<a href="' + url.replace(/"/g, "&quot;") + '">', "</a>", "tekst linka");
      }],
    ];
    defs.forEach(([html, title, fn]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-outline-secondary";
      b.innerHTML = html;
      b.title = title;
      b.addEventListener("click", fn);
      bar.appendChild(b);
    });
    ta.parentNode.insertBefore(bar, ta);
  }

  function scan(root) {
    root.querySelectorAll("textarea:not([name])").forEach(attach); // JS-built section paragraphs only; named fields are plain text/lines
  }

  document.querySelectorAll("[data-html-toolbar-scope]").forEach((scope) => {
    scan(scope);
    new MutationObserver(() => scan(scope)).observe(scope, { childList: true, subtree: true });
  });
})();
