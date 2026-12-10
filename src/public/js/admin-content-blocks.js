(function () {
  // Confirmed against content.blog.schema.js: paragraph/heading/quote use `text`
  // (+`level` for heading, +`meta` for quote's attribution); image/video are nested
  // objects (`image.img`/`image.imgDesc`, `video.url`/`video.title`); list uses
  // `items` (array of strings) + `ordered` (boolean); table uses `table.columns`
  // (array of strings) + `table.rows` (array of {label, values}); cards uses
  // `cards` (array of {icon, title, text}). `order` is derived from each block's
  // position in the list, not user-edited.
  const BLOCK_FIELDS = {
    paragraph: [{ name: "text", label: "Tekst", type: "textarea" }],
    heading: [
      { name: "text", label: "Naslov", type: "text" },
      { name: "level", label: "Nivo naslova", type: "select", numeric: true, value: 2, options: [
        { value: "2", label: "Glavni podnaslov (H2)" },
        { value: "3", label: "Manji podnaslov (H3)" },
        { value: "4", label: "Najmanji podnaslov (H4)" },
      ] },
    ],
    quote: [
      { name: "text", label: "Citat", type: "textarea" },
      { name: "meta", label: "Izvor / autor citata", type: "text" },
    ],
    image: [
      // "image-upload" is a plain path input everywhere, plus an upload button in editors that
      // declare data-upload-url (the newsletter campaign form does)
      { name: "image.img", label: "Putanja do slike (iz galerije)", type: "image-upload" },
      { name: "image.imgDesc", label: "Opis slike (alt tekst)", type: "text" },
    ],
    // newsletter campaigns only: a download button for an uploaded material (data-materials)
    file: [
      { name: "button.url", label: "Materijal", type: "material-select" },
      { name: "title", label: "Naslov", type: "text" },
      { name: "text", label: "Kratak opis", type: "textarea" },
      { name: "button.text", label: "Tekst dugmeta", type: "text" },
    ],
    video: [
      // "video-upload" is a plain URL input everywhere, plus an upload button in editors that declare
      // data-video-upload-url (the blog post form does): the file is hosted on this server
      { name: "video.url", label: "URL videa (ili otpremite fajl ispod)", type: "video-upload" },
      { name: "video.title", label: "Naslov videa", type: "text" },
      { name: "video.thumbnail", label: "Slika za pregled (thumbnail) - opciono", type: "text" },
      { name: "video.isExternal", label: "Eksterni video (YouTube/Vimeo link, ne fajl sa servera)", type: "checkbox" },
    ],
    list: [
      { name: "items", label: "Stavke (jedna po redu)", type: "textarea" },
      { name: "ordered", label: "Numerisana lista", type: "checkbox" },
    ],
    callout: [
      { name: "title", label: "Naslov (opciono)", type: "text" },
      { name: "text", label: "Tekst", type: "textarea" },
      { name: "variant", label: "Stil napomene", type: "select", options: [
        { value: "", label: "Podrazumevano" },
        { value: "info", label: "Informacija (plavo)" },
        { value: "success", label: "Uspeh / preporuka (zeleno)" },
        { value: "warning", label: "Upozorenje (žuto)" },
        { value: "danger", label: "Važno / opasnost (crveno)" },
      ] },
    ],
    cta: [
      { name: "title", label: "Naslov", type: "text" },
      { name: "text", label: "Tekst", type: "textarea" },
      { name: "button.text", label: "Tekst dugmeta", type: "text" },
      { name: "button.url", label: "Link dugmeta", type: "text" },
    ],
    serviceReference: [
      { name: "title", label: "Naslov", type: "text" },
      { name: "text", label: "Kratak opis", type: "textarea" },
      { name: "button.text", label: "Tekst linka", type: "text" },
      { name: "button.url", label: "Link ka usluzi", type: "text" },
    ],
    productReference: [
      { name: "title", label: "Naslov", type: "text" },
      { name: "text", label: "Kratak opis", type: "textarea" },
      { name: "button.text", label: "Tekst linka", type: "text" },
      { name: "button.url", label: "Link ka proizvodu (npr. /prodavnica/naziv-proizvoda)", type: "text" },
    ],
    divider: [],
    // table, cards, gallery, and faq are handled separately below (buildTableBuilder/
    // buildCardsBuilder/buildGalleryBuilder/buildFaqBuilder) - they need their own
    // add/remove-row UI, not a flat list of scalar inputs like everything above.
    table: [],
    cards: [],
    gallery: [],
    faq: [{ name: "title", label: "Naslov sekcije (opciono)", type: "text" }],
  };

  // Shown in the "add block" dropdown and each block's own header - purely a
  // display label, the underlying stored `type` value stays the English enum
  // from content.blog.schema.js (BLOG_BLOCK_TYPES) so storage/schema/SEO-builder
  // code never has to deal with a translated string.
  const BLOCK_TYPE_LABELS = {
    paragraph: "Pasus",
    heading: "Naslov",
    image: "Slika",
    gallery: "Galerija slika",
    quote: "Citat",
    list: "Lista",
    video: "Video",
    table: "Tabela",
    cards: "Kartice",
    callout: "Istaknuta napomena",
    faq: "Pitanja i odgovori (FAQ)",
    cta: "Poziv na akciju (CTA)",
    file: "Fajl za preuzimanje",
    divider: "Razdvajač",
    serviceReference: "Link ka usluzi",
    productReference: "Link ka proizvodu",
  };

  function getNested(obj, dottedName) {
    return dottedName.split(".").reduce((acc, key) => (acc == null ? acc : acc[key]), obj);
  }

  function setNested(obj, dottedName, value) {
    const keys = dottedName.split(".");
    let target = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      target[keys[i]] = target[keys[i]] || {};
      target = target[keys[i]];
    }
    target[keys[keys.length - 1]] = value;
  }

  function readJsonAttr(container, attr) {
    try {
      return JSON.parse(container.getAttribute(attr) || "[]");
    } catch {
      return [];
    }
  }

  // path input + (when the editor has an upload endpoint) a file picker that uploads the image
  // and fills the path in
  function buildImageUploadField(field, blockData, container) {
    const value = blockData ? getNested(blockData, field.name) : undefined;
    const uploadUrl = container && container.dataset.uploadUrl;

    const wrapper = document.createElement("div");
    wrapper.className = "col-12 mb-2";
    const label = document.createElement("label");
    label.className = "form-label small mb-1";
    label.textContent = uploadUrl ? "Slika" : field.label;
    wrapper.appendChild(label);

    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control form-control-sm";
    input.value = value ?? "";
    input.dataset.blockField = field.name;
    if (uploadUrl) input.placeholder = "Putanja se popunjava nakon otpremanja";
    wrapper.appendChild(input);

    if (!uploadUrl) return wrapper;

    const preview = document.createElement("img");
    preview.className = "rounded mt-2 d-block";
    preview.style.maxHeight = "90px";
    preview.alt = "";
    const updatePreview = () => {
      preview.src = input.value || "";
      preview.style.display = input.value ? "block" : "none";
    };
    input.addEventListener("input", updatePreview);
    updatePreview();

    const row = document.createElement("div");
    row.className = "input-group input-group-sm mt-2";
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/jpeg,image/png,image/webp,image/avif";
    fileInput.className = "form-control";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-outline-primary";
    button.innerHTML = '<i class="bi bi-upload"></i> Otpremi';
    row.appendChild(fileInput);
    row.appendChild(button);
    wrapper.appendChild(row);

    const status = document.createElement("div");
    status.className = "small mt-1";
    wrapper.appendChild(status);

    button.addEventListener("click", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        status.className = "small mt-1 text-danger";
        status.textContent = "Prvo izaberite sliku.";
        return;
      }
      const form = container.closest("form");
      const token = form && form.querySelector('input[name="CSRFToken"]');
      const body = new FormData();
      // text fields first, then the file: the CSRF check reads the token from the parsed body
      body.append("CSRFToken", token ? token.value : "");
      body.append("image", file);

      button.disabled = true;
      status.className = "small mt-1 text-muted";
      status.textContent = "Otpremanje...";
      try {
        const response = await fetch(uploadUrl, { method: "POST", body, credentials: "same-origin", headers: { Accept: "application/json" } });
        const json = await response.json().catch(() => null);
        if (!response.ok || !json || !json.success) throw new Error((json && json.message) || "Otpremanje nije uspelo.");
        input.value = json.data.img;
        // the alt text is required by the schema - prefill it from the file name so a forgotten one
        // does not block saving (it can be edited right below)
        const block = input.closest("[data-content-block]");
        const altInput = block && block.querySelector('[data-block-field="image.imgDesc"]');
        if (altInput && !altInput.value) altInput.value = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        fileInput.value = "";
        status.className = "small mt-1 text-success";
        status.textContent = "Slika je otpremljena.";
      } catch (error) {
        status.className = "small mt-1 text-danger";
        status.textContent = error.message || "Otpremanje nije uspelo.";
      } finally {
        button.disabled = false;
      }
    });

    return wrapper;
  }

  // URL input + (when the editor has a video upload endpoint) a file picker that uploads an MP4/WEBM
  // to this server and fills in the block's url / thumbnail / title, leaving "external" unchecked.
  // Without an endpoint it is just the URL text input (e.g. a YouTube/Vimeo link + the checkbox).
  function buildVideoUploadField(field, blockData, container) {
    const value = blockData ? getNested(blockData, field.name) : undefined;
    const uploadUrl = container && container.dataset.videoUploadUrl;

    const wrapper = document.createElement("div");
    wrapper.className = "col-12 mb-2";
    const label = document.createElement("label");
    label.className = "form-label small mb-1";
    label.textContent = uploadUrl ? field.label : "URL videa";
    wrapper.appendChild(label);

    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control form-control-sm";
    input.value = value ?? "";
    input.dataset.blockField = field.name;
    input.placeholder = "/videos/... (popunjava se nakon otpremanja) ili YouTube/Vimeo link";
    wrapper.appendChild(input);

    if (!uploadUrl) return wrapper;

    const row = document.createElement("div");
    row.className = "input-group input-group-sm mt-2";
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "video/mp4,video/webm";
    fileInput.className = "form-control";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-outline-primary";
    button.innerHTML = '<i class="bi bi-upload"></i> Otpremi video';
    row.appendChild(fileInput);
    row.appendChild(button);
    wrapper.appendChild(row);

    const hint = document.createElement("div");
    hint.className = "small text-muted mt-1";
    hint.textContent = "MP4 ili WEBM, do 200 MB. Slika za pregled se pravi automatski.";
    wrapper.appendChild(hint);

    const status = document.createElement("div");
    status.className = "small mt-1";
    wrapper.appendChild(status);

    button.addEventListener("click", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        status.className = "small mt-1 text-danger";
        status.textContent = "Prvo izaberite video fajl.";
        return;
      }
      if (file.size > 200 * 1024 * 1024) {
        status.className = "small mt-1 text-danger";
        status.textContent = "Fajl je veći od 200 MB.";
        return;
      }
      const form = container.closest("form");
      const token = form && form.querySelector('input[name="CSRFToken"]');
      const body = new FormData();
      // text fields first, then the file: the CSRF check reads the token from the parsed body
      body.append("CSRFToken", token ? token.value : "");
      body.append("video", file);

      button.disabled = true;
      status.className = "small mt-1 text-muted";
      status.textContent = "Otpremanje videa, sačekajte...";
      try {
        const response = await fetch(uploadUrl, { method: "POST", body, credentials: "same-origin", headers: { Accept: "application/json" } });
        const json = await response.json().catch(() => null);
        if (!response.ok || !json || !json.success) throw new Error((json && json.message) || "Otpremanje nije uspelo.");
        const block = input.closest("[data-content-block]");
        const set = (name, val) => {
          const el = block && block.querySelector('[data-block-field="' + name + '"]');
          if (el) { el.value = val; el.dispatchEvent(new Event("input", { bubbles: true })); }
        };
        input.value = json.data.url;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        set("video.thumbnail", json.data.thumbnail || "");
        const titleInput = block && block.querySelector('[data-block-field="video.title"]');
        if (titleInput && !titleInput.value) set("video.title", file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
        const external = block && block.querySelector('[data-block-field="video.isExternal"]');
        if (external) { external.checked = false; external.dispatchEvent(new Event("change", { bubbles: true })); }
        fileInput.value = "";
        status.className = "small mt-1 text-success";
        status.textContent = "Video je otpremljen.";
      } catch (error) {
        status.className = "small mt-1 text-danger";
        status.textContent = error.message || "Otpremanje nije uspelo.";
      } finally {
        button.disabled = false;
      }
    });

    return wrapper;
  }

  // dropdown of uploaded materials; picking one fills the block's title / button text when empty
  function buildMaterialSelectField(field, blockData, container) {
    const value = blockData ? getNested(blockData, field.name) : "";
    const materials = container ? readJsonAttr(container, "data-materials") : [];

    const wrapper = document.createElement("div");
    wrapper.className = "col-12 mb-2";
    const label = document.createElement("label");
    label.className = "form-label small mb-1";
    label.textContent = field.label;
    wrapper.appendChild(label);

    const select = document.createElement("select");
    select.className = "form-select form-select-sm";
    select.dataset.blockField = field.name;
    const addOption = (optionValue, text) => {
      const option = document.createElement("option");
      option.value = optionValue;
      option.textContent = text;
      select.appendChild(option);
    };
    addOption("", materials.length ? "- izaberite materijal -" : "- nema otpremljenih materijala -");
    materials.forEach((m) => addOption(m.url, m.title));
    // a material that has since been switched off must not silently vanish from an old draft
    if (value && !materials.some((m) => m.url === value)) addOption(value, `${value} (nije aktivan)`);
    select.value = value || "";
    wrapper.appendChild(select);

    select.addEventListener("change", () => {
      const block = select.closest("[data-content-block]");
      const material = materials.find((m) => m.url === select.value);
      if (!block || !material) return;
      const titleInput = block.querySelector('[data-block-field="title"]');
      const buttonInput = block.querySelector('[data-block-field="button.text"]');
      if (titleInput && !titleInput.value) titleInput.value = material.title;
      if (buttonInput && !buttonInput.value) buttonInput.value = "Preuzmi";
    });

    const hint = document.createElement("small");
    hint.className = "text-muted d-block mt-1";
    hint.innerHTML = 'Materijale dodajete u sekciji <a href="/admin/materijali" target="_blank" rel="noopener">Materijali</a>.';
    wrapper.appendChild(hint);
    return wrapper;
  }

  function buildFieldInput(field, blockData, container) {
    if (field.type === "image-upload") return buildImageUploadField(field, blockData, container);
    if (field.type === "video-upload") return buildVideoUploadField(field, blockData, container);
    if (field.type === "material-select") return buildMaterialSelectField(field, blockData, container);

    const value = blockData ? getNested(blockData, field.name) : undefined;
    let input;

    if (field.type === "textarea") {
      input = document.createElement("textarea");
      input.className = "form-control form-control-sm";
      input.rows = 3;
      input.value = field.name === "items" && Array.isArray(value) ? value.join("\n") : value ?? "";
    } else if (field.type === "select") {
      input = document.createElement("select");
      input.className = "form-select form-select-sm";
      (field.options || []).forEach((opt) => {
        const o = document.createElement("option");
        o.value = opt.value;
        o.textContent = opt.label;
        input.appendChild(o);
      });
      const current = value !== undefined && value !== null ? String(value) : field.value !== undefined ? String(field.value) : "";
      // vrednost koja nije u ponuđenoj listi (stari sadržaj) se čuva, ne gubi se pri prvom čuvanju
      if (current && !(field.options || []).some((opt) => opt.value === current)) {
        const legacy = document.createElement("option");
        legacy.value = current;
        legacy.textContent = current;
        input.appendChild(legacy);
      }
      input.value = current;
    } else if (field.type === "checkbox") {
      input = document.createElement("input");
      input.type = "checkbox";
      input.className = "form-check-input";
      input.checked = Boolean(value);
    } else {
      input = document.createElement("input");
      input.type = field.type || "text";
      input.className = "form-control form-control-sm";
      if (field.min !== undefined) input.min = field.min;
      if (field.max !== undefined) input.max = field.max;
      input.value = value !== undefined ? value : (field.type === "number" ? (field.value ?? "") : "");
    }
    input.dataset.blockField = field.name;

    const wrapper = document.createElement("div");
    wrapper.className = field.type === "checkbox" ? "col-12 mb-2 form-check" : "col-12 mb-2";
    const label = document.createElement("label");
    label.className = field.type === "checkbox" ? "form-check-label" : "form-label small mb-1";
    label.textContent = field.label;

    if (field.type === "checkbox") {
      wrapper.appendChild(input);
      wrapper.appendChild(label);
    } else {
      wrapper.appendChild(label);
      wrapper.appendChild(input);
    }
    return wrapper;
  }

  // ---- Table builder: add/remove columns, add/remove rows, one labeled input
  // per cell - no delimiter syntax, meant to be usable by someone who has never
  // written code. Columns and row-value-inputs are kept in sync: adding/removing
  // a column adds/removes the matching value input on every existing row. ----

  function tableColumnCount(builderEl) {
    return builderEl.querySelectorAll("[data-table-columns] [data-table-column]").length;
  }

  function addTableColumn(builderEl, value) {
    const columnsList = builderEl.querySelector("[data-table-columns]");
    const colIndex = tableColumnCount(builderEl);

    const wrapper = document.createElement("div");
    wrapper.className = "input-group input-group-sm mb-1";
    wrapper.dataset.tableColumn = "";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control";
    input.placeholder = `Naziv kolone ${colIndex + 1}`;
    input.value = value ?? "";
    input.dataset.columnInput = "";

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-outline-danger";
    removeBtn.innerHTML = '<i class="bi bi-x-lg"></i>';
    removeBtn.dataset.columnRemove = "";

    wrapper.appendChild(input);
    wrapper.appendChild(removeBtn);
    columnsList.appendChild(wrapper);

    // every existing row needs a matching new (empty) value cell
    builderEl.querySelectorAll("[data-table-rows] [data-table-row]").forEach((rowEl) => {
      addTableRowValueCell(rowEl, "");
    });
  }

  function addTableRowValueCell(rowEl, value) {
    const valuesList = rowEl.querySelector("[data-row-values]");
    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control form-control-sm mb-1";
    input.dataset.rowValue = "";
    input.value = value ?? "";
    valuesList.appendChild(input);
  }

  function addTableRow(builderEl, rowData) {
    const rowsList = builderEl.querySelector("[data-table-rows]");
    const colCount = tableColumnCount(builderEl);

    const rowEl = document.createElement("div");
    rowEl.className = "border rounded p-2 mb-2";
    rowEl.dataset.tableRow = "";

    const header = document.createElement("div");
    header.className = "d-flex align-items-center gap-2 mb-1";

    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.className = "form-control form-control-sm";
    labelInput.placeholder = "Naziv reda";
    labelInput.value = rowData?.label ?? "";
    labelInput.dataset.rowLabel = "";

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-sm btn-outline-danger flex-shrink-0";
    removeBtn.innerHTML = '<i class="bi bi-trash"></i>';
    removeBtn.dataset.rowRemove = "";

    header.appendChild(labelInput);
    header.appendChild(removeBtn);
    rowEl.appendChild(header);

    const valuesList = document.createElement("div");
    valuesList.dataset.rowValues = "";
    rowEl.appendChild(valuesList);

    rowsList.appendChild(rowEl);

    const existingValues = rowData?.values || [];
    for (let i = 0; i < colCount; i++) {
      addTableRowValueCell(rowEl, existingValues[i] ?? "");
    }
  }

  function buildTableBuilder(blockData) {
    const builder = document.createElement("div");
    builder.dataset.tableBuilder = "";

    const columnsSection = document.createElement("div");
    columnsSection.className = "mb-3";
    const columnsLabel = document.createElement("label");
    columnsLabel.className = "form-label small mb-1 fw-semibold";
    columnsLabel.textContent = "Kolone";
    const columnsList = document.createElement("div");
    columnsList.dataset.tableColumns = "";
    const addColumnBtn = document.createElement("button");
    addColumnBtn.type = "button";
    addColumnBtn.className = "btn btn-sm btn-outline-primary mt-1";
    addColumnBtn.innerHTML = '<i class="bi bi-plus-lg"></i> Dodaj kolonu';
    addColumnBtn.dataset.columnAdd = "";
    columnsSection.appendChild(columnsLabel);
    columnsSection.appendChild(columnsList);
    columnsSection.appendChild(addColumnBtn);
    builder.appendChild(columnsSection);

    const rowsSection = document.createElement("div");
    const rowsLabel = document.createElement("label");
    rowsLabel.className = "form-label small mb-1 fw-semibold";
    rowsLabel.textContent = "Redovi";
    const rowsList = document.createElement("div");
    rowsList.dataset.tableRows = "";
    const addRowBtn = document.createElement("button");
    addRowBtn.type = "button";
    addRowBtn.className = "btn btn-sm btn-outline-primary mt-1";
    addRowBtn.innerHTML = '<i class="bi bi-plus-lg"></i> Dodaj red';
    addRowBtn.dataset.rowAdd = "";
    rowsSection.appendChild(rowsLabel);
    rowsSection.appendChild(rowsList);
    rowsSection.appendChild(addRowBtn);
    builder.appendChild(rowsSection);

    (blockData?.table?.columns || []).forEach((col) => addTableColumn(builder, col));
    (blockData?.table?.rows || []).forEach((row) => addTableRow(builder, row));

    builder.addEventListener("click", (e) => {
      if (e.target.closest("[data-column-add]")) {
        addTableColumn(builder, "");
      } else if (e.target.closest("[data-row-add]")) {
        addTableRow(builder, null);
      } else if (e.target.closest("[data-column-remove]")) {
        const colEl = e.target.closest("[data-table-column]");
        const colIndex = Array.from(builder.querySelectorAll("[data-table-column]")).indexOf(colEl);
        colEl.remove();
        // remove the matching value cell from every row
        builder.querySelectorAll("[data-table-row]").forEach((rowEl) => {
          const cells = rowEl.querySelectorAll("[data-row-value]");
          if (cells[colIndex]) cells[colIndex].remove();
        });
      } else if (e.target.closest("[data-row-remove]")) {
        e.target.closest("[data-table-row]").remove();
      }
    });

    return builder;
  }

  function readTableBuilder(builderEl) {
    const columns = Array.from(builderEl.querySelectorAll("[data-column-input]")).map((i) => i.value.trim());
    const rows = Array.from(builderEl.querySelectorAll("[data-table-row]")).map((rowEl) => ({
      label: rowEl.querySelector("[data-row-label]").value.trim(),
      values: Array.from(rowEl.querySelectorAll("[data-row-value]")).map((i) => i.value),
    }));
    return { columns, rows };
  }

  // ---- Cards builder: add/remove cards, each with icon/title/text fields. ----

  function addCard(builderEl, cardData) {
    const list = builderEl.querySelector("[data-cards-list]");

    const cardEl = document.createElement("div");
    cardEl.className = "border rounded p-2 mb-2";
    cardEl.dataset.contentCard = "";

    const header = document.createElement("div");
    header.className = "d-flex justify-content-end mb-1";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-sm btn-outline-danger";
    removeBtn.innerHTML = '<i class="bi bi-trash"></i>';
    removeBtn.dataset.cardRemove = "";
    header.appendChild(removeBtn);
    cardEl.appendChild(header);

    const iconInput = document.createElement("input");
    iconInput.type = "text";
    iconInput.className = "form-control form-control-sm mb-1";
    iconInput.placeholder = "Ikonica (npr. bi bi-heart-pulse) - opciono";
    iconInput.value = cardData?.icon ?? "";
    iconInput.dataset.cardIcon = "";
    cardEl.appendChild(iconInput);

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control form-control-sm mb-1";
    titleInput.placeholder = "Naslov kartice";
    titleInput.value = cardData?.title ?? "";
    titleInput.dataset.cardTitle = "";
    cardEl.appendChild(titleInput);

    const textInput = document.createElement("textarea");
    textInput.className = "form-control form-control-sm";
    textInput.rows = 2;
    textInput.placeholder = "Tekst kartice";
    textInput.value = cardData?.text ?? "";
    textInput.dataset.cardText = "";
    cardEl.appendChild(textInput);

    list.appendChild(cardEl);
  }

  function buildCardsBuilder(blockData) {
    const builder = document.createElement("div");
    builder.dataset.cardsBuilder = "";

    const list = document.createElement("div");
    list.dataset.cardsList = "";
    builder.appendChild(list);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-outline-primary mt-1";
    addBtn.innerHTML = '<i class="bi bi-plus-lg"></i> Dodaj karticu';
    addBtn.dataset.cardAdd = "";
    builder.appendChild(addBtn);

    (blockData?.cards || []).forEach((card) => addCard(builder, card));

    builder.addEventListener("click", (e) => {
      if (e.target.closest("[data-card-add]")) {
        addCard(builder, null);
      } else if (e.target.closest("[data-card-remove]")) {
        e.target.closest("[data-content-card]").remove();
      }
    });

    return builder;
  }

  function readCardsBuilder(builderEl) {
    return Array.from(builderEl.querySelectorAll("[data-content-card]")).map((cardEl) => ({
      icon: cardEl.querySelector("[data-card-icon]").value.trim(),
      title: cardEl.querySelector("[data-card-title]").value.trim(),
      text: cardEl.querySelector("[data-card-text]").value.trim(),
    }));
  }

  // ---- Gallery builder: add/remove images, each with img path + alt text. ----

  function addGalleryImage(builderEl, imgData) {
    const list = builderEl.querySelector("[data-gallery-list]");

    const itemEl = document.createElement("div");
    itemEl.className = "border rounded p-2 mb-2";
    itemEl.dataset.galleryImage = "";

    const header = document.createElement("div");
    header.className = "d-flex justify-content-end mb-1";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-sm btn-outline-danger";
    removeBtn.innerHTML = '<i class="bi bi-trash"></i>';
    removeBtn.dataset.galleryImageRemove = "";
    header.appendChild(removeBtn);
    itemEl.appendChild(header);

    const imgInput = document.createElement("input");
    imgInput.type = "text";
    imgInput.className = "form-control form-control-sm mb-1";
    imgInput.placeholder = "Putanja do slike (iz galerije)";
    imgInput.value = imgData?.img ?? "";
    imgInput.dataset.galleryImgPath = "";
    itemEl.appendChild(imgInput);

    const descInput = document.createElement("input");
    descInput.type = "text";
    descInput.className = "form-control form-control-sm";
    descInput.placeholder = "Opis slike (alt tekst)";
    descInput.value = imgData?.imgDesc ?? "";
    descInput.dataset.galleryImgDesc = "";
    itemEl.appendChild(descInput);

    list.appendChild(itemEl);
  }

  function buildGalleryBuilder(blockData) {
    const builder = document.createElement("div");
    builder.dataset.galleryBuilder = "";

    const list = document.createElement("div");
    list.dataset.galleryList = "";
    builder.appendChild(list);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-outline-primary mt-1";
    addBtn.innerHTML = '<i class="bi bi-plus-lg"></i> Dodaj sliku';
    addBtn.dataset.galleryImageAdd = "";
    builder.appendChild(addBtn);

    (blockData?.gallery || []).forEach((img) => addGalleryImage(builder, img));

    builder.addEventListener("click", (e) => {
      if (e.target.closest("[data-gallery-image-add]")) {
        addGalleryImage(builder, null);
      } else if (e.target.closest("[data-gallery-image-remove]")) {
        e.target.closest("[data-gallery-image]").remove();
      }
    });

    return builder;
  }

  function readGalleryBuilder(builderEl) {
    return Array.from(builderEl.querySelectorAll("[data-gallery-image]")).map((el) => ({
      img: el.querySelector("[data-gallery-img-path]").value.trim(),
      imgDesc: el.querySelector("[data-gallery-img-desc]").value.trim(),
    }));
  }

  // ---- FAQ builder: add/remove question/answer pairs. ----

  function addFaqItem(builderEl, itemData) {
    const list = builderEl.querySelector("[data-faq-list]");

    const itemEl = document.createElement("div");
    itemEl.className = "border rounded p-2 mb-2";
    itemEl.dataset.faqItem = "";

    const header = document.createElement("div");
    header.className = "d-flex justify-content-end mb-1";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-sm btn-outline-danger";
    removeBtn.innerHTML = '<i class="bi bi-trash"></i>';
    removeBtn.dataset.faqItemRemove = "";
    header.appendChild(removeBtn);
    itemEl.appendChild(header);

    const questionInput = document.createElement("input");
    questionInput.type = "text";
    questionInput.className = "form-control form-control-sm mb-1";
    questionInput.placeholder = "Pitanje";
    questionInput.value = itemData?.question ?? "";
    questionInput.dataset.faqQuestion = "";
    itemEl.appendChild(questionInput);

    const answerInput = document.createElement("textarea");
    answerInput.className = "form-control form-control-sm";
    answerInput.rows = 2;
    answerInput.placeholder = "Odgovor";
    answerInput.value = itemData?.answer ?? "";
    answerInput.dataset.faqAnswer = "";
    itemEl.appendChild(answerInput);

    list.appendChild(itemEl);
  }

  function buildFaqBuilder(blockData) {
    const builder = document.createElement("div");
    builder.dataset.faqBuilder = "";

    const list = document.createElement("div");
    list.dataset.faqList = "";
    builder.appendChild(list);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-outline-primary mt-1";
    addBtn.innerHTML = '<i class="bi bi-plus-lg"></i> Dodaj pitanje';
    addBtn.dataset.faqItemAdd = "";
    builder.appendChild(addBtn);

    (blockData?.faqItems || []).forEach((item) => addFaqItem(builder, item));

    builder.addEventListener("click", (e) => {
      if (e.target.closest("[data-faq-item-add]")) {
        addFaqItem(builder, null);
      } else if (e.target.closest("[data-faq-item-remove]")) {
        e.target.closest("[data-faq-item]").remove();
      }
    });

    return builder;
  }

  function readFaqBuilder(builderEl) {
    return Array.from(builderEl.querySelectorAll("[data-faq-item]")).map((el) => ({
      question: el.querySelector("[data-faq-question]").value.trim(),
      answer: el.querySelector("[data-faq-answer]").value.trim(),
    }));
  }

  function buildBlock(type, blockData, container) {
    const block = document.createElement("div");
    block.className = "border rounded p-3 mb-2";
    block.dataset.contentBlock = "";
    block.dataset.blockType = type;

    const header = document.createElement("div");
    header.className = "d-flex justify-content-between align-items-center mb-2";
    // naslov bloka je dugme: klik sklapa/otvara telo bloka, uz kratak izvod teksta da se blok prepozna
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "btn btn-link p-0 text-start text-decoration-none d-flex align-items-baseline gap-2 flex-grow-1 min-w-0";
    toggle.dataset.blockToggle = "";
    toggle.setAttribute("aria-expanded", "true");
    const chevron = document.createElement("i");
    chevron.className = "bi bi-chevron-down small";
    const typeLabel = document.createElement("strong");
    typeLabel.className = "text-body";
    typeLabel.textContent = BLOCK_TYPE_LABELS[type] || type;
    const snippet = document.createElement("span");
    snippet.className = "text-muted small text-truncate";
    snippet.dataset.blockSnippet = "";
    toggle.appendChild(chevron);
    toggle.appendChild(typeLabel);
    toggle.appendChild(snippet);
    header.appendChild(toggle);

    const btnGroup = document.createElement("div");
    [
      ["bi-arrow-up", "blockMoveUp", "btn-outline-secondary me-1"],
      ["bi-arrow-down", "blockMoveDown", "btn-outline-secondary me-1"],
      ["bi-trash", "blockRemove", "btn-outline-danger"],
    ].forEach(([icon, dataset, cls]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `btn btn-sm ${cls}`;
      btn.innerHTML = `<i class="bi ${icon}"></i>`;
      btn.dataset[dataset] = "";
      btnGroup.appendChild(btn);
    });
    header.appendChild(btnGroup);
    block.appendChild(header);

    if (type === "table") {
      block.appendChild(buildTableBuilder(blockData));
    } else if (type === "cards") {
      block.appendChild(buildCardsBuilder(blockData));
    } else if (type === "gallery") {
      block.appendChild(buildGalleryBuilder(blockData));
    } else if (type === "faq") {
      // faq also has a plain "title" field (section heading) via BLOCK_FIELDS,
      // rendered above the question/answer builder
      const fieldsRow = document.createElement("div");
      fieldsRow.className = "row";
      (BLOCK_FIELDS.faq || []).forEach((field) => fieldsRow.appendChild(buildFieldInput(field, blockData, container)));
      block.appendChild(fieldsRow);
      block.appendChild(buildFaqBuilder(blockData));
    } else {
      const fieldsRow = document.createElement("div");
      fieldsRow.className = "row";
      (BLOCK_FIELDS[type] || []).forEach((field) => fieldsRow.appendChild(buildFieldInput(field, blockData, container)));
      block.appendChild(fieldsRow);
    }

    // sve posle zaglavlja ide u telo koje se može sklopiti
    const body = document.createElement("div");
    body.dataset.blockBody = "";
    Array.from(block.children).slice(1).forEach((child) => body.appendChild(child));
    block.appendChild(body);
    updateSnippet(block);

    return block;
  }

  function setBlockOpen(block, open) {
    const body = block.querySelector("[data-block-body]");
    const toggle = block.querySelector("[data-block-toggle]");
    if (!body || !toggle) return;
    body.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    const chevron = toggle.querySelector("i");
    if (chevron) chevron.className = open ? "bi bi-chevron-down small" : "bi bi-chevron-right small";
  }

  // prvi neprazan tekst u bloku, skraćen - da sklopljen blok i dalje kaže o čemu je
  function updateSnippet(block) {
    const target = block.querySelector("[data-block-snippet]");
    if (!target) return;
    const fields = block.querySelectorAll("[data-block-body] input[type='text'], [data-block-body] textarea");
    let text = "";
    for (const el of fields) {
      if (el.value && el.value.trim()) { text = el.value.trim(); break; }
    }
    target.textContent = text ? "— " + (text.length > 70 ? text.slice(0, 70) + "…" : text) : "";
  }

  function readBlock(block, index) {
    const type = block.dataset.blockType;
    const obj = { type, order: index };

    if (type === "table") {
      obj.table = readTableBuilder(block.querySelector("[data-table-builder]"));
      return obj;
    }
    if (type === "cards") {
      obj.cards = readCardsBuilder(block.querySelector("[data-cards-builder]"));
      return obj;
    }
    if (type === "gallery") {
      obj.gallery = readGalleryBuilder(block.querySelector("[data-gallery-builder]"));
      return obj;
    }
    if (type === "faq") {
      obj.faqItems = readFaqBuilder(block.querySelector("[data-faq-builder]"));
      const titleInput = block.querySelector('[data-block-field="title"]');
      if (titleInput) obj.title = titleInput.value;
      return obj;
    }

    (BLOCK_FIELDS[type] || []).forEach((field) => {
      const input = block.querySelector(`[data-block-field="${field.name}"]`);
      if (!input) return;

      let value;
      if (field.type === "checkbox") {
        value = input.checked;
      } else if (field.name === "items") {
        value = input.value.split("\n").map((s) => s.trim()).filter(Boolean);
      } else if (field.type === "number" || (field.type === "select" && field.numeric)) {
        value = input.value === "" ? null : Number(input.value);
      } else {
        value = input.value;
      }
      setNested(obj, field.name, value);
    });
    return obj;
  }

  function sync(container) {
    const name = container.dataset.contentBlocks;
    const blocksContainer = container.querySelector("[data-content-blocks-list]");
    const blocks = Array.from(blocksContainer.querySelectorAll("[data-content-block]"));
    const value = blocks.map((block, index) => readBlock(block, index));
    const hiddenInput = container.parentElement.querySelector(`[data-repeater-input="${name}"]`);
    if (hiddenInput) hiddenInput.value = JSON.stringify(value);
  }

  function relabelTypeSelect(container) {
    const select = container.querySelector("[data-block-type-select]");
    if (!select) return;
    Array.from(select.options).forEach((option) => {
      option.textContent = BLOCK_TYPE_LABELS[option.value] || option.value;
    });
  }

  function init(container) {
    relabelTypeSelect(container);

    let initialValue = [];
    try {
      initialValue = JSON.parse(container.dataset.contentBlocksValue || "[]");
    } catch {
      initialValue = [];
    }
    const blocksContainer = container.querySelector("[data-content-blocks-list]");
    initialValue
      .slice()
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .forEach((blockData) => blocksContainer.appendChild(buildBlock(blockData.type, blockData, container)));

    // dugačak sadržaj: postojeći blokovi startuju sklopljeni (samo zaglavlje + izvod), pa se strana ne proteže
    // na desetine hiljada piksela. Novi blok se uvek otvara, a "Otvori sve / Sklopi sve" menja sve odjednom.
    const existing = Array.from(blocksContainer.querySelectorAll("[data-content-block]"));
    if (existing.length > 3) existing.forEach((b) => setBlockOpen(b, false));
    if (existing.length > 1) {
      const bar = document.createElement("div");
      bar.className = "d-flex justify-content-end gap-2 mb-2 small";
      bar.innerHTML =
        '<button type="button" class="btn btn-sm btn-outline-secondary" data-blocks-expand>Otvori sve</button>' +
        '<button type="button" class="btn btn-sm btn-outline-secondary" data-blocks-collapse>Sklopi sve</button>';
      blocksContainer.parentNode.insertBefore(bar, blocksContainer);
      bar.addEventListener("click", (e) => {
        const open = e.target.closest("[data-blocks-expand]") ? true : e.target.closest("[data-blocks-collapse]") ? false : null;
        if (open === null) return;
        blocksContainer.querySelectorAll("[data-content-block]").forEach((b) => setBlockOpen(b, open));
      });
    }

    const typeSelect = container.querySelector("[data-block-type-select]");
    container.querySelector("[data-block-add]").addEventListener("click", () => {
      blocksContainer.appendChild(buildBlock(typeSelect.value, null, container));
      sync(container);
    });

    blocksContainer.addEventListener("click", (e) => {
      const block = e.target.closest("[data-content-block]");
      if (!block) return;
      if (e.target.closest("[data-block-toggle]")) {
        const body = block.querySelector("[data-block-body]");
        setBlockOpen(block, body ? body.hidden : true);
      } else if (e.target.closest("[data-block-remove]")) {
        block.remove();
        sync(container);
      } else if (e.target.closest("[data-block-move-up]")) {
        const prev = block.previousElementSibling;
        if (prev) blocksContainer.insertBefore(block, prev);
        sync(container);
      } else if (e.target.closest("[data-block-move-down]")) {
        const next = block.nextElementSibling;
        if (next) blocksContainer.insertBefore(next, block);
        sync(container);
      }
    });

    container.addEventListener("input", (e) => {
      const block = e.target.closest && e.target.closest("[data-content-block]");
      if (block) updateSnippet(block);
      sync(container);
    });
    container.addEventListener("change", () => sync(container));
    container.addEventListener("click", () => sync(container));
    const form = container.closest("form");
    if (form) form.addEventListener("submit", () => sync(container));

    sync(container);
  }

  document.querySelectorAll("[data-content-blocks]").forEach(init);
})();