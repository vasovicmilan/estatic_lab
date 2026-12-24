import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
import { renderImage, imagePreviewUrl } from "../../../utils/html.util.js";
import { applyFormSteps } from "../../../utils/form-steps.util.js";
export const SORT_MAP = {
  naziv: "name",
  istaknuto: "highlight",
  aktivna: "isActive",
  kreirana: "createdAt",
};

export function prepareServiceListData(result, query = {}, { categoryOptions = [] } = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "slika", label: "Slika", type: "image" },
      { key: "naziv", label: "Naziv" },
      { key: "kategorije", label: "Kategorije" },
      { key: "cena", label: "Cena" },
      { key: "brojVarijanti", label: "Varijante" },
      { key: "istaknuto", label: "Istaknuto" },
      { key: "aktivna", label: "Aktivna" },
      { key: "kreirana", label: "Kreirana" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/usluge/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/usluge/izmena/", icon: "pencil" },
      { type: "custom", url: "/admin/usluge/", idKey: "id", subPath: "seo", icon: "search", label: "SEO" },
      { type: "deactivate", url: "/admin/usluge/", suffix: "/deaktivacija", label: "Deaktiviraj", icon: "eye-slash" },
      { type: "delete", url: "/admin/usluge/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/usluge", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Usluge", url: null },
    ],
    topbar: {
      createUrl: "/admin/usluge/dodavanje",
      createLabel: "Nova usluga",
      searchUrl: "/admin/usluge/pretraga",
      search: query.search || "",
      filters: [
        {
          type: "select",
          name: "category",
          label: "Kategorija",
          value: query.category || "",
          options: [{ value: "", label: "Sve kategorije" }, ...categoryOptions.map((c) => ({ value: c.id, label: c.naziv }))],
        },
        {
          type: "select",
          name: "isActive",
          label: "Status",
          value: query.isActive || "",
          options: [
            { value: "", label: "Svi" },
            { value: "true", label: "Aktivne" },
            { value: "false", label: "Neaktivne (nacrti)" },
          ],
        },
      ],
    },
  };
}

export function prepareServiceDetailsData(service, { employeeCount = 0 } = {}) {
  return {
    backUrl: "/admin/usluge",
    editUrl: `/admin/usluge/izmena/${service.id}`,
    galleryUrl: `/admin/usluge/${service.id}/galerija`,
    sections: [
      {
        title: "Osnovni podaci",
        type: "table",
        rows: [
          { label: "Naziv", value: service.naziv },
          { label: "Slug", value: service.slug },
          { label: "Kratak opis", value: service.kratakOpis || "-" },
          { label: "Kategorije", value: service.kategorije.join(", ") || "-" },
          { label: "Tagovi", value: service.tagovi.join(", ") || "-" },
          { label: "Resursi (deljeni kapacitet)", value: service.resursi?.length ? service.resursi.join(", ") : "Nema - koristi se samo dostupnost zaposlenog" },
          { label: "Podrazumevano trajanje", value: service.trajanjePodrazumevano },
        ],
      },
      {
        title: "Slika",
        type: "custom",
        content: service.slika ? renderImage(service.slika.url, service.slika.alt, { width: 200, className: "img-fluid rounded" }) : "Nema slike",
      },
      ...(service.galerija && service.galerija.length > 0
        ? [
            {
              title: "Galerija",
              type: "custom",
              content: service.galerija
                .map((img) => renderImage(img.url, img.alt, { width: 120, className: "img-fluid rounded me-2 mb-2" }))
                .join(""),
            },
          ]
        : []),
      {
        title: "Varijante (paketi usluge)",
        type: "variants",
        variants: service.varijante,
      },
      {
        title: "Karakteristike",
        type: "list",
        items: service.karakteristike.map((f) => f.naziv),
      },
      ...(service.povezaniProizvodi?.length
        ? [
            {
              title: "Preporučeni preparati",
              type: "list",
              items: service.povezaniProizvodi.map((p) => p.naziv),
            },
          ]
        : []),
      {
        title: "FAQ",
        type: "table",
        rows: service.faq.map((f) => ({ label: f.pitanje, value: f.odgovor })),
      },
    ],
    sidebar: [
      {
        title: "Status",
        type: "table",
        rows: [
          { label: "Istaknuto", value: service.istaknuto ? "Da" : "Ne" },
          { label: "Aktivna", value: service.aktivna ? "Da" : "Ne (nacrt)" },
          // count comes from Employee.services (see serviceDetails controller) -
          // Service no longer stores its own employees list, see employee.model.js
          { label: "Broj terapeuta", value: employeeCount },
        ],
      },
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Kreirana", value: service.vreme.kreirana },
          { label: "Ažurirana", value: service.vreme.azurirana },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Usluge", url: "/admin/usluge" },
      { label: service.naziv, url: null },
    ],
  };
}

// Koraci forme za izmenu: redosled polja u svakom koraku je redosled prikaza.
const EDIT_STEPS = [
  { title: "Osnovno", names: ["name", "shortDescription", "longDescription", "ctaText"] },
  { title: "Varijante i cene", names: ["packages", "defaultDuration"] },
  { title: "Karakteristike i pitanja", names: ["features", "comparisonColumnsCsv", "comparisonTable", "faq"] },
  { title: "Kategorije i resursi", names: ["categories", "tags", "resources"] },
  { title: "Povezani sadržaj", names: ["relatedProducts", "relatedPosts", "equipmentNoteText", "equipmentNoteButtonText", "equipmentNoteButtonUrl"] },
  { title: "Slika i objava", names: ["serviceImage", "imageDesc", "highlight", "isActive"] },
];

function orderIntoSteps(fields) {
  const order = EDIT_STEPS.flatMap((step) => step.names);
  // polje koje nije navedeno ide na kraj, da se nikad ne izgubi iz forme
  const rank = (name) => (order.includes(name) ? order.indexOf(name) : order.length);
  const ordered = [...fields].sort((a, b) => rank(a.name) - rank(b.name));
  return applyFormSteps(ordered, EDIT_STEPS.map(({ title, names }) => ({ title, first: names[0] })));
}

// ---------------------------------------------------------------------------
// Phase 1: core info + image
// ---------------------------------------------------------------------------
export function prepareServiceFormData(service = null, { categoryOptions = [], tagOptions = [], resourceOptions = [], productOptions = [], postOptions = [] } = {}) {
  const isEdit = !!service;
  const values = isEdit
    ? service
    : {
      name: "",
      shortDescription: "",
      longDescription: "",
      categories: [],
      tags: [],
      resources: [],
      defaultDuration: 60,
      highlight: false,
      ctaText: "Zakaži termin",
    };

  const fields = [{ name: "name", label: "Naziv", type: "text", required: true, width: isEdit ? 6 : 12, value: values.name }];

  fields.push(
    { name: "shortDescription", label: "Kratak opis", type: "textarea", rows: 2, width: 12, value: values.shortDescription, help: "Najviše 300 karaktera." },
    { name: "longDescription", label: "Dugi opis", type: "textarea", rows: 5, width: 12, value: values.longDescription },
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
      name: "resources",
      label: "Resursi (deljeni kapacitet)",
      type: "multiselect",
      width: 6,
      value: (values.resources || []).map((r) => (typeof r === "object" ? r.id ?? r._id?.toString() : r)),
      options: resourceOptions.map((r) => ({
        value: r.id,
        label: r.aktivan ? `${r.naziv} (kapacitet: ${r.kapacitet})` : `${r.naziv} (NEAKTIVAN)`,
      })),
      help: "Izaberite SVE fizičke stvari koje ova usluga zauzima istovremeno (npr. i ESMA aparat i sto na kom klijent leži). Sistem će sprečiti zakazivanje kad god bilo koji od izabranih resursa nema kapaciteta - čak i kad je zaposleni lično slobodan. Ostavite prazno ako usluga ne zahteva nikakav deljeni fizički resurs.",
    },
    { name: "defaultDuration", label: "Podrazumevano trajanje (min)", type: "number", min: 5, width: 6, value: values.defaultDuration },
    { name: "ctaText", label: "CTA tekst", type: "text", width: 6, value: values.ctaText },
    { name: "highlight", label: "Istakni ovu uslugu", type: "checkbox", width: 6, value: values.highlight }
  );

  // packages/features/comparison/faq/isActive only show on the single-shot EDIT
  // form now - first-time creation handles those across phases 2 and 3.
  if (isEdit) {
    fields.push(
      {
        name: "packages",
        label: "Varijante usluge",
        type: "repeater",
        width: 12,
        value: values.packages || [],
        addLabel: "Dodaj varijantu",
        help: "Usluga mora imati bar jednu varijantu (paket) za zakazivanje.",
        itemFields: [
          { name: "_id", type: "hidden" },
          { name: "name", label: "Naziv varijante", type: "text", required: true },
          { name: "sessions", label: "Broj seansi (1 za jednu posetu, >1 za paket seansi)", type: "number", min: 1, value: 1, required: true },
          { name: "duration", label: "Trajanje (min)", type: "number", min: 5, required: true },
          { name: "totalPrice", label: "Cena", type: "number", min: 0, step: "0.01", required: true },
          { name: "basePrice", label: "Stara cena (opciono - za precrtanu cenu)", type: "number", min: 0, step: "0.01" },
          { name: "totalPriceEur", label: "Cena u evrima (opciono - samo prikaz uz cenu)", type: "number", min: 0, step: "0.01" },
          { name: "basePriceEur", label: "Stara cena u evrima (opciono)", type: "number", min: 0, step: "0.01" },
          { name: "badge", label: "Oznaka (opciono, npr. NAJPOPULARNIJE)", type: "text" },
          { name: "order", label: "Redosled prikaza (manji broj = prikazuje se pre)", type: "number", min: 0, value: 0 },
          { name: "isBest", label: "Najbolja opcija (prikazuje se prva)", type: "select", value: "false", options: [{ value: "true", label: "Da" }, { value: "false", label: "Ne" }] },
          { name: "isActive", label: "Aktivna", type: "select", value: "true", options: [{ value: "true", label: "Aktivna" }, { value: "false", label: "Neaktivna" }] },
        ],
      },
      {
        name: "features",
        label: "Karakteristike",
        type: "repeater",
        width: 12,
        value: values.features || [],
        addLabel: "Dodaj karakteristiku",
        itemFields: [
          { name: "name", label: "Naziv", type: "text", required: true },
          { name: "description", label: "Opis", type: "textarea" },
        ],
      },
      { name: "comparisonColumnsCsv", label: "Kolone tabele poređenja (odvojene zarezom)", type: "text", width: 12, value: (values.comparisonColumns || []).join(", ") },
      {
        name: "comparisonTable",
        label: "Tabela poređenja",
        type: "comparison-table",
        width: 12,
        value: values.comparisonTable || [],
        columnsFieldName: "comparisonColumnsCsv",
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
        name: "relatedProducts",
        label: "Preporučeni preparati",
        type: "multiselect",
        width: 12,
        value: (values.relatedProducts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
        options: productOptions.map((p) => ({ value: p.id, label: p.naziv })),
        help: "Proizvodi koji se koriste u ovoj terapiji ili se preporučuju uz nju - prikazuje se na stranici usluge i na stranici svakog izabranog proizvoda.",
      },
      {
        name: "relatedPosts",
        label: "Povezani blog postovi",
        type: "multiselect",
        width: 12,
        value: (values.relatedPosts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
        options: postOptions.map((p) => ({ value: p.id, label: p.naslov })),
        help: "Postovi koji objašnjavaju ili porede ovu uslugu - prikazuje se u sekciji 'Iz našeg bloga' na stranici usluge.",
      },
      {
        name: "equipmentNoteText",
        label: "Napomena o opremi (za vlasnike salona)",
        type: "textarea",
        width: 12,
        value: values.equipmentNoteText || "",
        help: "Odvojeno od preporučenih preparata iznad - kratak tekst za vlasnike salona/klinika koji razmišljaju o profesionalnoj opremi. Prazno = sekcija se ne prikazuje.",
      },
      {
        name: "equipmentNoteButtonText",
        label: "Tekst dugmeta",
        type: "text",
        width: 6,
        value: values.equipmentNoteButtonText || "",
      },
      {
        name: "equipmentNoteButtonUrl",
        label: "Link ka opremi (npr. /prodavnica/kategorija/...)",
        type: "text",
        width: 6,
        value: values.equipmentNoteButtonUrl || "",
      }
    );
  }

  fields.push(
    {
      name: "serviceImage",
      label: "Glavna slika",
      type: "file",
      accept: "image/*",
      required: !isEdit,
      width: 6,
      preview: isEdit ? imagePreviewUrl(values.image) : null,
    },
    { name: "imageDesc", label: "Opis slike (alt tekst)", type: "text", width: 6, required: true, value: values.image?.imgDesc || "" }
  );

  if (isEdit) {
    fields.push({ name: "isActive", label: "Aktivna", type: "checkbox", width: 6, value: values.isActive });
  }

  const relatedSummary = isEdit
    ? [
        values.relatedProducts?.length ? `${values.relatedProducts.length} povezan${values.relatedProducts.length === 1 ? "" : "ih"} preparat${values.relatedProducts.length === 1 ? "" : "a"}` : null,
        values.relatedPosts?.length ? `${values.relatedPosts.length} povezan${values.relatedPosts.length === 1 ? "" : "ih"} post${values.relatedPosts.length === 1 ? "" : "ova"}` : null,
      ].filter(Boolean)
    : [];

  // Izmena je duga forma, pa je podeljena u korake kao kod artikala, paketa i bloga.
  // Kreiranje ostaje kako jeste - ono već ima svoje tri faze na serveru.
  const stepped = isEdit ? orderIntoSteps(fields) : { fields, stepped: false };

  return {
    formAction: isEdit ? `/admin/usluge/${service.id}` : "/admin/usluge/dodavanje",
    formEnctype: "multipart/form-data",
    isEdit,
    fields: stepped.fields,
    stepped: stepped.stepped,
    relatedSummary,
    phaseInfo: isEdit ? undefined : { label: "Nova usluga", current: 1, total: 3 },
    submitLabel: isEdit ? "Sačuvaj izmene" : "Sačuvaj i nastavi",
    cancelUrl: "/admin/usluge",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Usluge", url: "/admin/usluge" },
      { label: isEdit ? "Izmena" : "Nova usluga", url: null },
    ],
  };
}

// ---------------------------------------------------------------------------
// Phase 2: packages/variants
// ---------------------------------------------------------------------------
export function prepareServicePackagesStepData(service) {
  const fields = [
    {
      name: "packages",
      label: "Varijante usluge",
      type: "repeater",
      width: 12,
      value: service.packages || [],
      addLabel: "Dodaj varijantu",
      help: "Dodajte bar jednu varijantu (paket) - bez ovoga usluga ne može biti objavljena.",
      itemFields: [
        { name: "_id", type: "hidden" },
        { name: "name", label: "Naziv varijante", type: "text", required: true },
        { name: "sessions", label: "Broj seansi (1 za jednu posetu, >1 za paket seansi)", type: "number", min: 1, value: 1, required: true },
        { name: "duration", label: "Trajanje (min)", type: "number", min: 5, required: true },
        { name: "totalPrice", label: "Cena", type: "number", min: 0, step: "0.01", required: true },
        { name: "basePrice", label: "Stara cena (opciono - za precrtanu cenu)", type: "number", min: 0, step: "0.01" },
          { name: "totalPriceEur", label: "Cena u evrima (opciono - samo prikaz uz cenu)", type: "number", min: 0, step: "0.01" },
          { name: "basePriceEur", label: "Stara cena u evrima (opciono)", type: "number", min: 0, step: "0.01" },
        { name: "badge", label: "Oznaka (opciono, npr. NAJPOPULARNIJE)", type: "text" },
        { name: "order", label: "Redosled prikaza (manji broj = prikazuje se pre)", type: "number", min: 0, value: 0 },
        { name: "isBest", label: "Najbolja opcija (prikazuje se prva)", type: "select", value: "false", options: [{ value: "true", label: "Da" }, { value: "false", label: "Ne" }] },
        { name: "isActive", label: "Aktivna", type: "select", value: "true", options: [{ value: "true", label: "Aktivna" }, { value: "false", label: "Neaktivna" }] },
      ],
    },
  ];

  return {
    formAction: `/admin/usluge/${service.id}/dodavanje/paketi`,
    formEnctype: "application/x-www-form-urlencoded",
    formMethod: "POST",
    isEdit: false,
    fields,
    phaseInfo: { label: `Nova usluga - ${service.name}`, current: 2, total: 3 },
    submitLabel: "Sačuvaj i nastavi",
    cancelUrl: `/admin/usluge/detalji/${service.id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Usluge", url: "/admin/usluge" },
      { label: service.name, url: null },
      { label: "Varijante", url: null },
    ],
  };
}

// ---------------------------------------------------------------------------
// Phase 3: optional extras + publish
// ---------------------------------------------------------------------------
export function prepareServiceExtrasStepData(service, { productOptions = [] } = {}) {
  const fields = [
    {
      name: "features",
      label: "Karakteristike",
      type: "repeater",
      width: 12,
      value: service.features || [],
      addLabel: "Dodaj karakteristiku",
      itemFields: [
        { name: "name", label: "Naziv", type: "text", required: true },
        { name: "description", label: "Opis", type: "textarea" },
      ],
    },
    { name: "comparisonColumnsCsv", label: "Kolone tabele poređenja (odvojene zarezom)", type: "text", width: 12, value: (service.comparisonColumns || []).join(", ") },
    {
      name: "comparisonTable",
      label: "Tabela poređenja",
      type: "comparison-table",
      width: 12,
      value: service.comparisonTable || [],
      columnsFieldName: "comparisonColumnsCsv",
    },
    {
      name: "faq",
      label: "Česta pitanja",
      type: "repeater",
      width: 12,
      value: service.faq || [],
      addLabel: "Dodaj pitanje",
      itemFields: [
        { name: "question", label: "Pitanje", type: "text", required: true },
        { name: "answer", label: "Odgovor", type: "textarea", required: true },
      ],
    },
    {
      name: "relatedProducts",
      label: "Preporučeni preparati",
      type: "multiselect",
      width: 12,
      value: (service.relatedProducts || []).map((p) => (typeof p === "object" ? p.id ?? p._id?.toString() : p)),
      options: productOptions.map((p) => ({ value: p.id, label: p.naziv })),
      help: "Proizvodi koji se koriste u ovoj terapiji ili se preporučuju uz nju - prikazuje se na stranici usluge i na stranici svakog izabranog proizvoda.",
    },
    { name: "highlight", label: "Istakni ovu uslugu", type: "checkbox", width: 6, value: service.highlight },
    {
      name: "isActive",
      label: "Objavi uslugu odmah",
      type: "checkbox",
      width: 6,
      value: true,
      help: "Ostavite neoznačeno da sačuvate kao nacrt i objavite kasnije iz izmene usluge.",
    },
  ];

  return {
    formAction: `/admin/usluge/${service.id}/dodavanje/detalji`,
    formEnctype: "application/x-www-form-urlencoded",
    formMethod: "POST",
    isEdit: false,
    fields,
    phaseInfo: { label: `Nova usluga - ${service.name}`, current: 3, total: 3 },
    submitLabel: "Sačuvaj",
    cancelUrl: `/admin/usluge/detalji/${service.id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Usluge", url: "/admin/usluge" },
      { label: service.name, url: null },
      { label: "Detalji i objava", url: null },
    ],
  };
}

export function prepareServiceSeoFormData(service) {
  return {
    formAction: `/admin/usluge/${service.id}/seo`,
    isEdit: true,
    fields: [
      {
        name: "seoTitle",
        label: "SEO naslov (Google rezultat)",
        type: "text",
        width: 12,
        value: service.seoNaslov || "",
        help: "Do 70 karaktera. Prazno = koristi se naziv usluge. Npr. \"Laserska epilacija Novi Sad – cene od 1.800 RSD\".",
      },
      {
        name: "seoDescription",
        label: "SEO opis (Google rezultat)",
        type: "textarea",
        rows: 3,
        width: 12,
        value: service.seoOpis || "",
        help: "Do 160 karaktera. Prazno = koristi se kratak opis usluge.",
      },
      {
        name: "seoKeywordsCsv",
        label: "Ključne reči (odvojene zarezom)",
        type: "text",
        width: 12,
        value: (service.seoKljucneReci || []).join(", "),
      },
    ],
    submitLabel: "Sačuvaj SEO podatke",
    cancelUrl: `/admin/usluge/detalji/${service.id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Usluge", url: "/admin/usluge" },
      { label: service.naziv, url: `/admin/usluge/detalji/${service.id}` },
      { label: "SEO", url: null },
    ],
  };
}

export default {
  prepareServiceListData,
  prepareServiceDetailsData,
  prepareServiceFormData,
  prepareServicePackagesStepData,
  prepareServiceExtrasStepData,
  prepareServiceSeoFormData,
};