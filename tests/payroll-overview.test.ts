import { describe, expect, it } from "vitest";
import { DEFAULT_PAYROLL, type MonthStats } from "@/lib/payroll";
import { averageOvertimeRateCents, overviewDays, quickPay } from "@/lib/payroll-overview";
import type { DayEntryLite, EmployeeLite, StatusTypeLite } from "@/lib/schedule";

const me: EmployeeLite = { id: "me", name: "Yo", startDate: null, defaultDepartmentId: null, sortOrder: 0, fixedDaysOff: [5, 6], active: true };
const statuses: StatusTypeLite[] = [
  { id: "WORK", code: "WORK", label: "Trabaja", color: "", isWorking: true, sortOrder: 0 },
  { id: "OFF", code: "OFF", label: "Fiesta", color: "", isWorking: false, sortOrder: 1 },
];
const entry = (date: string, employeeId: string, extraMinutes = 0): DayEntryLite => ({
  date, employeeId, statusTypeId: "WORK", departmentId: null, reason: null, arrivedAt: null, leftAt: null, timeReason: null, segments: [], extraMinutes,
});

describe("orientación", () => {
  it("promedia las tarifas reales de día y noche sin redondear", () => {
    // 173,33 h; base 17333 céntimos => 100 céntimos/h, nocturnidad 25% × 7/8.
    const cfg = { ...DEFAULT_PAYROLL, baseMonthlyCents: 17333, nightPlusPercent: 25, overtimeSurchargePercent: 40 };
    expect(averageOvertimeRateCents(cfg)).toBeCloseTo((140 + 170.625) / 2);
  });
  it("suma la base completa y los tres conceptos con minutos netos", () => {
    const cfg = { ...DEFAULT_PAYROLL, baseMonthlyCents: 150000, respPlusCents: 10000, proratedExtraCents: 5000, nightPlusPercent: 0, overtimeMode: "FIXED" as const, overtimeHourCents: 1501, ssPercent: 6.5, irpfPercent: 10 };
    const stats: MonthStats = { daysInMonth: 28, daysWorked: 19, daysOff: 8, vacationDays: 0, sickDays: 0, absentDays: 1, holidaysWorked: 7, offDaysWorked: 1, extraMinutes: -30 };
    // 150000 - 5000 + 10000 + 5000 = 160000; 15,5 h × 1501 = 23265,5 céntimos.
    const pay = quickPay(cfg, stats, 1);
    expect(pay.baseCents).toBe(160000);
    expect(pay.grossCents).toBe(183265.5);
    expect(pay.netCents).toBeCloseTo(153026.6925);
  });
  it("separa la cola y filtra entradas de otros empleados", () => {
    const data = overviewDays("2026-10", me, [entry("2026-10-26", "me", -30), entry("2026-10-27", "otro", 300)], statuses, "me");
    expect(data.holidays).toEqual([]);
    expect(data.tail).toEqual({ from: "2026-10-26", to: "2026-10-31", nights: 5, closingMinutes: -30, payMonth: "2026-11" });
  });
  it("cuenta un festivo trabajado y también su fiesta semanal cuando procede", () => {
    const data = overviewDays("2026-11", me, [entry("2026-11-01", "otro"), entry("2026-11-01", "me")], statuses, "me");
    expect(data.holidays).toEqual([{ date: "2026-11-01", name: "Tots Sants", weeklyOff: true }]);
    expect(overviewDays("2026-11", me, [entry("2026-11-01", "otro")], statuses, "me").holidays).toEqual([]);
  });
});
