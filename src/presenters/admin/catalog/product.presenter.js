import { FEATURES } from "../../../config/features.config.js";
import { SIZES, MEASUREMENTS, PRODUCT_KINDS, inferProductKind } from "../../../utils/variation.util.js";
import { DEFAULT_PRODUCT_KIND } from "../../../config/shop.config.js";
import { BLOG_BLOCK_TYPES } from "../../../models/schemas/content.blog.schema.js";
import { applyFormSteps } from "../../../utils/form-steps.util.js";
import { renderImage, imagePreviewUrl } from "../../../utils/html.util.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
export const SORT_MAP = {
  naziv: "name",
  sku: "sku",
  aktivan: "isActive",
  kreiran: "createdAt",
};


// ---- variation editor (views/admin/components/variation-editor.ejs) ----
const resolveKind = (product = {}) => product.productKind || inferProductKind(product) || DEFAULT_PRODUCT_KIND;

function variationsField(product, help) {
  return {
    name: "variations",
    label: "Varijante",
    type: "variations",
    width: 12,
    value: product.variations || [],
    kind: resolveKind(product),
    config: { kinds: PRODUCT_KINDS, measurements: MEASUREMENTS, sizeOrder: SIZES, defaultKind: DEFAULT_PRODUCT_KIND },
    help,
  };
}

// delivery/availability options are folded away unless the product's kind needs them or they are set
function foldDelivery(fields, product = {}) {
  const kind = PRODUCT_KINDS.find((k) => k.value === resolveKind(product));
  const inUse = (product.shippingClass && product.shippingClass !== "standard") || product.priceOnRequest || product.madeToOrder;
  if (kind?.delivery || kind?.name || inUse) return fields;
  const names = new Set(["shippingClass", "priceOnRequest", "madeToOrder"]);
  return fields.map((f) => (names.has(f.name) ? { ...f, folded: true } : f));
}

export function prepareProductListData(result, query = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "slika", label: "Slika", type: "image" },
      { key: "naziv", label: "Naziv" },
      { key: "sku", label: "SKU" },
      { key: "kategorije", label: "Kategorije" },
      { key: "cena", label: "Cena" },
      { key: "stanje", label: "Zalihe" },
      { key: "oznaka", label: "Oznaka" },
      { key: "aktivan", label: "Aktivan" },
      { key: "kreiran", label: "Kreiran" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/proizvodi/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/proizvodi/izmena/", icon: "pencil" },
      { type: "custom", url: "/admin/proizvodi/", idKey: "id", subPath: "seo", icon: "search", label: "SEO" },
      { type: "deactivate", url: "/admin/proizvodi/", suffix: "/deaktivacija", label: "Deaktiviraj", icon: "eye-slash" },
      { type: "delete", url: "/admin/proizvodi/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/proizvodi", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Proizvodi", url: null },
    ],
    topbar: {
      createUrl: "/admin/proizvodi/dodavanje",
      createLabel: "Novi proizvod",
      searchUrl: "/admin/proizvodi/pretraga",
      search: query.search || "",
      filters: [
        {
          type: "select",
          name: "isActive",
          label: "Status",
          value: query.isActive || "",
          options: [
            { value: "", label: "Svi" },
            { value: "true", label: "Aktivni" },
            { value: "false", label: "Neaktivni (nacrti)" },
          ],
        },
        {
          type: "select",
          name: "inStock",
          label: "Zalihe",
          value: query.inStock || "",
          options: [
            { value: "", label: "Sve" },
            { value: "true", label: "Na stanju" },
            { value: "false", label: "Bez zaliha" },
          ],
        },
      ],
    },
  };
}

export function prepareProductDetailsData(product) {
  return {
    backUrl: "/admin/proizvodi",
    editUrl: `/admin/proizvodi/izmena/${product.id}`,
    galleryUrl: `/admin/proizvodi/${product.id}/galerija`,
    sections: [
      {
        title: "Osnovni podaci",
        type: "table",
        rows: [
          { label: "Naziv", value: product.naziv },
          { label: "SKU", value: product.sku },
          { label: "Slug", value: product.slug },
          { label: "Kratak opis", value: product.kratakOpis || "-" },
          { label: "Kategorije", value: product.kategorije.join(", ") || "-" },
          { label: "Tagovi", value: product.tagovi.join(", ") || "-" },
        ],
      },
      {
        title: "Slika",
        type: "custom",
        content: product.slika ? renderImage(product.slika.url, product.slika.alt, { width: 200, className: "img-fluid rounded" }) : "Nema slike",
      },
      ...(product.galerija && product.galerija.length > 0
        ? [
            {
              title: "Galerija",
              type: "custom",
              content: product.galerija
                .map((img) => renderImage(img.url, img.alt, { width: 120, className: "img-fluid rounded me-2 mb-2" }))
                .join(""),
            },
          ]
        : []),
      {
        title: "Duži opis",
        type: "blocks",
        blocks: product.dugiOpis,
      },
      {
        title: "Varijante",
        type: "variants",
        variants: product.varijante,
      },
      ...(product.povezaniProizvodi?.length
        ? [
            {
              title: "Slični proizvodi",
              type: "list",
              items: product.povezaniProizvodi.map((p) => p.naziv),
            },
          ]
        : []),
      ...(product.uzOvoIde?.length
        ? [{ title: "Uz ovo ide", type: "list", items: product.uzOvoIde.map((p) => p.naziv) }]
        : []),
      ...(product.povezaneUsluge?.length
        ? [
            {
              title: "Koristi se u terapijama",
              type: "list",
              items: product.povezaneUsluge.map((s) => s.naziv),
            },
          ]
        : []),
      {
        title: "FAQ",
        type: "table",
        rows: product.faq.map((f) => ({ label: f.pitanje, value: f.odgovor })),
      },
    ],
    sidebar: [
      {
        title: "Status",
        type: "table",
        rows: [
          { label: "Aktivan", value: product.aktivan ? "Da" : "Ne (nacrt)" },
          { label: "Oznaka", value: product.oznaka || "Bez oznake" },
          { label: "Način dostave", value: product.nacinDostave },
          { label: "Cena na upit", value: product.naUpit ? "Da" : "Ne" },
          { label: "Ukupno na stanju", value: product.stanjeUkupno },
          { label: "Broj varijanti", value: product.varijante.length },
        ],
      },
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Kreiran", value: product.vreme.kreiran },
          { label: "Ažuriran", value: product.vreme.azuriran },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Proizvodi", url: "/admin/proizvodi" },
      { label: product.naziv, url: null },
    ],
  };
}

// ---------------------------------------------------------------------------
// Phase 1: bare minimum - just enough to get a row in the DB. No description,
// image, or categories here on purpose - those move to phase 2.
// ---------------------------------------------------------------------------
export function prepareProductCreateStep1Data() {
  return {
    formAction: "/admin/proizvodi/dodavanje",
    formEnctype: "application/x-www-form-urlencoded",
    isEdit: false,
    fields: [
      { name: "name", label: "Naziv", type: "text", required: true, width: 6, value: "" },
      { name: "sku", label: "SKU (šifra proizvoda)", type: "text", required: true, width: 6, value: "", help: "Jedinstvena šifra - model/kataloški broj." },
      { name: "productKind", label: "Vrsta artikla", type: "product-kind", width: 12, value: DEFAULT_PRODUCT_KIND, kinds: PRODUCT_KINDS, help: "Određuje koja polja dobijate u sledećem koraku. Kasnije se može promeniti." },
    ],
    phaseInfo: { label: "Novi proizvod", current: 1, total: 3 },
    submitLabel: "Sačuvaj i nastavi",
    cancelUrl: "/admin/proizvodi",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Proizvodi", url: "/admin/proizvodi" },
      { label: "Novi proizvod", url: null },
    ],
  };
}

// ---------------------------------------------------------------------------
// Single-shot edit form (post-creation) - keeps everything in one place, unlike
// the phased creation flow. Kept separate from phase 1 above since their shape
// diverged once phase 1 got trimmed down.
// ---------------------------------------------------------------------------
export function prepareProductFormData(product, { categoryOptions = [], tagOptions = [], productOptions = [], serviceOptions = [], postOptions = [] } = {}) {
  const values = product;

  const fields = [
    { name: "name", label: "Naziv", type: "text", required: true, width: 6, value: values.name },
    { name: "sku", label: "SKU (šifra proizvoda)", type: "text", required: true, width: 6, value: values.sku, help: "Jedinstvena šifra - model/kataloški broj." },
    { name: "shortDescription", label: "Kratak opis", type: "textarea", rows: 2, width: 12, value: values.shortDescription, help: "Najviše 300 karaktera." },
    { name: "longDescription", label: "Dugi opis", type: "content-blocks", width: 12, value: values.longDescription || [], blockTypes: BLOG_BLOCK_TYPES },
    {
      name: "categories",
      label: "Kategorije",
      type: "multiselect",
      width: 6,
      value: (values.categories || []).map((c) => (typeof c === "object" ? c.id ?? c._id?.toString() : c)),
      options: categoryOptions.map((c) => ({ value: c.id, label: c.naziv })),
    },
    {
      name: "tags",
      label: "Tagovi",
      type: "multiselect",
      width: 6,
      value: (values.tags || []).map((t) => (typeof t === "object" ? t.id ?? t._id?.toString() : t)),
      options: tagOptions.map((t) => ({ value: t.id, label: t.naziv })),
    },
    variationsField(values, "Bar jedna varijanta je potrebna da bi artikal bio objavljen."),
    {
      name: "faq",
      label: "Česta pitanja",
      type: "repeater",
      width: 12,
      value: values.faq || [],
      addLabel: "Dodaj pitanje",
      itemFields: [
        { name: "question", label: "Pitanje", type: "text", required: true },
        { name: "answer", label: "Odgovor", type: "textarea", required: true },
      ],
    },
    {
      name: "relatedProducts",
      label: "Slični proizvodi",
      type: "multiselect",
      width: 6,
      value: (values.relatedProducts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
      options: productOptions.map((p) => ({ value: p.id, label: p.naziv })),
      help: "Ako ostane prazno, sajt sam prikazuje artikle iz iste kategorije.",
    },
    {
      name: "crossSellProducts",
      label: "Uz ovo ide",
      type: "multiselect",
      width: 6,
      value: (values.crossSellProducts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
      options: productOptions.map((p) => ({ value: p.id, label: p.naziv })),
      help: "Dodaci koji se nude uz ovaj artikal: na njegovoj stranici, u korpi i u podsetniku korpe.",
    },
    ...(FEATURES.booking ? [{
      name: "relatedServices",
      label: "Koristi se u terapijama",
      type: "multiselect",
      width: 6,
      value: (values.relatedServices || []).map((s) => (typeof s === "object" ? s.id ?? s._id?.toString() : s)),
      options: serviceOptions.map((s) => ({ value: s.id, label: s.naziv })),
      help: "Terapije u kojima se ovaj proizvod koristi ili preporučuje - prikazuje se na stranici proizvoda i na stranici svake izabrane terapije.",
    }] : []),
    {
      name: "relatedPosts",
      label: "Povezani blog postovi",
      type: "multiselect",
      width: 12,
      value: (values.relatedPosts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
      options: postOptions.map((p) => ({ value: p.id, label: p.naslov })),
      help: "Postovi koji pominju ili preporučuju ovaj proizvod - prikazuje se u sekciji 'Iz našeg bloga' na stranici proizvoda.",
    },
    {
      name: "productImage",
      label: "Glavna slika",
      type: "file",
      accept: "image/*",
      required: false,
      width: 6,
      preview: imagePreviewUrl(values.image),
    },
    { name: "imageDesc", label: "Opis slike (alt tekst)", type: "text", width: 6, required: true, value: values.image?.imgDesc || "" },
    { name: "brand", label: "Brend (proizvođač)", type: "text", width: 6, value: values.brand || "", help: "Npr. Herbalife. Upisuje se u podatke koje čitaju Google i AI pretraživači; ako ostane prazno, brend se ne navodi." },
    {
      name: "badge",
      label: "Oznaka",
      type: "select",
      width: 6,
      value: values.badge || "none",
      options: [
        { value: "none", label: "Bez oznake" },
        { value: "featured", label: "Istaknuto" },
        { value: "sale", label: "Na akciji" },
      ],
      help: "Prikazuje se kao značka na kartici proizvoda i određuje da li se proizvod pojavljuje u odgovarajućoj sekciji na naslovnoj strani prodavnice.",
    },
    {
      name: "shippingClass",
      label: "Način dostave",
      type: "select",
      width: 6,
      value: values.shippingClass || "standard",
      options: [
        { value: "standard", label: "Redovna pošta" },
        { value: "freight", label: "Veliki/težak artikal (cena dostave se procenjuje ručno)" },
      ],
      help: "Za velike ili teške uređaje koji se ne mogu poslati redovnom poštom - kupac neće dobiti automatsku cenu dostave, admin je unosi ručno pre potvrde porudžbine.",
    },
    {
      name: "priceOnRequest",
      label: "Cena na upit",
      type: "checkbox",
      width: 6,
      value: values.priceOnRequest,
      help: "Za artikle čiju cenu ne možemo garantovati unapred (npr. jako promenljiv trošak transporta) - umesto cene i dugmeta 'Dodaj u korpu', sajt prikazuje 'Cena na upit' i vezu ka kontakt formi. Prodaja se onda evidentira ručno kroz Porudžbine → Ručno kreiranje, sa cenom koju uneseš u tom trenutku.",
    },
    {
      name: "madeToOrder",
      label: "Dostupno po narudžbini",
      type: "checkbox",
      width: 6,
      value: values.madeToOrder,
      help: "Artikal se ne drži na lageru već se naručuje/pravi po zahtevu. Kad varijanta nema stanja, sajt umesto 'Nema na stanju' prikazuje 'Dostupno po narudžbini' i dugme 'Pošalji upit' (kontakt forma unapred popunjena nazivom artikla). Varijante koje imaju stanja i dalje se kupuju normalno kroz korpu.",
    },
    { name: "isActive", label: "Aktivan", type: "checkbox", width: 6, value: values.isActive },
  ];

  // "Povezano: ..." banner shown above the form - same pluralization convention
  // as post.controller.js's editPostForm (which builds the mirror-image summary
  // for a blog post: how many products/services reference IT).
  const relatedProductCount = (values.relatedProducts || []).length;
  const relatedServiceCount = (values.relatedServices || []).length;
  const relatedPostCount = (values.relatedPosts || []).length;
  const relatedSummary = [
    relatedProductCount ? `${relatedProductCount} povezan${relatedProductCount === 1 ? "" : "ih"} proizvod${relatedProductCount === 1 ? "" : "a"}` : null,
    relatedServiceCount ? `${relatedServiceCount} povezan${relatedServiceCount === 1 ? "a" : "ih"} usluga` : null,
    relatedPostCount ? `${relatedPostCount} povezan${relatedPostCount === 1 ? "" : "ih"} post${relatedPostCount === 1 ? "" : "ova"}` : null,
  ].filter(Boolean);

  // The edit form is long, so it is split into steps like the blog post form (applyFormSteps ->
  // public/js/admin-form-steps.js). Fields are first put in step order, then each step is marked at
  // its first field. Without JavaScript the steps are plain titled sections.
  const STEP_ORDER = [
    "name", "sku", "brand", "shortDescription",
    "longDescription", "faq",
    "categories", "tags",
    "variations", "shippingClass", "priceOnRequest", "madeToOrder",
    "relatedProducts", "crossSellProducts", "relatedServices", "relatedPosts",
    "productImage", "imageDesc", "badge", "isActive",
  ];
  const rank = (name) => {
    const i = STEP_ORDER.indexOf(name);
    return i === -1 ? STEP_ORDER.length : i;
  };
  const ordered = foldDelivery(fields, values)
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f.name) - rank(b.f.name) || a.i - b.i)
    .map(({ f }) => f);
  const stepped = applyFormSteps(ordered, [
    { title: "Osnovno" },
    { title: "Opis i pitanja", first: "longDescription" },
    { title: "Kategorije i oznake", first: "categories" },
    { title: "Varijante i prodaja", first: "variations" },
    { title: "Povezani sadržaj", first: "relatedProducts" },
    { title: "Slika i objava", first: "productImage" },
  ]);

  return {
    formAction: `/admin/proizvodi/${product.id}`,
    formEnctype: "multipart/form-data",
    isEdit: true,
    fields: stepped.fields,
    stepped: stepped.stepped,
    relatedSummary,
    submitLabel: "Sačuvaj izmene",
    cancelUrl: "/admin/proizvodi",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Proizvodi", url: "/admin/proizvodi" },
      { label: "Izmena", url: null },
    ],
  };
}

// ---------------------------------------------------------------------------
// Phase 2: variations + content + media - everything needed to actually
// describe and sell the product. Variations are the one thing still required
// (a product can't be published without at least one).
// ---------------------------------------------------------------------------
export function prepareProductDetailsMediaStepData(product, { categoryOptions = [], tagOptions = [] } = {}) {
  const fields = [
    {
      name: "categories",
      label: "Kategorije",
      type: "multiselect",
      width: 6,
      value: (product.categories || []).map((c) => (typeof c === "object" ? c.id ?? c._id?.toString() : c)),
      options: categoryOptions.map((c) => ({ value: c.id, label: c.naziv })),
    },
    {
      name: "tags",
      label: "Tagovi",
      type: "multiselect",
      width: 6,
      value: (product.tags || []).map((t) => (typeof t === "object" ? t.id ?? t._id?.toString() : t)),
      options: tagOptions.map((t) => ({ value: t.id, label: t.naziv })),
    },
    { name: "shortDescription", label: "Kratak opis", type: "textarea", rows: 2, width: 12, value: product.shortDescription || "", help: "Najviše 300 karaktera." },
    { name: "longDescription", label: "Dugi opis", type: "content-blocks", width: 12, value: product.longDescription || [], blockTypes: BLOG_BLOCK_TYPES },
    variationsField(product, "Bar jedna varijanta je potrebna da bi artikal bio objavljen."),
    {
      name: "productImage",
      label: "Glavna slika",
      type: "file",
      accept: "image/*",
      required: !product.image,
      width: 6,
      preview: imagePreviewUrl(product.image),
      help: "Obavezna da bi proizvod mogao biti objavljen u koraku 3.",
    },
    { name: "imageDesc", label: "Opis slike (alt tekst)", type: "text", width: 6, required: !!product.image || undefined, value: product.image?.imgDesc || "" },
  ];

  return {
    formAction: `/admin/proizvodi/${product.id}/dodavanje/detalji`,
    formEnctype: "multipart/form-data",
    isEdit: false,
    fields,
    phaseInfo: { label: `Novi proizvod - ${product.name}`, current: 2, total: 3 },
    submitLabel: "Sačuvaj i nastavi",
    cancelUrl: `/admin/proizvodi/detalji/${product.id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Proizvodi", url: "/admin/proizvodi" },
      { label: product.name, url: null },
      { label: "Detalji i medija", url: null },
    ],
  };
}

// ---------------------------------------------------------------------------
// Phase 3: SEO + remaining optional bits + publish
// ---------------------------------------------------------------------------
export function prepareProductSeoPublishStepData(product, { productOptions = [], serviceOptions = [], postOptions = [] } = {}) {
  const fields = [
    {
      name: "seoKeywordsCsv",
      label: "Ključne reči (odvojene zarezom)",
      type: "text",
      width: 12,
      value: (product.seoKeywords || []).join(", "),
    },
    {
      name: "relatedProducts",
      label: "Slični proizvodi",
      type: "multiselect",
      width: 6,
      value: (product.relatedProducts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
      options: productOptions.map((p) => ({ value: p.id, label: p.naziv })),
      help: "Ako ostane prazno, sajt sam prikazuje artikle iz iste kategorije.",
    },
    {
      name: "crossSellProducts",
      label: "Uz ovo ide",
      type: "multiselect",
      width: 6,
      value: (product.crossSellProducts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
      options: productOptions.map((p) => ({ value: p.id, label: p.naziv })),
      help: "Dodaci koji se nude uz ovaj artikal: na njegovoj stranici, u korpi i u podsetniku korpe.",
    },
    ...(FEATURES.booking ? [{
      name: "relatedServices",
      label: "Koristi se u terapijama",
      type: "multiselect",
      width: 6,
      value: (product.relatedServices || []).map((s) => (typeof s === "object" ? s.id ?? s._id?.toString() : s)),
      options: serviceOptions.map((s) => ({ value: s.id, label: s.naziv })),
      help: "Terapije u kojima se ovaj proizvod koristi ili preporučuje - prikazuje se na stranici proizvoda i na stranici svake izabrane terapije.",
    }] : []),
    {
      name: "relatedPosts",
      label: "Povezani blog postovi",
      type: "multiselect",
      width: 12,
      value: (product.relatedPosts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
      options: postOptions.map((p) => ({ value: p.id, label: p.naslov })),
      help: "Postovi koji pominju ili preporučuju ovaj proizvod - prikazuje se u sekciji 'Iz našeg bloga' na stranici proizvoda.",
    },
    {
      name: "faq",
      label: "Česta pitanja",
      type: "repeater",
      width: 12,
      value: product.faq || [],
      addLabel: "Dodaj pitanje",
      itemFields: [
        { name: "question", label: "Pitanje", type: "text", required: true },
        { name: "answer", label: "Odgovor", type: "textarea", required: true },
      ],
    },
    { name: "brand", label: "Brend (proizvođač)", type: "text", width: 6, value: product.brand || "", help: "Npr. Herbalife. Upisuje se u podatke koje čitaju Google i AI pretraživači; ako ostane prazno, brend se ne navodi." },
    {
      name: "badge",
      label: "Oznaka",
      type: "select",
      width: 6,
      value: product.badge || "none",
      options: [
        { value: "none", label: "Bez oznake" },
        { value: "featured", label: "Istaknuto" },
        { value: "sale", label: "Na akciji" },
      ],
      help: "Prikazuje se kao značka na kartici proizvoda i određuje da li se proizvod pojavljuje u odgovarajućoj sekciji na naslovnoj strani prodavnice.",
    },
    {
      name: "shippingClass",
      label: "Način dostave",
      type: "select",
      width: 6,
      value: product.shippingClass || "standard",
      options: [
        { value: "standard", label: "Redovna pošta" },
        { value: "freight", label: "Veliki/težak artikal (cena dostave se procenjuje ručno)" },
      ],
      help: "Za velike ili teške uređaje koji se ne mogu poslati redovnom poštom - kupac neće dobiti automatsku cenu dostave, admin je unosi ručno pre potvrde porudžbine.",
    },
    {
      name: "priceOnRequest",
      label: "Cena na upit",
      type: "checkbox",
      width: 6,
      value: false,
      help: "Za artikle čiju cenu ne možemo garantovati unapred (npr. jako promenljiv trošak transporta) - umesto cene i dugmeta 'Dodaj u korpu', sajt prikazuje 'Cena na upit' i vezu ka kontakt formi. Prodaja se onda evidentira ručno kroz Porudžbine → Ručno kreiranje, sa cenom koju uneseš u tom trenutku.",
    },
    {
      name: "madeToOrder",
      label: "Dostupno po narudžbini",
      type: "checkbox",
      width: 6,
      value: false,
      help: "Artikal se ne drži na lageru već se naručuje/pravi po zahtevu. Kad varijanta nema stanja, sajt umesto 'Nema na stanju' prikazuje 'Dostupno po narudžbini' i dugme 'Pošalji upit' (kontakt forma unapred popunjena nazivom artikla). Varijante koje imaju stanja i dalje se kupuju normalno kroz korpu.",
    },
    {
      name: "isActive",
      label: "Objavi proizvod odmah",
      type: "checkbox",
      width: 6,
      value: true,
      help: "Ostavite neoznačeno da sačuvate kao nacrt i objavite kasnije iz izmene proizvoda.",
    },
  ];

  return {
    formAction: `/admin/proizvodi/${product.id}/dodavanje/seo`,
    formEnctype: "application/x-www-form-urlencoded",
    formMethod: "POST",
    isEdit: false,
    fields: foldDelivery(fields, product),
    phaseInfo: { label: `Novi proizvod - ${product.name}`, current: 3, total: 3 },
    submitLabel: "Sačuvaj",
    cancelUrl: `/admin/proizvodi/detalji/${product.id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Proizvodi", url: "/admin/proizvodi" },
      { label: product.name, url: null },
      { label: "SEO i objava", url: null },
    ],
  };
}

export function prepareProductSeoFormData(product) {
  return {
    formAction: `/admin/proizvodi/${product.id}/seo`,
    isEdit: true,
    fields: [
      {
        name: "seoKeywordsCsv",
        label: "Ključne reči (odvojene zarezom)",
        type: "text",
        width: 12,
        value: (product.seoKljucneReci || []).join(", "),
      },
    ],
    submitLabel: "Sačuvaj SEO podatke",
    cancelUrl: `/admin/proizvodi/detalji/${product.id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Proizvodi", url: "/admin/proizvodi" },
      { label: product.naziv, url: `/admin/proizvodi/detalji/${product.id}` },
      { label: "SEO", url: null },
    ],
  };
}

export default {
  prepareProductListData,
  prepareProductDetailsData,
  prepareProductCreateStep1Data,
  prepareProductFormData,
  prepareProductDetailsMediaStepData,
  prepareProductSeoPublishStepData,
  prepareProductSeoFormData,
};