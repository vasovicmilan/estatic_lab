import { formatMoney } from "../../../utils/price.util.js";
import { applyFormSteps } from "../../../utils/form-steps.util.js";
import { sessionsLabel } from "../../../utils/plural.util.js";
import { renderImage, imagePreviewUrl } from "../../../utils/html.util.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
export const SORT_MAP = {
  naziv: "name",
  cena: "totalPrice",
  najbolji: "isBest",
  aktivan: "isActive",
  kreiran: "createdAt",
};

export function preparePackageListData(result, query = {}, { categoryOptions = [] } = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "slika", label: "Slika", type: "image" },
      { key: "naziv", label: "Naziv" },
      { key: "stavke", label: "Usluge u paketu" },
      { key: "cena", label: "Cena" },
      { key: "najbolji", label: "Najbolji izbor" },
      { key: "aktivan", label: "Aktivan" },
      { key: "kreiran", label: "Kreiran" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/paketi/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/paketi/izmena/", icon: "pencil" },
      { type: "custom", url: "/admin/paketi/", idKey: "id", subPath: "seo", icon: "search", label: "SEO" },
      { type: "deactivate", url: "/admin/paketi/", suffix: "/deaktivacija", label: "Deaktiviraj", icon: "eye-slash" },
      { type: "delete", url: "/admin/paketi/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/paketi", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Paketi", url: null },
    ],
    topbar: {
      createUrl: "/admin/paketi/dodavanje",
      createLabel: "Novi paket",
      searchUrl: "/admin/paketi/pretraga",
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
            { value: "false", label: "Neaktivni" },
          ],
        },
        {
          type: "select",
          name: "category",
          label: "Kategorija",
          value: query.category || "",
          options: [{ value: "", label: "Sve kategorije" }, ...categoryOptions.map((c) => ({ value: c.id, label: c.naziv }))],
        },
      ],
    },
  };
}

export function preparePackageDetailsData(pkg) {
  return {
    backUrl: "/admin/paketi",
    editUrl: `/admin/paketi/izmena/${pkg.id}`,
    galleryUrl: `/admin/paketi/${pkg.id}/galerija`,
    seoUrl: `/admin/paketi/${pkg.id}/seo`,
    sections: [
      {
        title: "Osnovni podaci",
        type: "table",
        rows: [
          { label: "Naziv", value: pkg.naziv },
          { label: "Slug", value: pkg.slug },
          { label: "Kratak opis", value: pkg.kratakOpis || "-" },
          { label: "Opis", value: pkg.opis },
        ],
      },
      {
        title: "Slika",
        type: "custom",
        content: pkg.slika ? renderImage(pkg.slika.url, pkg.slika.alt, { width: 200, className: "img-fluid rounded" }) : "Nema slike",
      },
      ...(pkg.galerija && pkg.galerija.length > 0
        ? [
            {
              title: "Galerija",
              type: "custom",
              content: pkg.galerija
                .map((img) => renderImage(img.url, img.alt, { width: 120, className: "img-fluid rounded me-2 mb-2" }))
                .join(""),
            },
          ]
        : []),
      {
        title: "Usluge u paketu",
        type: "table",
        rows: pkg.stavke.map((s) => ({ label: `${s.usluga.naziv} - ${s.varijanta.naziv}`, value: sessionsLabel(s.brojSeansi) })),
      },
      {
        title: "FAQ",
        type: "table",
        rows: pkg.faq.map((f) => ({ label: f.pitanje, value: f.odgovor })),
      },
    ],
    sidebar: [
      {
        title: "Cena",
        type: "table",
        rows: [
          { label: "Cena", value: formatMoney(pkg.cena) },
          { label: "Stara cena", value: pkg.staraCena ? formatMoney(pkg.staraCena) : "-" },
          { label: "Ukupno trajanje", value: pkg.ukupnoTrajanje || "-" },
          { label: "Oznaka", value: pkg.oznaka || "-" },
          { label: "Najbolji izbor", value: pkg.najbolji ? "Da" : "Ne" },
          { label: "Aktivan", value: pkg.aktivan ? "Da" : "Ne" },
        ],
      },
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Kreiran", value: pkg.vreme.kreiran },
          { label: "Ažuriran", value: pkg.vreme.azuriran },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Paketi", url: "/admin/paketi" },
      { label: pkg.naziv, url: null },
    ],
  };
}

export function preparePackageFormData(pkg = null, { variantOptions = [], categoryOptions = [], tagOptions = [] } = {}) {
  const isEdit = !!pkg;
  const values = isEdit
    ? pkg
    : {
        name: "",
        description: "",
        shortDescription: "",
        items: [],
        totalPrice: 0,
        basePrice: null,
        totalPriceEur: null,
        basePriceEur: null,
        totalDuration: null,
        badge: "",
        isBest: false,
        order: 0,
        categories: [],
        tags: [],
        faq: [],
        isActive: true,
      };

  const fields = [{ name: "name", label: "Naziv", type: "text", required: true, width: isEdit ? 6 : 12, value: values.name }];

  if (isEdit) {
    fields.push({
      name: "slug",
      label: "Slug",
      type: "text",
      required: true,
      width: 6,
      value: values.slug,
      help: "Menjajte pažljivo - postojeći linkovi ka ovom paketu mogu prestati da rade.",
    });
  }

  fields.push(
    { name: "description", label: "Opis", type: "textarea", rows: 4, required: true, width: 12, value: values.description },
    { name: "shortDescription", label: "Kratak opis", type: "textarea", rows: 2, width: 12, value: values.shortDescription, help: "Najviše 300 karaktera." },
    {
      name: "items",
      label: "Usluge u paketu",
      type: "repeater",
      width: 12,
      // each row's "variantKey" encodes both service and the exact variant as
      // "serviceId::servicePackageId" - the flattened list is the only clean way
      // to offer "pick a specific variant" without a cascading select the repeater
      // widget doesn't support. The controller splits this back apart on submit.
      value: (values.items || []).map((item) => ({
        variantKey: item.service && item.servicePackageId ? `${item.service}::${item.servicePackageId}` : "",
        sessions: item.sessions,
      })),
      addLabel: "Dodaj uslugu u paket",
      help: "Izaberite tačno određenu varijantu - različite varijante iste usluge mogu imati različitu cenu, pa paket mora biti vezan za tačno jednu.",
      itemFields: [
        { name: "variantKey", label: "Usluga i varijanta", type: "select", required: true, options: variantOptions },
        { name: "sessions", label: "Broj seansi", type: "number", min: 1, value: 1, required: true },
      ],
    },
    { name: "totalPrice", label: "Cena", type: "number", required: true, min: 0, step: "0.01", width: 6, value: values.totalPrice },
    { name: "basePrice", label: "Stara cena (opciono)", type: "number", min: 0, step: "0.01", width: 6, value: values.basePrice },
    { name: "totalPriceEur", label: "Cena u evrima (opciono - samo prikaz uz cenu)", type: "number", min: 0, step: "0.01", width: 6, value: values.totalPriceEur },
    { name: "basePriceEur", label: "Stara cena u evrima (opciono)", type: "number", min: 0, step: "0.01", width: 6, value: values.basePriceEur },
    { name: "totalDuration", label: "Ukupno trajanje (min, opciono)", type: "number", min: 0, width: 6, value: values.totalDuration },
    { name: "badge", label: "Oznaka (npr. 'Popularno')", type: "text", width: 6, value: values.badge },
    { name: "order", label: "Redosled prikaza", type: "number", min: 0, width: 6, value: values.order },
    { name: "isBest", label: "Istakni kao najbolju opciju", type: "checkbox", width: 6, value: values.isBest },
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
      name: "packageImage",
      label: "Slika",
      type: "file",
      accept: "image/*",
      required: !isEdit,
      width: 6,
      preview: isEdit ? imagePreviewUrl(values.image) : null,
    },
    { name: "imageDesc", label: "Opis slike (alt tekst)", type: "text", width: 6, required: true, value: values.image?.imgDesc || "" },
    { name: "isActive", label: "Aktivan", type: "checkbox", width: 6, value: values.isActive }
  );

  const stepped = applyFormSteps(fields, [
    { title: "Osnovno" },
    { title: "Stavke i cena", first: "items" },
    { title: "Kategorije i oznake", first: "categories" },
    { title: "Pitanja (FAQ)", first: "faq" },
    { title: "Slika i status", first: "packageImage" },
  ]);

  return {
    formAction: isEdit ? `/admin/paketi/${pkg.id}` : "/admin/paketi",
    formEnctype: "multipart/form-data",
    isEdit,
    fields: stepped.fields,
    stepped: stepped.stepped,
    submitLabel: isEdit ? "Sačuvaj izmene" : "Kreiraj paket",
    cancelUrl: "/admin/paketi",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Paketi", url: "/admin/paketi" },
      { label: isEdit ? "Izmena" : "Novi paket", url: null },
    ],
  };
}

/**
 * SEO forma paketa (samo ključne reči) - generički admin/_form.ejs, isto kao
 * prepareServiceSeoFormData / prepareProductSeoFormData.
 * @param {object} pkg  sirov paket iz packageService.getPackageByIdRaw
 */
export function preparePackageSeoFormData(pkg) {
  const id = String(pkg._id || pkg.id);
  return {
    formAction: `/admin/paketi/${id}/seo`,
    isEdit: true,
    fields: [
      {
        name: "seoTitle",
        label: "SEO naslov (Google rezultat)",
        type: "text",
        width: 12,
        value: pkg.seoTitle || "",
        help: "Do 70 karaktera. Prazno = koristi se naziv paketa.",
      },
      {
        name: "seoDescription",
        label: "SEO opis (Google rezultat)",
        type: "textarea",
        rows: 3,
        width: 12,
        value: pkg.seoDescription || "",
        help: "Do 160 karaktera. Prazno = koristi se kratak opis paketa.",
      },
      {
        name: "seoKeywordsCsv",
        label: "Ključne reči (odvojene zarezom)",
        type: "text",
        width: 12,
        value: (pkg.seoKeywords || []).join(", "),
        help: "Koriste se u meta tagovima za pretraživače; ne prikazuju se posetiocima.",
      },
    ],
    submitLabel: "Sačuvaj SEO podatke",
    cancelUrl: `/admin/paketi/detalji/${id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Paketi", url: "/admin/paketi" },
      { label: pkg.name, url: `/admin/paketi/detalji/${id}` },
      { label: "SEO", url: null },
    ],
  };
}

export default { preparePackageListData, preparePackageDetailsData, preparePackageFormData, preparePackageSeoFormData };