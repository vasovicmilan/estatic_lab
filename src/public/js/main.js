document.addEventListener("DOMContentLoaded", () => {
  // premium polish (see public/css/premium.css) - public site only (the public footer is
  // the marker; admin/employee/partner portals use portal-footer and are left untouched).
  (function initPremiumUi() {
    if (!document.querySelector(".site-footer")) return;

    // 1) navbar gets a soft shadow once the page is scrolled
    const nav = document.querySelector(".navbar.sticky-top");
    if (nav) {
      let ticking = false;
      const update = () => {
        nav.classList.toggle("is-scrolled", window.scrollY > 8);
        ticking = false;
      };
      window.addEventListener("scroll", () => {
        if (!ticking) { ticking = true; requestAnimationFrame(update); }
      }, { passive: true });
      update();
    }

    // 2) scroll reveal: section headings + card columns fade up, staggered per row
    window.__revealInit = true; // tells head.ejs's safety timeout we took over
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // the admin screens share the public footer (so .site-footer is there) but must never be
    // animated: their detail pages put a whole record into one tall column, and on a phone such a
    // column can never reach the intersection threshold - it stayed hidden (or flashed and vanished)
    const isAdmin = /^\/admin(\/|$)/.test(window.location.pathname);
    if (reduced || isAdmin || !("IntersectionObserver" in window)) {
      document.documentElement.classList.remove("reveal-ready");
      return;
    }

    const targets = new Set();
    document.querySelectorAll("main > section > .container > .d-flex.align-items-end, main > section > .container > .section-eyebrow, main > section > .container > h2")
      .forEach((el) => targets.add(el));
    document.querySelectorAll("main .row.g-4 > [class*='col-'], main .row.g-5 > [class*='col-']")
      .forEach((el) => {
        // do not animate rows nested in forms / tables / admin-like widgets
        if (el.closest("form, table, .modal, .accordion")) return;
        targets.add(el);
      });
    document.querySelectorAll("main > section.container > .section-eyebrow, main > section.container > h2")
      .forEach((el) => targets.add(el));

    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -6% 0px" });

    targets.forEach((el) => {
      // an element taller than ~1.2 screens can never be 8% visible at once (narrow phone + long
      // content), so it would stay at opacity 0 forever - show those straight away
      if (el.getBoundingClientRect().height > window.innerHeight * 1.2) return;
      // stagger by position within the row (max 5 steps so long grids don't lag)
      const siblings = el.parentElement ? Array.from(el.parentElement.children) : [];
      const idx = Math.max(0, siblings.indexOf(el));
      el.style.setProperty("--reveal-i", String(idx % 5));
      el.setAttribute("data-reveal", "");
      io.observe(el);
    });
  })();

  // cookie consent banner (see includes/components/cookie-consent.ejs) - shown
  // once until the visitor makes a choice, stored client-side since it's purely
  // a UI preference with no server-side logic depending on it today. Exposed as
  // window.hasNonEssentialCookieConsent() for any future tracking script to
  // check before loading itself.
  (function initCookieConsent() {
    const CONSENT_COOKIE_NAME = "cookieConsent";
    const CONSENT_COOKIE_MAX_AGE_DAYS = 365;

    function getCookie(name) {
      const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
      return match ? decodeURIComponent(match[1]) : null;
    }

    function setCookie(name, value, days) {
      const maxAge = days * 24 * 60 * 60;
      document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
    }

    window.hasNonEssentialCookieConsent = () => getCookie(CONSENT_COOKIE_NAME) === "accepted";

    const banner = document.querySelector("[data-cookie-consent-banner]");
    if (!banner) return;

    if (getCookie(CONSENT_COOKIE_NAME)) return; // already chosen, stay hidden
    banner.classList.remove("d-none");

    banner.querySelector("[data-cookie-consent-accept]")?.addEventListener("click", () => {
      setCookie(CONSENT_COOKIE_NAME, "accepted", CONSENT_COOKIE_MAX_AGE_DAYS);
      banner.classList.add("d-none");
    });

    banner.querySelector("[data-cookie-consent-decline]")?.addEventListener("click", () => {
      setCookie(CONSENT_COOKIE_NAME, "declined", CONSENT_COOKIE_MAX_AGE_DAYS);
      banner.classList.add("d-none");
    });
  })();

  // copy-to-clipboard for referral links (see views/partner/dashboard.ejs and
  // views/partner/catalog.ejs) - one handler covers every copy button on either
  // page, scoped via the input sitting in the same .input-group
  document.querySelectorAll("[data-copy-link-btn]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const input = btn.closest(".input-group")?.querySelector("[data-referral-link-input]");
      if (!input) return;

      const original = btn.textContent;
      const showFeedback = (text, revertMs = 1500) => {
        btn.textContent = text;
        setTimeout(() => { btn.textContent = original; }, revertMs);
      };

      // navigator.clipboard requires a secure context (HTTPS or localhost) - it's
      // undefined (or writeText throws) over plain HTTP on a non-localhost host,
      // which silently did nothing before instead of falling back or showing an
      // error, making the button look completely broken with zero feedback
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(input.value);
          showFeedback("Kopirano!");
          return;
        } catch {
          // fall through to the legacy approach below
        }
      }

      try {
        input.removeAttribute("readonly");
        input.select();
        input.setSelectionRange(0, input.value.length);
        const copied = document.execCommand("copy");
        input.setAttribute("readonly", "");
        if (copied) {
          showFeedback("Kopirano!");
        } else {
          throw new Error("execCommand copy failed");
        }
      } catch {
        // both approaches failed - the link is still selected in the input, so
        // the user can copy it manually with Ctrl+C instead of nothing happening
        showFeedback("Označeno - kopirajte sa Ctrl+C", 3000);
      }
    });
  });

  // coupon apply/remove widget (see includes/components/coupon-field.ejs) - one
  // generic handler covers both the booking contact step and checkout, since the
  // actual validation differs server-side but the UI interaction is identical
  // Anoniman posetilac nema token u stranici (server ga ne pravi dok ne zatreba) - traži se sa /csrf-token
  // jednom, pa se pamti. Prijavljeni korisnici ga već imaju u meta tagu.
  let csrfPromise = null;
  const getCsrfToken = () => {
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta && meta.content) return Promise.resolve(meta.content);
    if (!csrfPromise) {
      csrfPromise = fetch("/csrf-token", { credentials: "same-origin", headers: { Accept: "application/json" } })
        .then((r) => r.json())
        .then((j) => {
          const token = (j && j.token) || "";
          if (token && meta) meta.content = token;
          return token;
        })
        .catch(() => {
          csrfPromise = null;
          return "";
        });
    }
    return csrfPromise;
  };

  // forme sa praznim CSRFToken poljem (npr. newsletter u podnožju): token se dovuče pri slanju
  document.addEventListener(
    "submit",
    (event) => {
      const form = event.target;
      const input = form && form.querySelector ? form.querySelector('input[name="CSRFToken"]') : null;
      if (!input || input.value || form.dataset.csrfFetching) return;
      event.preventDefault();
      getCsrfToken().then((token) => {
        input.value = token;
        form.dataset.csrfFetching = "1";
        HTMLFormElement.prototype.submit.call(form);
      });
    },
    true
  );

  document.querySelectorAll("[data-coupon-widget]").forEach((widget) => {
    const context = widget.dataset.couponContext;
    const input = widget.querySelector("[data-coupon-input]");
    const applyBtn = widget.querySelector("[data-coupon-apply-btn]");
    const removeBtn = widget.querySelector("[data-coupon-remove-btn]");
    const inputGroup = widget.querySelector("[data-coupon-input-group]");
    const appliedBadge = widget.querySelector("[data-coupon-applied-badge]");
    const appliedCode = widget.querySelector("[data-coupon-applied-code]");
    const appliedDiscount = widget.querySelector("[data-coupon-applied-discount]");
    const errorEl = widget.querySelector("[data-coupon-error]");
    if (!input || !applyBtn) return;

    function showApplied(code, discountAmount) {
      appliedCode.textContent = code;
      appliedDiscount.textContent = discountAmount;
      appliedBadge.classList.remove("d-none");
      inputGroup.classList.add("d-none");
      errorEl.classList.add("d-none");
      updateOrderSummary(code, discountAmount);
      updateBookingSummary(code, discountAmount);
    }

    function showRemoved() {
      appliedBadge.classList.add("d-none");
      inputGroup.classList.remove("d-none");
      input.value = "";
      updateOrderSummary(null, 0);
      updateBookingSummary(null, 0);
    }

    // Same idea for the booking flow's "Pregled termina" card (booking/contact-step.ejs):
    // a coupon used to show only its badge while the price stayed at the full amount.
    // Every lookup is guarded, so this is a no-op on the shop checkout page.
    function updateBookingSummary(code, discountAmount) {
      const subtotalEl = document.querySelector("[data-booking-subtotal-value]");
      const totalEl = document.querySelector("[data-booking-total]");
      if (!subtotalEl || !totalEl) return;

      const subtotal = Number(subtotalEl.dataset.bookingSubtotalValue) || 0;
      const discount = Number(discountAmount) || 0;
      const symbol = totalEl.dataset.currencySymbol || "";

      document.querySelectorAll("[data-booking-discount-row], [data-booking-total-row]").forEach((el) => el.classList.toggle("d-none", discount <= 0));
      const codeEl = document.querySelector("[data-booking-discount-code]");
      if (codeEl) codeEl.textContent = code || "";
      const valueEl = document.querySelector("dd[data-booking-discount-value]");
      if (valueEl) {
        valueEl.dataset.bookingDiscountValue = String(discount);
        valueEl.textContent = `-${discount} ${symbol}`.trim();
      }
      totalEl.textContent = `${Math.max(0, subtotal - discount)} ${symbol}`.trim();
    }

    // Reflects a coupon's discount in the "Vaša porudžbina" summary card on
    // checkout.ejs (shop/checkout.ejs) - the coupon widget itself only ever
    // showed its own small "primenjen" badge with the discount amount, never
    // touched the actual order total the customer is looking at as "what will I
    // pay". Not present on the booking-context version of this widget (no
    // matching card there), so every lookup here is optional-chained/guarded -
    // this simply does nothing on pages that don't have that card at all.
    function updateOrderSummary(code, discountAmount) {
      const discountRow = document.querySelector("[data-order-discount-row]");
      const discountCodeEl = document.querySelector("[data-order-discount-code]");
      const discountValueEl = document.querySelector("[data-order-discount-value]");
      const subtotalEl = document.querySelector("[data-order-subtotal-value]");
      const shippingEl = document.querySelector("[data-order-shipping-value]");
      const totalEls = document.querySelectorAll("[data-order-total]"); // summary card + above the button on a phone
      if (!totalEls.length || !subtotalEl) return;

      const subtotal = Number(subtotalEl.dataset.orderSubtotalValue) || 0;
      const shipping = shippingEl ? Number(shippingEl.dataset.orderShippingValue) || 0 : 0;
      const discount = Number(discountAmount) || 0;

      if (discountRow) discountRow.classList.toggle("d-none", discount <= 0);
      if (discountCodeEl) discountCodeEl.textContent = code || "";
      if (discountValueEl) {
        discountValueEl.dataset.orderDiscountValue = String(discount);
        discountValueEl.textContent = `-${discount} ${discountValueEl.dataset.currencySymbol || ""}`.trim();
      }
      totalEls.forEach((totalEl) => {
        totalEl.textContent = `${subtotal - discount + shipping} ${totalEl.dataset.currencySymbol || ""}`.trim();
      });
    }

    function showError(message) {
      errorEl.textContent = message || "Kupon nije važeći.";
      errorEl.classList.remove("d-none");
    }

    applyBtn.addEventListener("click", async () => {
      const code = input.value.trim();
      if (!code) return;

      const payload = { code, context };
      if (context === "booking") {
        payload.serviceId = widget.dataset.couponServiceId;
        payload.appointmentValue = widget.dataset.couponAppointmentValue;
      } else {
        payload.productIds = (widget.dataset.couponProductIds || "").split(",").filter(Boolean);
        payload.orderValue = widget.dataset.couponOrderValue;
      }

      applyBtn.disabled = true;
      try {
        const csrfToken = await getCsrfToken();
        const res = await fetch("/kupon/primeni", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (json.success) {
          showApplied(json.code, json.discountAmount);
        } else {
          showError(json.error?.message || "Kupon nije važeći.");
        }
      } catch {
        showError("Greška - pokušajte ponovo.");
      } finally {
        applyBtn.disabled = false;
      }
    });

    removeBtn?.addEventListener("click", async () => {
      removeBtn.disabled = true;
      try {
        await fetch("/kupon/ukloni", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": await getCsrfToken() } });
      } catch {
        // removing is best-effort client-side regardless - the widget resets either way
      } finally {
        showRemoved();
        removeBtn.disabled = false;
      }
    });
  });

  // multi-phase form progress bar (see admin/_form.ejs) - the width has to be
  // applied via JS because Bootstrap's .progress-bar has no width without it
  document.querySelectorAll("[data-progress-bar]").forEach((bar) => {
    const wrapper = bar.closest("[data-progress]");
    if (!wrapper) return;
    const percent = parseFloat(wrapper.dataset.progress);
    if (!isNaN(percent)) bar.style.width = `${percent}%`;
  });

  // lightbox - click any .img-clickable[data-full-src] to view it full-size in the
  // shared #imageLightboxModal (see includes/footer.ejs). Everything viewable on the
  // page forms one gallery, in DOM order: the pictures and then the videos of
  // media-viewer.ejs, followed by the photos inside the description - so prev/next,
  // swipe and the arrow keys walk through all of them.
  if (typeof bootstrap !== "undefined") {
    const lightboxEl = document.getElementById("imageLightboxModal");
    if (lightboxEl) {
      const img = document.getElementById("imageLightboxImg");
      const video = document.getElementById("imageLightboxVideo");
      const embed = document.getElementById("imageLightboxEmbed");
      const frame = embed.querySelector("iframe");
      const caption = document.getElementById("imageLightboxCaption");
      const counter = document.getElementById("imageLightboxCounter");
      const prevBtn = document.getElementById("lightboxPrevBtn");
      const nextBtn = document.getElementById("lightboxNextBtn");
      let galleryItems = [];
      let currentIndex = 0;

      // stops playback and drops the source, so nothing keeps playing or loading
      function clearPlayers() {
        video.pause();
        video.removeAttribute("src");
        video.load();
        frame.removeAttribute("src");
      }

      function showItemAt(index) {
        if (galleryItems.length === 0) return;
        // wraps around both ends - a gallery of N items cycling continuously
        // reads more naturally than disabled buttons at the first/last one
        currentIndex = (index + galleryItems.length) % galleryItems.length;
        const item = galleryItems[currentIndex];
        const videoSrc = item.dataset.lightboxVideo;
        const embedSrc = item.dataset.lightboxEmbed;

        clearPlayers();
        img.classList.toggle("d-none", Boolean(videoSrc || embedSrc));
        video.classList.toggle("d-none", !videoSrc);
        embed.classList.toggle("d-none", !embedSrc);

        const altText = item.dataset.fullAlt || item.alt || "";
        if (videoSrc) {
          // #t=0.1 shows the clip's own first frame before it is played
          video.src = `${videoSrc}#t=0.1`;
          video.setAttribute("aria-label", altText);
        } else if (embedSrc) {
          frame.src = embedSrc;
        } else {
          img.src = item.dataset.fullSrc || item.src || "";
          img.alt = altText;
        }

        caption.textContent = altText;
        caption.classList.toggle("d-none", !altText);
        const showNav = galleryItems.length > 1;
        counter.textContent = showNav ? `${currentIndex + 1} / ${galleryItems.length}` : "";
        prevBtn.classList.toggle("d-none", !showNav);
        nextBtn.classList.toggle("d-none", !showNav);
      }

      lightboxEl.addEventListener("show.bs.modal", (event) => {
        const trigger = event.relatedTarget;
        if (!trigger) return;
        // a video already playing on the page must not play on under the overlay
        document.querySelectorAll("video").forEach((el) => { if (el !== video) el.pause(); });
        galleryItems = Array.from(
          document.querySelectorAll(".img-clickable[data-full-src], [data-lightbox-video], [data-lightbox-embed]")
        );
        const clickedIndex = galleryItems.indexOf(trigger);
        showItemAt(clickedIndex >= 0 ? clickedIndex : 0);
      });
      lightboxEl.addEventListener("hidden.bs.modal", clearPlayers);

      prevBtn.addEventListener("click", () => showItemAt(currentIndex - 1));
      nextBtn.addEventListener("click", () => showItemAt(currentIndex + 1));

      // swipe left/right on touch screens
      let touchX = null;
      lightboxEl.addEventListener("touchstart", (event) => {
        // dragging along a video's lower edge is seeking, not swiping
        const onControls = event.target === video &&
          event.touches[0].clientY > video.getBoundingClientRect().bottom - 80;
        touchX = event.touches.length === 1 && !onControls ? event.touches[0].clientX : null;
      }, { passive: true });
      lightboxEl.addEventListener("touchend", (event) => {
        if (touchX === null || galleryItems.length < 2) return;
        const delta = event.changedTouches[0].clientX - touchX;
        touchX = null;
        if (Math.abs(delta) > 50) showItemAt(currentIndex + (delta < 0 ? 1 : -1));
      }, { passive: true });

      // only listens while the lightbox is actually open, so the arrow keys
      // don't hijack normal page scrolling/navigation the rest of the time
      lightboxEl.addEventListener("keydown", (event) => {
        // inside the player the arrows seek
        if (event.target === video) return;
        if (event.key === "ArrowLeft") showItemAt(currentIndex - 1);
        else if (event.key === "ArrowRight") showItemAt(currentIndex + 1);
      });
    }
  }

  // package tier toggle (see includes/components/card-package-group.ejs on
  // /paketi) - each tier "pill" is a real link to that tier's own package
  // detail page, so this is pure progressive enhancement: with JS disabled,
  // clicking a pill still navigates and works; with JS enabled, it swaps the
  // card's price/badge/savings/CTA in place instead of navigating away.
  document.querySelectorAll("[data-package-group]").forEach((card) => {
    const priceEl = card.querySelector("[data-tier-price-target]");
    const oldPriceEl = card.querySelector("[data-tier-old-price-target]");
    const priceEurEl = card.querySelector("[data-tier-price-eur-target]");
    const savingsEl = card.querySelector("[data-tier-savings-target]");
    const badgeEl = card.querySelector("[data-tier-badge-target]");
    const descEl = card.querySelector("[data-tier-desc-target]");
    const ctaEl = card.querySelector("[data-tier-cta-target]");
    // the whole-card stretched-link (see card-package-group.ejs) has to follow
    // whichever tier is currently selected, same as the CTA button already
    // does - otherwise clicking the card body after switching to "10 seansi"
    // would still navigate to the "5 seansi" page the card started on.
    const linkEl = card.querySelector("[data-tier-link-target]");
    const buttons = card.querySelectorAll("[data-tier-button]");

    buttons.forEach((button) => {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        buttons.forEach((b) => b.classList.remove("active"));
        button.classList.add("active");

        if (priceEl) priceEl.textContent = button.dataset.tierPrice || "";
        if (oldPriceEl) oldPriceEl.textContent = button.dataset.tierOldPrice || "";
        if (priceEurEl) priceEurEl.textContent = button.dataset.tierPriceEur || "";
        if (savingsEl) savingsEl.textContent = button.dataset.tierSavings || "";
        if (descEl) descEl.textContent = button.dataset.tierDesc || "";
        if (ctaEl) ctaEl.setAttribute("href", button.dataset.tierHref || "#");
        if (linkEl) linkEl.setAttribute("href", button.dataset.tierHref || "#");

        if (badgeEl) {
          badgeEl.textContent = button.dataset.tierBadge || "";
          badgeEl.classList.remove("text-bg-warning", "text-bg-secondary");
          badgeEl.classList.add(button.dataset.tierBadgeClass || "text-bg-secondary");
        }
      });
    });
  });

  // ---- zamena za inline rukovaoce događaja u šablonima (CSP bez 'unsafe-inline') ----

  // <select|input data-auto-submit>: promena vrednosti odmah šalje formu (filteri, sortiranje, količina)
  document.addEventListener("change", (event) => {
    const el = event.target;
    if (el instanceof HTMLElement && el.hasAttribute("data-auto-submit") && el.form) el.form.submit();
  });

  // <input type="checkbox" data-hide-when-checked="#id">: kad je štriklirano, cilj dobija d-none
  document.addEventListener("change", (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement) || !el.hasAttribute("data-hide-when-checked")) return;
    const target = document.querySelector(el.getAttribute("data-hide-when-checked"));
    if (target) target.classList.toggle("d-none", el.checked);
  });

  // sačuvana adresa na naplati: izbor opcije popunjava polja adrese
  const savedAddress = document.getElementById("checkout-saved-address");
  if (savedAddress) {
    const fill = { "addr-city": "city", "addr-postalCode": "postalCode", "addr-street": "street", "addr-number": "number" };
    savedAddress.addEventListener("change", () => {
      const opt = savedAddress.options[savedAddress.selectedIndex];
      Object.entries(fill).forEach(([id, key]) => {
        const input = document.getElementById(id);
        if (input) input.value = (opt && opt.dataset[key]) || "";
      });
    });
  }

  // [data-select-on-click]: klik označava ceo tekst polja; [data-copy-target="id"]: kopira vrednost tog polja
  document.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element)) return;

    const selectable = event.target.closest("[data-select-on-click]");
    if (selectable && typeof selectable.select === "function") selectable.select();

    const copyBtn = event.target.closest("[data-copy-target]");
    if (!copyBtn) return;
    const source = document.getElementById(copyBtn.getAttribute("data-copy-target"));
    if (!source) return;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(source.value);
        return;
      } catch (err) {
        // padamo na staru metodu ispod
      }
    }
    source.select();
    document.execCommand("copy");
  });

  // [data-password-rules data-password-rules-for="ime-polja"]: lista uslova za lozinku koja se označava dok
  // korisnik kuca. Ista pravila kao utils/password-policy.util.js (server je i dalje jedini sudija).
  document.querySelectorAll("[data-password-rules]").forEach((list) => {
    const form = list.closest("form");
    const input = form && form.querySelector(`input[name="${list.getAttribute("data-password-rules-for")}"]`);
    if (!input) return;
    const minLength = parseInt(input.getAttribute("minlength"), 10) || 10;
    const checks = {
      length: (v) => v.length >= minLength,
      lower: (v) => /\p{Ll}/u.test(v),
      upper: (v) => /\p{Lu}/u.test(v),
      digit: (v) => /\p{Nd}/u.test(v),
    };
    const update = () => {
      list.querySelectorAll("[data-rule]").forEach((item) => {
        const ok = checks[item.getAttribute("data-rule")]?.(input.value) ?? false;
        item.classList.toggle("text-success", ok);
        const mark = item.querySelector(".password-rule-mark");
        if (mark) mark.textContent = ok ? "✓" : "•";
      });
    };
    input.addEventListener("input", update);
    update();
  });

  // [data-width="NN"]: širina trake napretka (0-100); style atribut u šablonu bi bio blokiran
  document.querySelectorAll("[data-width]").forEach((el) => {
    const pct = Math.max(0, Math.min(100, parseFloat(el.getAttribute("data-width")) || 0));
    el.style.width = pct + "%";
  });

  // [data-pinned-limit="N"]: najviše N štriklirana polja u grupi (isti limit se proverava i na serveru)
  document.querySelectorAll("[data-pinned-limit]").forEach((box) => {
    const limit = parseInt(box.getAttribute("data-pinned-limit"), 10);
    const boxes = box.querySelectorAll("input[type=checkbox]");
    const sync = () => {
      const checked = box.querySelectorAll("input:checked").length;
      boxes.forEach((b) => { if (!b.checked) b.disabled = checked >= limit; });
    };
    boxes.forEach((b) => b.addEventListener("change", sync));
    sync();
  });

  const modalEl = document.getElementById("confirmActionModal");
  if (!modalEl || typeof bootstrap === "undefined") return;

  const modal = new bootstrap.Modal(modalEl);
  const messageEl = document.getElementById("confirmActionMessage");
  const confirmBtn = document.getElementById("confirmActionButton");
  let pendingForm = null;

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    const message = form.dataset.confirm;
    if (!message) return;
    if (form.dataset.confirmed === "true") return;

    event.preventDefault();
    pendingForm = form;
    messageEl.textContent = message;
    modal.show();
  });

  confirmBtn.addEventListener("click", () => {
    modal.hide();
    if (!pendingForm) return;

    pendingForm.dataset.confirmed = "true";
    if (typeof pendingForm.requestSubmit === "function") {
      pendingForm.requestSubmit();
    } else {
      pendingForm.submit();
    }
    pendingForm = null;
  });

  modalEl.addEventListener("hidden.bs.modal", () => {
    pendingForm = null;
  });
});