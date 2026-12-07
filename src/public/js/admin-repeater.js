(function () {
  function buildRowInput(subfield, value) {
    const wrapper = document.createElement("div");
    // a field may set its own grid width (long forms like product variations need to wrap)
    wrapper.className = subfield.col || "col";

    let input;
    if (subfield.type === "hidden") {
      // round-trips a value the admin never sees or edits (e.g. an existing
      // subdocument's _id) - see readRow/sync below for why this exists:
      // without it, every save would silently hand Mongoose a brand new _id
      // for every row, orphaning anything elsewhere that stored the old one
      // (e.g. Package.items[].servicePackageId pointing at a Service's own
      // ServicePackageSchema variant _id).
      input = document.createElement("input");
      input.type = "hidden";
      input.value = value !== undefined && value !== null ? value : "";
      input.dataset.repeaterField = subfield.name;
      wrapper.style.display = "none";
      wrapper.appendChild(input);
      return wrapper;
    } else if (subfield.type === "select") {
      input = document.createElement("select");
      input.className = "form-select form-select-sm";
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = "Izaberite...";
      input.appendChild(blank);
      (subfield.options || []).forEach((opt) => {
        const o = document.createElement("option");
        o.value = opt.value;
        o.textContent = opt.label;
        // same "value !== undefined ? value : subfield.value" default
        // fallback every other field type below uses for a brand-new row -
        // without this, a new variant's "Aktivna"/"Najbolja opcija" select
        // would silently submit an empty string instead of a sensible
        // default (isActive: true, isBest: false), which Mongoose would then
        // fail to cast to a real Boolean.
        const effectiveValue = value !== undefined ? value : subfield.value;
        if (effectiveValue !== undefined && String(effectiveValue) === String(opt.value)) o.selected = true;
        input.appendChild(o);
      });
    } else if (subfield.type === "textarea") {
      input = document.createElement("textarea");
      input.className = "form-control form-control-sm";
      input.value = value ?? "";
    } else if (subfield.type === "checkbox") {
      // rendered as a plain Bootstrap checkbox, not the label/input stacking
      // every other field type uses below - a checkbox's own label sits
      // beside it, not above it
      input = document.createElement("input");
      input.type = "checkbox";
      // same "value !== undefined ? value : subfield.value" fallback the
      // number branch below uses for a brand-new row with no rowData yet -
      // here that means a newly-added variant defaults to isActive:true
      // (subfield.value) rather than landing unchecked
      input.checked = value !== undefined ? !!value : !!subfield.value;
      input.dataset.repeaterField = subfield.name;
      if (subfield.placeholder) input.placeholder = subfield.placeholder;

      const checkWrapper = document.createElement("div");
      checkWrapper.className = "form-check";
      input.className = "form-check-input";
      input.id = `${subfield.name}-${Math.random().toString(36).slice(2, 8)}`;
      const checkLabel = document.createElement("label");
      checkLabel.className = "form-check-label small";
      checkLabel.htmlFor = input.id;
      checkLabel.textContent = subfield.label || subfield.name;
      checkWrapper.appendChild(input);
      checkWrapper.appendChild(checkLabel);
      wrapper.appendChild(checkWrapper);
      return wrapper;
    } else {
      input = document.createElement("input");
      input.type = subfield.type || "text";
      input.className = "form-control form-control-sm";
      if (subfield.min !== undefined) input.min = subfield.min;
      if (subfield.step !== undefined) input.step = subfield.step;
      input.value = value !== undefined ? value : (subfield.type === "number" ? (subfield.value ?? "") : "");
    }
    input.dataset.repeaterField = subfield.name;
    if (subfield.required) input.required = true;
    if (subfield.placeholder) input.placeholder = subfield.placeholder;

    const label = document.createElement("label");
    label.className = "form-label small mb-1";
    label.textContent = subfield.label || subfield.name;

    wrapper.appendChild(label);
    wrapper.appendChild(input);
    return wrapper;
  }

  function buildRow(schema, rowData) {
    const row = document.createElement("div");
    row.className = "row g-2 align-items-end border-bottom pb-2 mb-2";
    row.dataset.repeaterRow = "";

    schema.forEach((subfield) => row.appendChild(buildRowInput(subfield, rowData ? rowData[subfield.name] : undefined)));

    const removeCol = document.createElement("div");
    removeCol.className = "col-auto";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-sm btn-outline-danger";
    removeBtn.setAttribute("aria-label", "Ukloni stavku");
    removeBtn.dataset.repeaterRemove = "";
    removeBtn.innerHTML = '<i class="bi bi-trash"></i>';
    removeCol.appendChild(removeBtn);
    row.appendChild(removeCol);

    return row;
  }

  function readRow(row, schema) {
    const obj = {};
    schema.forEach((subfield) => {
      const input = row.querySelector(`[data-repeater-field="${subfield.name}"]`);
      if (!input) return;
      if (subfield.type === "checkbox") {
        obj[subfield.name] = input.checked;
      } else {
        obj[subfield.name] = subfield.type === "number" ? (input.value === "" ? null : Number(input.value)) : input.value;
      }
    });
    return obj;
  }

  function sync(container) {
    const name = container.dataset.repeater;
    const schema = JSON.parse(container.dataset.repeaterSchema || "[]");
    const rowsContainer = container.querySelector("[data-repeater-rows]");
    const rows = Array.from(rowsContainer.querySelectorAll("[data-repeater-row]"));
    const value = rows.map((row) => readRow(row, schema));

    const hiddenInput = container.parentElement.querySelector(`[data-repeater-input="${name}"]`);
    if (hiddenInput) hiddenInput.value = JSON.stringify(value);

    const emptyNotice = container.querySelector("[data-repeater-empty]");
    if (emptyNotice) emptyNotice.classList.toggle("d-none", rows.length > 0);
  }

  function init(container) {
    const schema = JSON.parse(container.dataset.repeaterSchema || "[]");
    let initialValue = [];
    try {
      initialValue = JSON.parse(container.dataset.repeaterValue || "[]");
    } catch {
      initialValue = [];
    }

    const rowsContainer = container.querySelector("[data-repeater-rows]");
    initialValue.forEach((rowData) => rowsContainer.appendChild(buildRow(schema, rowData)));

    // dugačke liste (npr. 15+ FAQ pitanja): dugačka polja se skupe na jedan red i otvore tek na klik u njih,
    // pa lista ne zauzima desetine hiljada piksela. "Skupi / Raširi" menja prikaz svih odjednom.
    if (initialValue.length > 4 && schema.some((f) => f.type === "textarea")) {
      rowsContainer.classList.add("repeater-compact");
      const bar = document.createElement("div");
      bar.className = "d-flex justify-content-end mb-2";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "btn btn-sm btn-outline-secondary";
      toggle.textContent = "Raširi sva polja";
      toggle.addEventListener("click", () => {
        const compact = rowsContainer.classList.toggle("repeater-compact");
        toggle.textContent = compact ? "Raširi sva polja" : "Skupi sva polja";
      });
      bar.appendChild(toggle);
      rowsContainer.parentNode.insertBefore(bar, rowsContainer);
    }

    container.querySelector("[data-repeater-add]").addEventListener("click", () => {
      rowsContainer.appendChild(buildRow(schema, null));
      sync(container);
    });

    rowsContainer.addEventListener("click", (e) => {
      const removeBtn = e.target.closest("[data-repeater-remove]");
      if (!removeBtn) return;
      removeBtn.closest("[data-repeater-row]").remove();
      sync(container);
    });

    container.addEventListener("input", () => sync(container));
    container.addEventListener("change", () => sync(container));
    const form = container.closest("form");
    if (form) form.addEventListener("submit", () => sync(container));

    sync(container);
  }

  document.querySelectorAll("[data-repeater]").forEach(init);
})();