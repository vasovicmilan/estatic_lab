import { kpi, monthlyChart, COLORS } from "../shared/analytics.presenter.js";
import { formatMoney } from "../../utils/price.util.js";
import { translateCommissionSourceType } from "../../utils/commission-display.util.js";

export function preparePartnerAnalytics(data) {
  const { months, period, allTime, bySource, pending, balance, codes, clubMembers } = data;
  return [
    {
      id: "prodaja",
      title: "Moje preporuke",
      note: "Prodaja ostvarena preko vaših kodova i provizija od nje. Porudžbine koje još nisu završene su pod „Na čekanju“.",
      kpis: [
        kpi("Zarada ovaj mesec", formatMoney(months.at(-1)?.commission || 0), `promet: ${formatMoney(months.at(-1)?.base || 0)}`),
        kpi("Prošli mesec", formatMoney(months.at(-2)?.commission || 0), `promet: ${formatMoney(months.at(-2)?.base || 0)}`),
        kpi("Poslednjih 12 meseci", formatMoney(period.commission), `promet: ${formatMoney(period.base)}`),
        kpi("Od početka", formatMoney(allTime.commission), `promet: ${formatMoney(allTime.base)}`),
        kpi("Na čekanju", formatMoney(pending)),
        kpi("Raspoloživo za isplatu", formatMoney(balance.available)),
        ...(clubMembers ? [kpi("Članovi kluba koje ste doveli", clubMembers)] : []),
      ],
      charts: [
        monthlyChart("Promet i zarada po mesecima (RSD)", months, [
          { label: "Promet", field: "base", color: COLORS.blue },
          { label: "Zarada", field: "commission", color: COLORS.green },
        ]),
      ],
      tables: [
        {
          title: "Šta se prodaje (12 meseci)",
          columns: ["Izvor", "Prodaja", "Promet", "Zarada"],
          rows: bySource.filter((s) => s.count > 0).map((s) => [translateCommissionSourceType(s.source), s.count, formatMoney(s.base), formatMoney(s.commission)]),
        },
        { title: "Moji kodovi", columns: ["Kod", "Iskorišćen (puta)"], rows: codes.map((c) => [c.code, c.used]) },
      ],
    },
  ];
}
