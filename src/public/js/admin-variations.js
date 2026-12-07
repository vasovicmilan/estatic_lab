// Admin product form: variation editor driven by the product kind.
// The whole list is submitted as JSON in the hidden "variations" input (same contract as the generic
// repeater). Switching the kind only changes which fields are shown - values are never thrown away.
(function () {
  const TEXT_KEYS = ["size", "color", "colorHex", "material", "label", "sku"];
  const NULLABLE_KEYS = ["price", "compareAtPrice", "priceEur", "compareAtPriceEur", "stock"];
  const DEFAULTED_KEYS = ["lowStockThreshold", "order"]; // left out when empty so the schema default applies

  const has = (value) => value !== undefined && value !== null && value !== "";
  const toBool = (value, fallback) => (has(value) ? value === true || value === "true" || value === "on" || value === "1" : fallback);

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    });
    [].concat(children).forEach((child) => child && node.appendChild(child));
    return node;
  }

  // Boja se postavlja preko CSSOM-a (node.style.x), a ne kao inline atribut: CSP bez
  // 'unsafe-inline' blokira atribut, ali ne i izmenu stila iz skripte.
  function colorDot(hex) {
    const dot = el("i", { class: "ve-dot" });
    dot.style.background = hex;
    return dot;
  }

  function field(labelText, control, extraClass) {
    return el("label", { class: `ve-field ${extraClass || ""}` }, [el("span", { text: labelText }), control]);
  }

  function input(value, { type = "text", onInput, ...attrs } = {}) {
    const node = el("input", { type, class: "form-control form-control-sm", ...attrs });
    node.value = has(value) ? value : "";
    if (onInput) node.addEventListener("input", () => onInput(node.value));
    return node;
  }

  function number(value, onInput, attrs = {}) {
    return input(value, { type: "number", min: "0", step: "0.01", inputmode: "decimal", onInput: (v) => onInput(v === "" ? null : Number(v)), ...attrs });
  }

  function init(root) {
    const config = JSON.parse(root.dataset.config);
    const hidden = root.querySelector("[data-variations-input]");
    const body = root.querySelector("[data-ve-body]");
    const form = root.closest("form");

    let initial = [];
    try { initial = JSON.parse(hidden.value || "[]"); } catch { initial = []; }
    const rows = initial.map((v) => ({ ...v, isActive: toBool(v.isActive, true), isBest: toBool(v.isBest, false) }));
    const open = new Set(); // rows with the "more" panel expanded

    // generator selections
    const colors = [];
    rows.forEach((r) => {
      if (r.color && !colors.some((c) => c.name === r.color)) colors.push({ name: r.color, hex: r.colorHex || "" });
    });
    const sizes = new Set(rows.map((r) => r.size).filter(Boolean));
    const defaults = { price: rows[0]?.price ?? null, stock: null };

    const kindValue = () => root.querySelector('input[name="productKind"]:checked')?.value || config.defaultKind;
    const kind = () => config.kinds.find((k) => k.value === kindValue()) || config.kinds[0];
    const anyRow = (key) => rows.some((r) => has(r[key]));

    function sync() {
      const value = rows.map((row) => {
        const out = { isActive: !!row.isActive, isBest: !!row.isBest };
        if (row._id) out._id = row._id;
        TEXT_KEYS.forEach((key) => { out[key] = row[key] ?? ""; });
        if (!out.sku) out.sku = null;
        NULLABLE_KEYS.forEach((key) => { out[key] = has(row[key]) ? row[key] : null; });
        DEFAULTED_KEYS.forEach((key) => { if (has(row[key])) out[key] = row[key]; });
        config.measurements.forEach((m) => { out[m.name] = has(row[m.name]) ? row[m.name] : null; });
        return out;
      });
      hidden.value = JSON.stringify(value);
    }

    function newRow(extra = {}) {
      return { isActive: true, isBest: false, price: defaults.price, stock: defaults.stock ?? 0, ...extra };
    }

    // ---- generator (kinds with sizes and/or colors) ----
    function generate() {
      const k = kind();
      const colorList = k.color && colors.length ? colors : [{ name: "", hex: "" }];
      const sizeList = k.size && sizes.size ? [...sizes].sort((a, b) => rank(a) - rank(b)) : [""];
      if (!colors.length && !sizes.size) return notice("Dodajte bar jednu boju ili izaberite veličinu.");
      const material = rows.find((r) => r.material)?.material || "";
      let added = 0;
      colorList.forEach((color) => {
        sizeList.forEach((size) => {
          if (rows.some((r) => (r.color || "") === color.name && (r.size || "") === size)) return;
          const sameSize = size ? rows.find((r) => r.size === size) : null;
          const row = newRow({ color: color.name, colorHex: color.hex || "", size, material });
          if (sameSize) config.measurements.forEach((m) => { row[m.name] = sameSize[m.name]; });
          rows.push(row);
          added += 1;
        });
      });
      render();
      notice(added ? `Dodato varijanti: ${added}.` : "Sve izabrane kombinacije već postoje.");
    }

    function rank(size) {
      const index = config.sizeOrder.indexOf(size);
      return index === -1 ? config.sizeOrder.length : index;
    }

    let noticeText = "";
    function notice(text) {
      noticeText = text;
      const node = body.querySelector("[data-ve-notice]");
      if (node) node.textContent = text;
    }

    function generatorBlock(k) {
      const block = el("div", { class: "ve-block" }, [el("h3", { class: "ve-title", text: "Napravite kombinacije" })]);

      if (k.color) {
        const chips = el("div", { class: "ve-chips" }, colors.map((color, index) => el("span", { class: "ve-chip is-on" }, [
          color.hex ? colorDot(color.hex) : null,
          el("span", { text: color.name }),
          el("button", { type: "button", class: "btn-close", "aria-label": `Ukloni boju ${color.name} iz generatora`, onclick: () => { colors.splice(index, 1); render(); } }),
        ])));
        let hexTouched = false;
        const name = input("", { placeholder: "npr. Crna", "aria-label": "Naziv boje", "data-ve-color-name": true });
        const picker = el("input", { type: "color", class: "form-control form-control-color form-control-sm", value: "#000000", "aria-label": "Nijansa boje (opciono)", title: "Nijansa (opciono)", oninput: () => { hexTouched = true; } });
        const add = () => {
          const value = name.value.trim();
          if (!value || colors.some((c) => c.name.toLowerCase() === value.toLowerCase())) return;
          colors.push({ name: value, hex: hexTouched ? picker.value : "" });
          render();
          body.querySelector("[data-ve-color-name]")?.focus();
        };
        name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
        block.appendChild(el("div", { class: "ve-label", text: "Boje" }));
        if (colors.length) block.appendChild(chips);
        block.appendChild(el("div", { class: "ve-inline" }, [name, picker, el("button", { type: "button", class: "btn btn-sm btn-outline-primary", text: "Dodaj boju", onclick: add })]));
      }

      if (k.size) {
        const all = [...new Set([...(k.sizes || []), ...sizes])];
        const chips = el("div", { class: "ve-chips" }, all.map((size) => el("button", {
          type: "button",
          class: `ve-chip ${sizes.has(size) ? "is-on" : ""}`,
          "aria-pressed": String(sizes.has(size)),
          text: size,
          onclick: (e) => {
            if (sizes.has(size)) sizes.delete(size); else sizes.add(size);
            e.currentTarget.classList.toggle("is-on");
            e.currentTarget.setAttribute("aria-pressed", String(sizes.has(size)));
          },
        })));
        const custom = input("", { placeholder: "druga veličina", "aria-label": "Druga veličina" });
        const addSize = () => {
          const value = custom.value.trim();
          if (!value) return;
          sizes.add(value);
          render();
        };
        custom.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addSize(); } });
        block.appendChild(el("div", { class: "ve-label", text: "Veličine" }));
        block.appendChild(chips);
        block.appendChild(el("div", { class: "ve-inline ve-inline--short" }, [custom, el("button", { type: "button", class: "btn btn-sm btn-outline-secondary", text: "Dodaj veličinu", onclick: addSize })]));
      }

      block.appendChild(el("div", { class: "ve-grid mt-2" }, [
        field("Cena", number(defaults.price, (v) => { defaults.price = v; })),
        field("Zalihe po kombinaciji", number(defaults.stock, (v) => { defaults.stock = v; }, { step: "1" })),
        el("div", { class: "ve-field ve-field--button" }, [el("button", { type: "button", class: "btn btn-sm btn-primary w-100", text: "Napravi varijante", "data-ve-generate": true, onclick: generate })]),
      ]));
      return block;
    }

    // ---- one variation ----
    function morePanel(row, k, shown) {
      const panel = el("div", { class: "ve-grid ve-more" });
      const text = (key, label, attrs) => field(label, input(row[key], { ...attrs, onInput: (v) => { row[key] = v; sync(); } }));
      const num = (key, label, attrs) => field(label, number(row[key], (v) => { row[key] = v; sync(); }, attrs));

      panel.appendChild(num("compareAtPrice", "Stara cena (precrtana)"));
      panel.appendChild(text("sku", "Šifra varijante"));
      if (shown.color) panel.appendChild(text("colorHex", "Nijansa (#rrggbb)", { placeholder: "#000000" }));
      if (k.material || anyRow("material")) panel.appendChild(text("material", "Materijal"));
      if (!shown.name) panel.appendChild(text("label", "Naziv (bez veličine i boje)"));
      panel.appendChild(num("priceEur", "Cena u evrima (prikaz)"));
      panel.appendChild(num("compareAtPriceEur", "Stara cena u evrima"));
      panel.appendChild(num("lowStockThreshold", "Javi kad padne ispod", { step: "1", placeholder: "5" }));
      panel.appendChild(num("order", "Redosled prikaza", { step: "1", placeholder: "0" }));
      const best = el("input", { type: "checkbox", class: "form-check-input", onchange: (e) => { row.isBest = e.target.checked; sync(); } });
      best.checked = !!row.isBest;
      panel.appendChild(el("label", { class: "ve-check" }, [best, el("span", { text: "Istakni kao najbolju opciju" })]));
      return panel;
    }

    function rowNode(row, index, k, shown) {
      const cells = el("div", { class: "ve-grid" });
      if (shown.size) {
        const select = el("select", { class: "form-select form-select-sm" });
        const options = [...new Set(["", ...(k.sizes || config.sizeOrder), row.size || ""])];
        options.forEach((size) => select.appendChild(el("option", { value: size, text: size || "-" })));
        select.value = row.size || "";
        select.addEventListener("change", () => { row.size = select.value; if (row.size) sizes.add(row.size); sync(); renderMeasurements(); });
        cells.appendChild(field(k.value === "footwear" ? "Broj" : "Veličina", select));
      }
      if (shown.color) cells.appendChild(field("Boja", input(row.color, { onInput: (v) => { row.color = v; sync(); } })));
      if (shown.name) cells.appendChild(field("Naziv", input(row.label, { placeholder: "npr. 250 ml", onInput: (v) => { row.label = v; sync(); } }), "ve-field--wide"));
      cells.appendChild(field("Cena", number(row.price, (v) => { row.price = v; sync(); }, { "data-ve-price": true })));
      cells.appendChild(field("Zalihe", number(row.stock, (v) => { row.stock = v; sync(); }, { step: "1", "data-ve-stock": true })));

      const active = el("input", { type: "checkbox", class: "form-check-input", onchange: (e) => { row.isActive = e.target.checked; sync(); } });
      active.checked = !!row.isActive;
      const panel = morePanel(row, k, shown);
      panel.classList.toggle("d-none", !open.has(row));
      const actions = el("div", { class: "ve-actions" }, [
        el("label", { class: "ve-check" }, [active, el("span", { text: "Aktivna" })]),
        el("button", { type: "button", class: "btn btn-sm btn-link", text: "Više", "aria-expanded": String(open.has(row)), onclick: (e) => {
          if (open.has(row)) open.delete(row); else open.add(row);
          panel.classList.toggle("d-none", !open.has(row));
          e.currentTarget.setAttribute("aria-expanded", String(open.has(row)));
        } }),
        single(k) ? null : el("button", { type: "button", class: "btn btn-sm btn-outline-danger", "aria-label": "Ukloni varijantu", onclick: () => { rows.splice(index, 1); open.delete(row); render(); } }, el("i", { class: "bi bi-trash" })),
      ]);
      return el("div", { class: `ve-row ${row.isActive ? "" : "is-off"}`, "data-ve-row": true }, [cells, actions, panel]);
    }

    const single = (k) => !!k.single && rows.length <= 1;

    // ---- measurements: typed once per size, stored on every variation of that size ----
    function renderMeasurements() {
      const host = body.querySelector("[data-ve-measurements]");
      if (!host) return;
      host.textContent = "";
      const k = kind();
      const used = config.measurements.some((m) => anyRow(m.name));
      if ((!k.measurements && !used) || !rows.length) return;

      const groups = [...new Set(rows.map((r) => r.size || ""))].sort((a, b) => rank(a) - rank(b));
      const table = el("table", { class: "table table-sm align-middle mb-0 ve-measures" });
      table.appendChild(el("thead", {}, el("tr", {}, [el("th", { text: "Veličina" }), ...config.measurements.map((m) => el("th", { text: m.label }))])));
      const tbody = el("tbody");
      groups.forEach((size) => {
        const members = rows.filter((r) => (r.size || "") === size);
        tbody.appendChild(el("tr", {}, [
          el("th", { scope: "row", text: size || "Sve" }),
          ...config.measurements.map((m) => {
            const current = members.find((r) => has(r[m.name]))?.[m.name];
            return el("td", {}, number(current, (v) => { members.forEach((r) => { r[m.name] = v; }); sync(); }, { step: "0.5", "aria-label": `${m.label}, ${size || "sve"}` }));
          }),
        ]));
      });
      table.appendChild(tbody);
      host.appendChild(el("details", { class: "ve-block", open: used }, [
        el("summary", { class: "ve-title", text: "Mere po veličini (cm)" }),
        el("div", { class: "table-responsive mt-2" }, table),
      ]));
    }

    function render() {
      const k = kind();
      const shown = {
        size: !!k.size || anyRow("size"),
        color: !!k.color || anyRow("color"),
        name: !!k.name || (!k.size && !k.color && !k.single && anyRow("label")),
      };
      if (k.single && !rows.length) rows.push(newRow({ stock: null }));

      body.textContent = "";
      if (k.size || k.color) body.appendChild(generatorBlock(k));
      body.appendChild(el("div", { class: "form-text mb-2", "data-ve-notice": true, role: "status", text: noticeText }));

      if (k.single && rows.length > 1) {
        body.appendChild(el("div", { class: "alert alert-warning py-2 small", text: "Ovaj artikal već ima više varijanti. Obrišite višak ili izaberite drugu vrstu." }));
      }

      if (k.material) {
        const values = [...new Set(rows.map((r) => r.material || ""))];
        body.appendChild(field("Materijal (za sve varijante)", input(values.length === 1 ? values[0] : "", {
          placeholder: values.length > 1 ? "Različit po varijanti - upišite da ga izjednačite" : "npr. 90% poliamid, 10% elastin",
          onInput: (v) => { rows.forEach((r) => { r.material = v; }); sync(); },
          "data-ve-material": true,
        }), "mb-3"));
      }

      if (rows.length > 1) {
        const bulk = { price: null, stock: null };
        body.appendChild(el("div", { class: "ve-inline ve-bulk" }, [
          el("span", { class: "small text-muted", text: `${rows.length} varijanti. Za sve:` }),
          number(null, (v) => { bulk.price = v; }, { placeholder: "cena", "aria-label": "Cena za sve" }),
          number(null, (v) => { bulk.stock = v; }, { placeholder: "zalihe", step: "1", "aria-label": "Zalihe za sve" }),
          el("button", { type: "button", class: "btn btn-sm btn-outline-secondary", text: "Primeni", onclick: () => {
            rows.forEach((r) => {
              if (bulk.price !== null) r.price = bulk.price;
              if (bulk.stock !== null) r.stock = bulk.stock;
            });
            render();
          } }),
        ]));
      }

      rows.forEach((row, index) => body.appendChild(rowNode(row, index, k, shown)));
      if (!rows.length) body.appendChild(el("p", { class: "text-muted small", text: "Još nema varijanti." }));
      if (!single(k)) {
        body.appendChild(el("button", { type: "button", class: "btn btn-sm btn-outline-primary", "data-ve-add": true, text: k.size || k.color ? "Dodaj jednu ručno" : "Dodaj varijantu", onclick: () => { rows.push(newRow()); render(); } }));
      }
      body.appendChild(el("div", { class: "mt-3", "data-ve-measurements": true }));
      renderMeasurements();
      sync();
    }

    // switching to a kind drops only the untouched placeholder row that "single" added
    root.querySelectorAll('input[name="productKind"]').forEach((radio) => radio.addEventListener("change", () => {
      if (!kind().single && rows.length === 1 && !rows[0]._id && !has(rows[0].price) && !has(rows[0].stock)) rows.length = 0;
      noticeText = "";
      render();
      toggleDelivery();
    }));

    // Enter inside the editor must not submit the whole product form
    root.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault();
    });
    if (form) form.addEventListener("submit", sync);

    function toggleDelivery() {
      if (form && (kind().delivery || kind().name)) form.dispatchEvent(new CustomEvent("product:show-delivery"));
    }

    render();
    toggleDelivery();
  }

  // Delivery/availability fields most products never touch: folded away behind one button.
  function foldFields(form) {
    const folded = Array.from(form.querySelectorAll("[data-folded-field]"));
    if (!folded.length) return;
    const button = el("button", { type: "button", class: "btn btn-sm btn-link px-0", text: "Dostava i dostupnost (napredno)" });
    const holder = el("div", { class: "col-12" }, button);
    folded[0].before(holder);
    folded.forEach((node) => node.classList.add("d-none"));
    const show = () => {
      folded.forEach((node) => node.classList.remove("d-none"));
      holder.remove();
    };
    button.addEventListener("click", show);
    form.addEventListener("product:show-delivery", show);
  }

  document.querySelectorAll("form").forEach(foldFields);
  document.querySelectorAll("[data-variation-editor]").forEach(init);
})();
