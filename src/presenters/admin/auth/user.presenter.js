import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
import { renderImage } from "../../../utils/html.util.js";
export const SORT_MAP = {
  imePrezime: "lastName",
  email: "email",
  uloga: "role",
  status: "status",
  poslednjiLogin: "lastLogin",
  registrovan: "createdAt",
};

export function prepareUserListData(result, query = {}, roleOptions = []) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "slika", label: "Slika", type: "image" },
      { key: "imePrezime", label: "Ime i prezime" },
      { key: "email", label: "Email" },
      { key: "telefon", label: "Telefon" },
      { key: "uloga", label: "Uloga" },
      { key: "status", label: "Status" },
      { key: "poslednjiLogin", label: "Poslednji login" },
      { key: "registrovan", label: "Registrovan" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/korisnici/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/korisnici/izmena/", icon: "pencil" },
      { type: "delete", url: "/admin/korisnici/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/korisnici", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Korisnici", url: null },
    ],
    topbar: {
      searchUrl: "/admin/korisnici/pretraga",
      search: query.search || "",
      filters: [
        {
          type: "select",
          name: "role",
          label: "Uloga",
          value: query.role || "",
          options: [{ value: "", label: "Sve uloge" }, ...roleOptions.map((r) => ({ value: r.id, label: r.naziv }))],
        },
        {
          type: "select",
          name: "status",
          label: "Status",
          value: query.status || "",
          options: [
            { value: "", label: "Svi statusi" },
            { value: "guest", label: "Gost" },
            { value: "pending", label: "Na čekanju potvrde" },
            { value: "active", label: "Aktivan" },
            { value: "inactive", label: "Neaktivan" },
            { value: "suspended", label: "Suspendovan" },
          ],
        },
      ],
    },
  };
}

export function prepareUserDetailsData(user, roleOptions = [], { isOwnAccount = false } = {}) {
  return {
    backUrl: "/admin/korisnici",
    editUrl: `/admin/korisnici/izmena/${user.id}`,
    sections: [
      {
        title: "Osnovni podaci",
        type: "table",
        rows: [
          { label: "Ime i prezime", value: user.imePrezime },
          { label: "Email", value: user.email },
          { label: "Telefon", value: user.telefon || "-" },
          { label: "Uloga", value: user.uloga },
          { label: "Način prijave", value: user.nacinPrijave },
          { label: "Status", value: user.status },
          { label: "Email potvrđen", value: user.potvrdjenEmail },
          { label: "Dvostepena provera", value: user.dvostepenaProvera },
          {
            label: "Istorija",
            html: `<a href="/admin/korisnici/${encodeURIComponent(user.id)}/istorija">Istorija aktivnosti</a>`,
          },
          {
            label: "Kupljeni paketi",
            // `html` (not `value`) is the only row field admin/_details.ejs prints unescaped -
            // every interpolated piece has to be escaped by hand here
            html: `<a href="/admin/kupljeni-paketi?userId=${encodeURIComponent(user.id)}">Pregled</a> &middot; <a href="/admin/kupljeni-paketi/dodavanje?userId=${encodeURIComponent(user.id)}">Dodeli paket</a>`,
          },
        ],
      },
      ...(user.avatar
        ? [
            {
              title: "Avatar",
              type: "custom",
              content: renderImage(user.avatar, user.imePrezime, { width: 80, className: "img-fluid rounded-circle" }),
            },
          ]
        : []),
    ],
    sidebar: [
      {
        title: "Izmena uloge/statusa",
        type: "custom",
        content: "user-actions",
        data: {
          roleFormAction: `/admin/korisnici/${user.id}/rola`,
          statusFormAction: `/admin/korisnici/${user.id}/status`,
          verifyFormAction: `/admin/korisnici/${user.id}/verifikuj`,
          anonymizeFormAction: `/admin/korisnici/${user.id}/anonimizuj`,
          twoFactorResetAction: `/admin/korisnici/${user.id}/2fa-reset`,
          showTwoFactorReset: !!user.dvostepenaUkljucena,
          currentRoleId: user.roleId,
          roleOptions,
          currentStatus: user.statusRaw,
          statuses: [
            { value: "active", label: "Aktivan" },
            { value: "inactive", label: "Neaktivan" },
            { value: "suspended", label: "Suspendovan" },
          ],
          showVerifyAction: user.statusRaw === "pending",
          showAnonymizeAction: user.statusRaw !== "deleted" && !isOwnAccount,
          showRoleAndStatus: user.statusRaw !== "deleted" && !isOwnAccount,
          note: isOwnAccount
            ? "Ovo je vaš nalog. Rolu i status može da vam promeni samo drugi administrator."
            : user.statusRaw === "deleted" ? "Nalog je anonimizovan i ne može ponovo da se koristi." : null,
        },
      },
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Poslednji login", value: user.poslednjiLogin || "Nikada" },
          { label: "Registrovan", value: user.vreme.registrovan },
          { label: "Ažuriran", value: user.vreme.azuriran },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Korisnici", url: "/admin/korisnici" },
      { label: user.imePrezime, url: null },
    ],
  };
}

export function prepareUserEditFormData(user) {
  return {
    formAction: `/admin/korisnici/${user.id}`,
    isEdit: true,
    fields: [
      { name: "firstName", label: "Ime", type: "text", required: true, width: 6, value: user.firstName },
      { name: "lastName", label: "Prezime", type: "text", required: true, width: 6, value: user.lastName },
      { name: "phone", label: "Telefon", type: "tel", width: 6, value: user.telefon || "" },
      { name: "email", label: "Email", type: "email", width: 6, value: user.email, disabled: true, help: "Email se ne može menjati sa ove strane." },
    ],
    submitLabel: "Sačuvaj izmene",
    cancelUrl: `/admin/korisnici/detalji/${user.id}`,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Korisnici", url: "/admin/korisnici" },
      { label: user.imePrezime, url: `/admin/korisnici/detalji/${user.id}` },
      { label: "Izmena", url: null },
    ],
  };
}

export default { prepareUserListData, prepareUserDetailsData, prepareUserEditFormData };