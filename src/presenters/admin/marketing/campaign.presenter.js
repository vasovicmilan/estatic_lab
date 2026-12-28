import { FEATURES } from "../../../config/features.config.js";
import { CAMPAIGN_BLOCK_TYPES } from "../../../models/campaign.model.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
export const SORT_MAP = {
  naslov: "title",
  status: "status",
  zakazanoZa: "scheduledFor",
  poslatoZa: "sentAt",
};


const INTEREST_OPTIONS = [
  { value: "general", label: "Usluge, tretmani i paketi" },
  { value: "products", label: "Kozmetika i proizvodi" },
  { value: "partnership", label: "B2B / partnerstvo" },
  ...(FEATURES.club ? [{ value: "club", label: "Klub Zdrav Doručak" }] : []),
];

export function prepareCampaignListData(result, query = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "naslov", label: "Naslov" },
      { key: "predmet", label: "Predmet email-a" },
      { key: "status", label: "Status" },
      { key: "segment", label: "Segment" },
      { key: "zakazanoZa", label: "Zakazano za" },
      { key: "poslatoZa", label: "Poslato" },
      { key: "poslato", label: "Uspešno" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/newsletter/kampanje/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/newsletter/kampanje/izmena/", icon: "pencil" },
      { type: "delete", url: "/admin/newsletter/kampanje/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/newsletter/kampanje", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Newsletter", url: "/admin/newsletter" },
      { label: "Kampanje", url: null },
    ],
    topbar: {
      createUrl: "/admin/newsletter/kampanje/dodavanje",
      createLabel: "Nova kampanja",
      searchUrl: "/admin/newsletter/kampanje/pretraga",
      search: query.search || "",
      filters: [
        {
          type: "select",
          name: "status",
          label: "Status",
          value: query.status || "",
          options: [
            { value: "", label: "Svi statusi" },
            { value: "draft", label: "Nacrt" },
            { value: "scheduled", label: "Zakazano" },
            { value: "sent", label: "Poslato" },
          ],
        },
      ],
    },
  };
}

export function prepareCampaignDetailsData(campaign, { recipients = null, testEmail = "" } = {}) {
  return {
    backUrl: "/admin/newsletter/kampanje",
    editUrl: campaign.statusRaw === "sent" ? null : `/admin/newsletter/kampanje/izmena/${campaign.id}`,
    sections: [
      {
        title: "Osnovni podaci",
        type: "table",
        rows: [
          { label: "Naslov", value: campaign.naslov },
          { label: "Predmet email-a", value: campaign.predmet },
          { label: "Status", value: campaign.status },
          { label: "Segment", value: campaign.segment },
          { label: "Izvor kontakata", value: campaign.izvori },
          ...(recipients !== null ? [{ label: "Trenutno bi stiglo na", value: `${recipients} adresa` }] : []),
        ],
      },
      {
        title: "Sadržaj",
        type: "blocks",
        blocks: campaign.sadrzaj,
      },
    ],
    sidebar: [
      {
        title: "Slanje",
        type: "custom",
        content: "campaign-send-form",
        data: {
          status: campaign.statusRaw,
          zakazanoZa: campaign.zakazanoZa,
          poslatoZa: campaign.poslatoZa,
          poslato: campaign.poslato,
          neuspesno: campaign.neuspesno,
          sendUrl: `/admin/newsletter/kampanje/${campaign.id}/posalji`,
          testUrl: `/admin/newsletter/kampanje/${campaign.id}/probni`,
          testEmail,
          recipients,
        },
      },
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Kreirano", value: campaign.vreme.kreiran },
          { label: "Izmenjeno", value: campaign.vreme.azuriran },
        ],
      },
    ],
  };
}

export function prepareCampaignFormData(campaign = null, { sources = [], materials = [] } = {}) {
  // a source that no longer has any contacts must stay visible: dropping it on save would send the campaign to everyone
  const sourceOptions = [...new Set([...sources, ...(campaign?.targetSources || [])])];
  const isEdit = !!campaign;
  const values = campaign || {};

  return {
    formAction: isEdit ? `/admin/newsletter/kampanje/${campaign.id}` : "/admin/newsletter/kampanje",
    // _form.ejs renders "Odustani" as <a href="<%= data.cancelUrl %>"> - without this it
    // rendered href="" and the button just reloaded the same form.
    cancelUrl: isEdit ? `/admin/newsletter/kampanje/detalji/${campaign.id}` : "/admin/newsletter/kampanje",
    isEdit,
    fields: [
      {
        name: "title",
        label: "Interni naziv kampanje",
        type: "text",
        width: 12,
        value: values.title || "",
        required: true,
        help: "Vidiš samo ti u admin panelu - ne šalje se pretplatnicima.",
      },
      { name: "subject", label: "Predmet email-a", type: "text", width: 12, value: values.subject || "", required: true },
      {
        name: "targetInterests",
        label: "Segment",
        type: "checkbox-group",
        width: 12,
        value: values.targetInterests || [],
        options: INTEREST_OPTIONS,
        help: "Ništa izabrano = šalje se svim aktivnim pretplatnicima, bez obzira na interesovanja.",
      },
      {
        name: "targetSources",
        label: "Samo kontakti sa događaja / QR koda (opciono)",
        type: "checkbox-group",
        width: 12,
        value: values.targetSources || [],
        options: sourceOptions.map((source) => ({ value: source, label: source })),
        help: sourceOptions.length
          ? "Oznake su iz točka sreće (npr. sajam-ns-2026). Izabrana oznaka + segment iznad = samo oni koji ispunjavaju oba uslova. Ništa izabrano = bez ovog ograničenja. Mejl dobijaju samo oni koji su i dalje prijavljeni na newsletter."
          : "Još nema kontakata iz točka sreće, pa nema oznaka za izbor.",
      },
      {
        name: "onlyUnusedCoupon",
        label: "Samo oni koji još nisu iskoristili kupon sa točka",
        type: "checkbox",
        width: 12,
        value: !!values.onlyUnusedCoupon,
        help: "Za podsetnik „vaša nagrada vas čeka“. Važi samo za ljude koji su vrteli točak (u kombinaciji sa izabranim izvorom, ako je izabran).",
      },
      {
        name: "content",
        label: "Sadržaj email-a",
        type: "content-blocks",
        width: 12,
        value: values.content || [],
        blockTypes: CAMPAIGN_BLOCK_TYPES,
        materials,
        uploadUrl: "/admin/newsletter/kampanje/otpremi-sliku",
        help: "Ime primaoca: napiši {{ime}} u naslovu ili tekstu (ako ga nemamo, izostavlja se) ili {{ime|poštovani korisniče}} sa rezervnom rečju. Blok „Fajl za preuzimanje“ šalje dugme ka materijalu iz sekcije Materijali.",
      },
      {
        name: "status",
        label: "Status",
        type: "select",
        width: 6,
        value: values.status || "draft",
        options: [
          { value: "draft", label: "Nacrt" },
          { value: "scheduled", label: "Zakazano" },
        ],
      },
      {
        name: "scheduledFor",
        label: "Zakazano za",
        type: "datetime-local",
        width: 6,
        // mapCampaignForEdit already formats this as "YYYY-MM-DDTHH:mm" in
        // Belgrade wall-clock time (see campaign.mapper.js) - no further
        // conversion here, same as post.presenter.js's identical field.
        value: values.scheduledFor || "",
        help: "Obavezno samo ako je status 'Zakazano'. Kampanja se automatski šalje u ovo vreme, ili ranije ako pritisneš 'Pošalji odmah'.",
      },
    ],
    submitLabel: isEdit ? "Sačuvaj izmene" : "Sačuvaj kao nacrt",
  };
}

export default { prepareCampaignListData, prepareCampaignDetailsData, prepareCampaignFormData };
