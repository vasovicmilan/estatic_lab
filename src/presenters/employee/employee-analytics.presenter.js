import { kpi, percent, monthlyChart, COLORS } from "../shared/analytics.presenter.js";
import { formatMoney } from "../../utils/price.util.js";

export function prepareEmployeeWorkAnalytics(work) {
  const { months, period, allTime, upcoming, topServices } = work;
  return [
    {
      id: "rad",
      title: "Moji termini",
      note: "Termini koje ste vi obavili. Mesec se računa po datumu termina.",
      kpis: [
        kpi("Završeni ovaj mesec", months.at(-1)?.completed || 0, `prošli mesec: ${months.at(-2)?.completed || 0}`),
        kpi("Poslednjih 12 meseci", period.completed),
        kpi("Od početka", allTime.completed),
        kpi("Predstojeći", upcoming, "na čekanju i potvrđeni"),
        kpi("Dolaznost klijenata", percent(period.completed, period.completed + period.noShow), `nije se pojavilo: ${period.noShow}`),
      ],
      charts: [
        monthlyChart("Termini po mesecima", months, [
          { label: "Završeni", field: "completed", color: COLORS.green },
          { label: "Nije se pojavio/la", field: "noShow", color: COLORS.red },
          { label: "Otkazani i odbijeni", field: "cancelled", color: COLORS.amber },
        ], { stacked: true }),
      ],
      tables: [{ title: "Najčešće usluge (12 meseci)", columns: ["Usluga", "Termina"], rows: topServices.map((s) => [s.name, s.count]) }],
    },
  ];
}

/** `earnings` comes from employee-earnings.service.js; the business's revenue is left out on purpose. */
export function prepareEmployeeEarningsAnalytics(earnings, balance) {
  const { months, period, allTime } = earnings;
  return [
    {
      id: "zarada",
      title: "Moja zarada",
      note: "Zarađena provizija. Stornirane stavke nisu uračunate.",
      kpis: [
        kpi("Ovaj mesec", formatMoney(months.at(-1)?.commission || 0), `prošli mesec: ${formatMoney(months.at(-2)?.commission || 0)}`),
        kpi("Poslednjih 12 meseci", formatMoney(period.commission)),
        kpi("Od početka", formatMoney(allTime.commission)),
        ...(balance
          ? [
              kpi("Raspoloživo za isplatu", formatMoney(balance.available)),
              kpi("Čeka isplatu", formatMoney(balance.reserved), "zatraženo ili odobreno"),
              kpi("Isplaćeno", formatMoney(balance.paid)),
            ]
          : []),
      ],
      charts: [monthlyChart("Zarada po mesecima (RSD)", months, [{ label: "Provizija", field: "commission", color: COLORS.green }])],
      tables: [
        {
          title: "Po mesecima",
          columns: ["Mesec", "Termina", "Zarada"],
          rows: [...months].reverse().filter((m) => m.count > 0 || m.commission > 0).map((m) => [m.label, m.count, formatMoney(m.commission)]),
        },
      ],
    },
  ];
}
