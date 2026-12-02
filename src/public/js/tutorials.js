// /uputstva - device + language choice and lazy video loading (no video bytes are requested
// until someone presses play; every URL goes through the role-checked /uputstva/* routes).
(function () {
  var state = { device: "desktop", lang: "sr" };
  try {
    var saved = JSON.parse(localStorage.getItem("tutorialsPrefs") || "{}");
    if (saved.device === "mobile" || saved.device === "desktop") state.device = saved.device;
    else if (window.matchMedia && window.matchMedia("(max-width: 767px)").matches) state.device = "mobile";
    if (saved.lang === "en" || saved.lang === "sr") state.lang = saved.lang;
  } catch (e) {}

  var dialog = document.getElementById("tutorialDialog");
  function closeDialog() {
    if (!dialog) return;
    var v = dialog.querySelector("video");
    if (v) { v.pause(); v.removeAttribute("src"); v.load(); }
    dialog.querySelector(".tutorial-dialog-body").innerHTML = "";
  }
  function openDialog(video, titleText) {
    dialog.querySelector("#tutorialDialogTitle").textContent = titleText || "";
    var body = dialog.querySelector(".tutorial-dialog-body");
    body.innerHTML = "";
    video.className = "tutorial-dialog-video";
    body.appendChild(video);
    dialog.showModal();
  }
  if (dialog) {
    dialog.addEventListener("close", closeDialog);
    dialog.addEventListener("click", function (e) {
      // a click on the dark backdrop (the dialog element itself) or on the X closes it
      if (e.target === dialog || e.target.closest("[data-dialog-close]")) dialog.close();
    });
  }

  // search + collapsible groups (shown when there are many tutorials, e.g. an administrator's 45)
  var searchInput = document.getElementById("tutorialSearch");
  function normalize(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "dj");
  }
  function applySearch() {
    if (!searchInput) return;
    var q = normalize(searchInput.value.trim());
    var anyShown = false;
    document.querySelectorAll("[data-tutorial-group]").forEach(function (group) {
      var shown = 0;
      group.querySelectorAll(".tutorial-card").forEach(function (card) {
        var text = normalize(card.textContent);
        var match = !q || text.indexOf(q) !== -1;
        card.parentElement.hidden = !match;
        if (match) shown += 1;
      });
      group.hidden = shown === 0;
      var count = group.querySelector("[data-group-count]");
      if (count) count.textContent = String(shown);
      // while searching, groups with hits are opened so the result is visible, not hidden in a closed group
      if (q && shown > 0) group.open = true;
      if (shown > 0) anyShown = true;
    });
    var none = document.getElementById("tutorialNoResults");
    if (none) none.hidden = !q || anyShown;
  }
  if (searchInput) searchInput.addEventListener("input", applySearch);

  function cards() { return Array.prototype.slice.call(document.querySelectorAll(".tutorial-card")); }

  function save() { try { localStorage.setItem("tutorialsPrefs", JSON.stringify(state)); } catch (e) {} }

  var posterObserver = null;
  function loadPoster(btn) {
    var url = btn.getAttribute("data-poster-url");
    if (url) { btn.style.backgroundImage = "url(" + url + ")"; btn.removeAttribute("data-poster-url"); }
  }
  function watchPoster(btn) {
    if (!("IntersectionObserver" in window)) { loadPoster(btn); return; }
    if (!posterObserver) {
      posterObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { posterObserver.unobserve(en.target); loadPoster(en.target); }
        });
      }, { rootMargin: "200px 0px" });
    }
    posterObserver.observe(btn);
  }

  function render() {
    document.querySelectorAll("[data-device-choice]").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-device-choice") === state.device); });
    document.querySelectorAll("[data-lang-choice]").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-lang-choice") === state.lang); });
    cards().forEach(function (card) {
      var id = card.getAttribute("data-tutorial-id");
      var available = card.getAttribute("data-variants").split(",").filter(Boolean);
      // not every tutorial exists in both versions: if the chosen one is missing, show the other
      // (a phone video still teaches the same clicks) and say so, instead of an empty card
      var device = available.indexOf(state.device) !== -1 ? state.device : (available[0] || state.device);
      var fallback = device !== state.device;
      var hasDevice = available.indexOf(device) !== -1;
      var langs = (card.getAttribute("data-langs-" + device) || "").split(",").filter(Boolean);
      var lang = langs.indexOf(state.lang) !== -1 ? state.lang : (langs[0] || null);
      var box = card.querySelector(".tutorial-player-box");
      var title = card.querySelector("[data-title-sr]");
      var intro = card.querySelector("[data-intro-sr]");
      title.textContent = title.getAttribute("data-title-" + state.lang) || title.getAttribute("data-title-sr");
      intro.textContent = intro.getAttribute("data-intro-" + state.lang) || intro.getAttribute("data-intro-sr");
      // changing device/language drops a running player; the next press loads the right file
      box.innerHTML = "";
      // every card keeps the same 16:9 frame (the covers are 16:9 for both versions); a phone video
      // opens in the enlarged window instead of being squeezed into a narrow strip inside the card
      box.classList.add("ratio-16x9");
      var note = card.querySelector(".tutorial-note");
      if (!note) {
        note = document.createElement("p");
        note.className = "tutorial-note small text-muted px-3 pt-2 mb-0";
        card.insertBefore(note, card.querySelector(".card-body"));
      }
      var notes = [];
      if (fallback) notes.push(device === "desktop" ? "Postoji samo verzija za računar." : "Postoji samo verzija za telefon.");
      if (lang && lang !== state.lang) notes.push("Titlovi su samo na jeziku: " + (lang === "sr" ? "srpski" : "English") + ".");
      note.textContent = notes.join(" ");
      note.hidden = notes.length === 0;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-dark border-0 rounded-0 tutorial-play";
      if (!hasDevice || !lang) {
        btn.disabled = true;
        btn.textContent = "Video još nije dostupan";
      } else {
        btn.setAttribute("aria-label", "Pusti video");
        btn.innerHTML = '<i class="bi bi-play-circle fs-1" aria-hidden="true"></i>';
        if (card.getAttribute("data-poster-" + device)) {
          btn.style.backgroundSize = "contain";
          btn.style.backgroundRepeat = "no-repeat";
          btn.style.backgroundPosition = "center";
          // the poster is fetched only when its card scrolls near the screen (24 cards must not
          // fire 24 image requests at once - that trips the Cloudflare rate-limit rule)
          var pLangs = (card.getAttribute("data-poster-langs-" + device) || "").split(",").filter(Boolean);
          var pLang = pLangs.indexOf(state.lang) !== -1 ? state.lang : (pLangs[0] || "");
          var pVer = card.getAttribute("data-poster-v-" + device) || "";
          var q = [];
          if (pLang) q.push("lang=" + pLang);
          if (pVer) q.push("v=" + encodeURIComponent(pVer));
          btn.setAttribute("data-poster-url", "/uputstva/poster/" + encodeURIComponent(id) + "/" + device + ".jpg" + (q.length ? "?" + q.join("&") : ""));
          watchPoster(btn);
        }
        btn.addEventListener("click", function () {
          var v = document.createElement("video");
          v.controls = true;
          v.autoplay = true;
          v.playsInline = true;
          v.preload = "metadata";
          v.src = "/uputstva/video/" + encodeURIComponent(id) + "/" + device + "/" + lang + ".mp4";
          if (device === "mobile" && dialog && dialog.showModal) {
            openDialog(v, title.textContent);
            return;
          }
          v.className = "w-100 h-100";
          box.innerHTML = "";
          box.appendChild(v);
        });
      }
      box.appendChild(btn);
    });
  }

  document.addEventListener("click", function (e) {
    var d = e.target.closest("[data-device-choice]");
    var l = e.target.closest("[data-lang-choice]");
    if (d) { state.device = d.getAttribute("data-device-choice"); save(); render(); applySearch(); }
    if (l) { state.lang = l.getAttribute("data-lang-choice"); save(); render(); applySearch(); }
  });

  render();
  applySearch();
})();
