import type { DateStr } from "./dates";

// Solo festivos nacionales; festivos parroquiales no incluidos (depende de la parroquia de la tienda, pendiente de confirmar). Añadir cada año a mano.
export const ANDORRA_HOLIDAYS: Record<string, { date: DateStr; name: string }[]> = {
  "2026": [
    { date: "2026-01-01", name: "Cap dAny" },
    { date: "2026-01-06", name: "Reis" },
    { date: "2026-02-16", name: "Carnaval" },
    { date: "2026-03-14", name: "Constitució" },
    { date: "2026-04-03", name: "Divendres Sant" },
    { date: "2026-04-06", name: "Dilluns de Pasqua" },
    { date: "2026-05-01", name: "Festa del Treball" },
    { date: "2026-05-25", name: "Dilluns de Pentecosta" },
    { date: "2026-08-15", name: "Assumpció" },
    { date: "2026-09-08", name: "Meritxell" },
    { date: "2026-11-01", name: "Tots Sants" },
    { date: "2026-12-08", name: "Immaculada" },
    { date: "2026-12-25", name: "Nadal" },
    { date: "2026-12-26", name: "Sant Esteve" },
  ],
};

export function holidayName(date: DateStr): string | undefined {
  return ANDORRA_HOLIDAYS[date.slice(0, 4)]?.find((holiday) => holiday.date === date)?.name;
}

export function isHoliday(date: DateStr): boolean {
  return holidayName(date) !== undefined;
}
