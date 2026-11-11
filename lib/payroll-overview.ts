import { type DateStr, type MonthStr, addDays, addMonths, monthDays, payPeriodDays, weekdayIndex } from "./dates";
import { holidayName } from "./holidays-ad";
import { type MonthStats, type PayrollConfig, calculatePay, overtimeRateCents } from "./payroll";
import { type DayEntryLite, type EmployeeLite, type StatusTypeLite, getEffectiveDay, isDayOffStatus } from "./schedule";

export interface PayrollOverviewDays {
  holidays: { date: DateStr; name: string; weeklyOff: boolean }[];
  tail: { from: DateStr; to: DateStr; nights: number; closingMinutes: number; payMonth: MonthStr } | null;
}

export function averageOvertimeRateCents(cfg: PayrollConfig): number {
  return (overtimeRateCents(cfg, "DAY") + overtimeRateCents(cfg, "NIGHT")) / 2;
}

/** Festivos del periodo y días del mes natural que pasan al siguiente cierre. */
export function overviewDays(month: MonthStr, employee: EmployeeLite, entries: DayEntryLite[], statusTypes: StatusTypeLite[], employeeId: string, until?: DateStr): PayrollOverviewDays {
  const byDate = new Map(entries.filter((entry) => entry.employeeId === employeeId && employeeId === employee.id).map((entry) => [entry.date, entry]));
  const effective = (date: DateStr) => getEffectiveDay(employee, date, byDate.get(date), statusTypes);
  const days = payPeriodDays(month);
  const holidays: PayrollOverviewDays["holidays"] = [];
  for (const date of days) {
    const name = holidayName(date);
    const day = effective(date);
    if (!name || !day.isWorking) continue;
    const sunday = addDays(date, 6 - weekdayIndex(date));
    const weekWorked = Array.from({ length: 7 }, (_, i) => effective(addDays(sunday, i - 6))).filter((d) => d.isWorking).length;
    const plannedOff = day.planned ? isDayOffStatus(day.planned) : employee.fixedDaysOff.includes(weekdayIndex(date));
    holidays.push({ date, name, weeklyOff: plannedOff && weekWorked > 5 && (!until || sunday <= until) });
  }
  const tailDays = monthDays(month).filter((date) => date > days.at(-1)!);
  const working = tailDays.map(effective).filter((day) => day.isWorking);
  return {
    holidays,
    tail: tailDays.length ? {
      from: tailDays[0]!, to: tailDays.at(-1)!, nights: working.length,
      closingMinutes: working.reduce((sum, day) => sum + (day.extraMinutes ?? 0), 0),
      payMonth: addMonths(month, 1),
    } : null,
  };
}

/** El cálculo existente aporta la base completa; los complementos usan la tarifa media sin redondear. */
export function quickPay(cfg: PayrollConfig, stats: MonthStats, holidaysWorked: number) {
  const baseCents = calculatePay(cfg, { ...stats, offDaysWorked: 0, extraMinutes: 0, holidaysWorked: 0 }, "NIGHT").grossCents;
  const rateCents = averageOvertimeRateCents(cfg);
  const offHours = stats.offDaysWorked * 8;
  const holidayHours = holidaysWorked * 8;
  const closingHours = stats.extraMinutes / 60;
  const grossCents = Math.max(baseCents + (offHours + holidayHours + closingHours) * rateCents, 0);
  const netCents = grossCents - grossCents * cfg.ssPercent / 100 - grossCents * cfg.irpfPercent / 100;
  return { baseCents, rateCents, offHours, holidayHours, closingHours, grossCents, netCents };
}
