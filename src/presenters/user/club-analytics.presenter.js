import { kpi, percent, monthlyChart, COLORS } from "../shared/analytics.presenter.js";
import { formatDate } from "../../utils/date.time.util.js";

const fullName = (u) => [u?.firstName, u?.lastName].filter(Boolean).join(" ") || "—";

export function prepareStaffAnalytics(data) {
  const { months, members, renewals, events, sessions } = data;
  const current = months.at(-1) || {};
  const previous = months.at(-2) || {};
  return [
    {
      id: "clanovi",
      title: "Moji članovi",
      note: "Članovi koje ste doveli ili im otvorili karticu.",
      kpis: [
        kpi("Aktivni članovi", members.active, `ukupno kartica: ${members.total}`),
        kpi("Novi ovaj mesec", current.newMembers || 0, `prošli mesec: ${previous.newMembers || 0}`),
        kpi("Dolasci ovaj mesec", current.visits || 0, `prošli mesec: ${previous.visits || 0}`),
        kpi("Članarine ovaj mesec", current.memberships || 0, `prošli mesec: ${previous.memberships || 0}`),
      ],
      charts: [
        monthlyChart("Dolasci i novi članovi po mesecima", months, [
          { label: "Dolasci", field: "visits", color: COLORS.green },
          { label: "Novi članovi", field: "newMembers", color: COLORS.blue },
        ]),
      ],
      tables: [
        {
          title: "Za obnovu članarine",
          columns: ["Član", "Preostalo dolazaka", "Važi do"],
          rows: renewals.map((r) => [{ text: fullName(r.user), url: "/nalog/klub/clanovi" }, r.visitsLeft, r.expiresAt ? formatDate(r.expiresAt) : "—"]),
        },
      ],
    },
    {
      id: "termini",
      title: "Moji termini kluba",
      note: "Održani termini koje vodite, poslednjih 12 meseci.",
      kpis: [
        kpi("Održani termini", sessions.held),
        kpi("Prijave", sessions.signUps),
        kpi("Popunjenost", percent(sessions.signUps, sessions.capacity), "prijave / broj mesta"),
        kpi("Dolaznost", percent(sessions.attended, sessions.attended + sessions.noShow), `došlo: ${sessions.attended}, nije: ${sessions.noShow}`),
      ],
      tables: [{ title: "Po događaju", columns: ["Događaj", "Termini", "Prijave", "Došli"], rows: events.map((e) => [e.name, e.sessions, e.signUps, e.attended]) }],
    },
  ];
}
