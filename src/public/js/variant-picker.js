// Product page: turns the plain variant <select> into color swatches and size buttons.
// The <select> stays in the form (hidden) and remains the value that gets submitted.
(function () {
  document.querySelectorAll("[data-variant-picker]").forEach(function (root) {
    const select = root.querySelector('select[name="variantId"]');
    if (!select) return;
    const q = (name) => root.querySelector(`[data-picker-${name}]`);
    const variants = Array.from(select.options).map((option) => ({ value: option.value, ...option.dataset }));
    const colors = [...new Set(variants.map((v) => v.color).filter(Boolean))];
    const sizes = [...new Set(variants.map((v) => v.size).filter(Boolean))];

    // two variants can differ only by material: the buttons can't express that, keep the select
    if (new Set(variants.map((v) => `${v.color}|${v.size}`)).size !== variants.length) {
      select.addEventListener("change", () => render());
      render();
      return;
    }

    let current = variants.find((v) => v.value === select.value) || variants[0];
    q("controls").classList.remove("d-none");
    q("fallback").classList.add("d-none");

    function find(color, size) {
      return variants.find((v) => v.color === color && v.size === size);
    }

    function choose(kind, value) {
      const other = kind === "color" ? "size" : "color";
      const exact = variants.find((v) => v[kind] === value && v[other] === current[other]);
      const inStock = variants.find((v) => v[kind] === value && Number(v.stock) > 0);
      current = exact || inStock || variants.find((v) => v[kind] === value) || current;
      select.value = current.value;
      render();
    }

    function buttons(kind, values) {
      const group = root.querySelector(`[data-picker-group="${kind}"]`);
      if (!values.length) return group.classList.add("d-none");
      const box = root.querySelector(`[data-picker-options="${kind}"]`);
      box.textContent = "";
      values.forEach((value) => {
        const variant = kind === "color" ? find(value, current.size) : find(current.color, value);
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("aria-pressed", String(current[kind] === value));
        button.setAttribute("aria-label", value);
        button.title = value;
        const hex = kind === "color" && (variants.find((v) => v.color === value && v.hex) || {}).hex;
        if (hex) {
          button.className = "variant-swatch";
          button.style.backgroundColor = hex;
        } else {
          button.className = "variant-chip";
          button.textContent = value;
        }
        if (!variant || Number(variant.stock) < 1) button.classList.add("is-unavailable");
        button.addEventListener("click", () => {
          choose(kind, value);
          const again = box.querySelector(`[aria-label="${CSS.escape(value)}"]`);
          if (again) again.focus();
        });
        box.appendChild(button);
      });
    }

    function render() {
      const v = variants.find((x) => x.value === select.value) || variants[0];
      current = v;
      if (!q("controls").classList.contains("d-none")) {
        buttons("color", colors);
        buttons("size", sizes);
        root.querySelector('[data-picker-current="color"]').textContent = v.color || "";
        root.querySelector('[data-picker-current="size"]').textContent = v.size || "";
      }
      const stock = Number(v.stock) || 0;
      const madeToOrder = !select.options[select.selectedIndex].disabled && stock < 1;
      q("price").textContent = v.price;
      q("old-price").textContent = v.oldPrice || "";
      q("eur").textContent = v.eur || "";
      q("material").textContent = v.material ? `Materijal: ${v.material}` : "";
      q("buy").classList.toggle("d-none", stock < 1);
      q("inquiry-box").classList.toggle("d-none", !madeToOrder);
      q("sold-out").classList.toggle("d-none", stock > 0 || madeToOrder);
      q("inquiry").setAttribute("href", v.inquiry);
      const quantity = q("quantity");
      quantity.max = String(Math.max(stock, 1));
      if (Number(quantity.value) > stock) quantity.value = String(Math.max(stock, 1));
    }

    render();
  });
})();
