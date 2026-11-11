import { describe, expect, it } from "vitest";
import { monthDays } from "@/lib/dates";
import { ANDORRA_HOLIDAYS, holidayName, isHoliday } from "@/lib/holidays-ad";

describe("festivos nacionales", () => {
  it("contiene los 14 de 2026, ninguno en octubre y Tots Sants el 1 de noviembre", () => {
    expect(ANDORRA_HOLIDAYS["2026"]).toHaveLength(14);
    expect(monthDays("2026-10").filter(isHoliday)).toEqual([]);
    expect(isHoliday("2026-11-01")).toBe(true);
    expect(holidayName("2026-11-01")).toBe("Tots Sants");
    expect(isHoliday("2027-01-01")).toBe(false);
  });
});
