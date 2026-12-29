import { applyFormSteps } from "../../../utils/form-steps.util.js";
import { escapeHtml, safeHref, imagePreviewUrl } from "../../../utils/html.util.js";
import { ENABLED_CATEGORY_DOMAINS } from "../../../utils/category-domains.util.js";
import { BLOG_BLOCK_TYPES } from "../../../models/schemas/content.blog.schema.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
export const SORT_MAP = {
  naziv: "name",
  domen: "domain",
  kreirana: "createdAt",
};


// Labels only - the actual set of valid domains always comes from CATEGORY_DOMAINS,
// so adding a new domain there is the only change needed; a domain missing from this
// map just falls back to showing its raw value instead of silently disappearing.
const DOMAIN_LABELS = {
  post: "Blog",
  service: "Usluga",
  product: "Proizvod",
  club: "Klub",
};

function getDomainOptions() {
  return ENABLED_CATEGORY_DOMAINS.map((domain) => ({ value: domain, label: DOMAIN_LABELS[domain] || domain }));
}

export function prepareCategoryListData(result, query = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "slika", label: "Slika", type: "image" },
      { key: "naziv", label: "Naziv" },
      { key: "domen", label: "Domen" },
      { key: "roditelj", label: "Roditelj" },
      { key: "aktivna", label: "Aktivna" },
      { key: "kreirana", label: "Kreirana" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/kategorije/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/kategorije/izmena/", icon: "pencil" },
      { type: "delete", url: "/admin/kategorije/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/kategorije", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Kategorije", url: null },
    ],
    topbar: {
      createUrl: "/admin/kategorije/dodavanje",
      createLabel: "Nova kategorija",
      searchUrl: "/admin/kategorije/pretraga",
      search: query.search || "",
      filters: [
        {
          type: "select",
          name: "domain",
          label: "Domen",
          value: query.domain || "",
          options: [{ value: "", label: "Svi domeni" }, ...getDomainOptions()],
        },
      ],
    },
  };
}

export function prepareCategoryDetailsData(category) {
  return {
    backUrl: "/admin/kategorije",
    editUrl: `/admin/kategorije/izmena/${category.id}`,
    sections: [
      {
        title: "Osnovni podaci",
        type: "table",
        rows: [
          { label: "Naziv", value: category.naziv },
          { label: "Slug", value: category.slug },
          { label: "Domen", value: category.domen },
          { label: "Kratak opis", value: category.kratakOpis || "-" },
        ],
      },
      {
        title: "Slika",
        type: "custom",
        content: category.slika ? `<img src="${escapeHtml(safeHref(category.slika.url))}" width="120">` : "Nema slike",
      },
      {
        title: "Meta podaci",
        type: "table",
        rows: [
          { label: "Indeksiranje", value: category.meta.indeksiranje },
          { label: "Prioritet", value: category.meta.prioritet },
          { label: "Aktivna", value: category.meta.aktivna },
        ],
      },
    ],
    sidebar: [
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Kreirano", value: category.vreme.kreirano },
          { label: "Ažurirano", value: category.vreme.azurirano },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Kategorije", url: "/admin/kategorije" },
      { label: category.naziv, url: null },
    ],
  };
}

export function prepareCategoryFormData(category = null, { parentOptions = [] } = {}) {
  const isEdit = !!category;
  const values = isEdit
    ? category
    : { name: "", domain: "service", parent: null, shortDescription: "", longDescription: "", seoTitle: "", seoDescription: "", isIndexable: true, priority: 0, isActive: true };

  const fields = [{ name: "name", label: "Naziv", type: "text", required: true, width: isEdit ? 6 : 12, value: values.name }];

  // slug simply doesn't exist in the array on create - createCategory() already
  // auto-generates one from the name when it's omitted (see slug.util.js). Shown on
  // edit so an admin can deliberately change it.
  if (isEdit) {
    fields.push({
      name: "slug",
      label: "Slug",
      type: "text",
      required: true,
      width: 6,
      value: values.slug,
      help: "Menjajte pažljivo - postojeći linkovi ka ovoj kategoriji mogu prestati da rade.",
    });
  }

  fields.push(
    {
      name: "domain",
      label: "Domen",
      type: "select",
      required: true,
      width: 6,
      value: values.domain,
      options: getDomainOptions(),
    },
    {
      name: "parent",
      label: "Roditeljska kategorija",
      type: "select",
      width: 6,
      value: values.parent,
      dependsOn: "domain",
      options: parentOptions.map((p) => ({ value: p.id, label: p.naziv, group: p.domain })),
    },
    { name: "shortDescription", label: "Kratak opis", type: "textarea", rows: 2, width: 12, value: values.shortDescription, help: "Najviše 300 karaktera." },
    { name: "longDescription", label: "Dugi opis", type: "textarea", rows: 5, width: 12, value: values.longDescription },
    {
      name: "content",
      label: "Sadržaj landing stranice (napredno)",
      type: "content-blocks",
      width: 12,
      value: values.content || [],
      blockTypes: BLOG_BLOCK_TYPES,
      help: "Opciono - samo za kategorije koje treba da budu prava landing stranica (npr. brend ili tehnologija poput HL/Skin). Prikazuje se na arhivi kategorije ispod kratkog opisa, pre liste artikala.",
    },
    {
      name: "categoryImage",
      label: "Slika",
      type: "file",
      accept: "image/*",
      required: !isEdit,
      width: 6,
      preview: isEdit ? imagePreviewUrl(values.featureImage) : null,
    },
    {
      name: "categoryImageDesc",
      label: "Opis slike (alt tekst)",
      type: "text",
      width: 6,
      required: true,
      value: values.featureImage?.alt || "",
    },
    { name: "seoTitle", label: "SEO naslov (Google rezultat)", type: "text", width: 12, value: values.seoTitle || "", help: "Do 70 karaktera. Prazno = koristi se naziv kategorije. Npr. \"Laserska epilacija Novi Sad – cene i paketi\"." },
    { name: "seoDescription", label: "SEO opis (Google rezultat)", type: "textarea", rows: 3, width: 12, value: values.seoDescription || "", help: "Do 160 karaktera. Prazno = koristi se kratak opis kategorije." },
    { name: "isIndexable", label: "Dozvoli indeksiranje (SEO)", type: "checkbox", width: 6, value: values.isIndexable },
    {
      name: "priority",
      label: "Prioritet redosleda",
      type: "number",
      width: 6,
      value: values.priority ?? 0,
      help: "Veći broj = prikazuje se ranije na listi kategorija. 0 = podrazumevano (abecedno).",
    },
    { name: "isActive", label: "Aktivna", type: "checkbox", width: 6, value: values.isActive }
  );

  const steps = applyFormSteps(fields, [
    { title: "Osnovno" },
    { title: "Opis i sadržaj", first: "shortDescription" },
    { title: "Slika", first: "categoryImage" },
    { title: "SEO i prikaz", first: "seoTitle" },
  ]);

  return {
    formAction: isEdit ? `/admin/kategorije/${category.id}` : "/admin/kategorije",
    formEnctype: "multipart/form-data",
    isEdit,
    fields: steps.fields,
    stepped: steps.stepped,
    submitLabel: isEdit ? "Sačuvaj izmene" : "Kreiraj kategoriju",
    cancelUrl: "/admin/kategorije",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Kategorije", url: "/admin/kategorije" },
      { label: isEdit ? "Izmena" : "Nova kategorija", url: null },
    ],
  };
}

export default { prepareCategoryListData, prepareCategoryDetailsData, prepareCategoryFormData };