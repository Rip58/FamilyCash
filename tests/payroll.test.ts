import { describe, expect, it } from "vitest";
import { addMonths, isMonthStr, monthDays, monthOf, payMonthOf, payPeriodDays } from "@/lib/dates";
import {
  DEFAULT_PAYROLL, type MonthStats, SHIFT_HOURS, calculatePay, mergeStats, monthStatsFromSchedule, nightPlusPerHourCents, parseEuros, payForecast,
  andorraIrpfAnnualCents, offDayOvertimeMinutes, overtimeRateCents, periodForMonth,
} from "@/lib/payroll";
import type { DayEntryLite, EmployeeLite, StatusTypeLite } from "@/lib/schedule";

const st = (code: string, isWorking: boolean, sortOrder: number): StatusTypeLite => ({
  id: code, code, label: code, color: "#000", isWorking, sortOrder,
});
const statusTypes = [st("WORK", true, 0), st("OFF", false, 1), st("PAID_OFF", false, 2), st("SICK", false, 3), st("VACATION", false, 4), st("ABSENT", false, 5)];
const me: EmployeeLite = { id: "me", name: "Yo", startDate: null, defaultDepartmentId: null, sortOrder: 0, fixedDaysOff: [5, 6], active: true };
const entry = (date: string, statusTypeId: string, o: Partial<DayEntryLite> = {}): DayEntryLite => ({
  employeeId: "me", date, statusTypeId, departmentId: null, reason: null,
  arrivedAt: null, leftAt: null, timeReason: null, segments: [], ...o,
});

describe("meses", () => {
  it("helpers", () => {
    expect(isMonthStr("2026-09")).toBe(true);
    expect(isMonthStr("2026-13")).toBe(false);
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(monthDays("2026-02")).toHaveLength(28);
    expect(monthOf("2026-09-30")).toBe("2026-09");
  });
});

describe("resumen del mes desde el cuadrante", () => {
  it("cuenta días por tipo y suma horas extra", () => {
    // Periodo de septiembre 2026 (último domingo a último domingo): 31 ago – 27 sep, 28 días; sábados y domingos (fijos) = 8
    const s = monthStatsFromSchedule("2026-09", me, [
      entry("2026-09-01", "WORK", { extraMinutes: 60 }),
      entry("2026-09-02", "VACATION"),
      entry("2026-09-03", "ABSENT"),
      entry("2026-09-04", "SICK"),
      entry("2026-09-07", "WORK", { extraMinutes: 30 }),
    ], statusTypes);
    expect(s).toEqual({
      daysInMonth: 28, daysWorked: 17, daysOff: 8, vacationDays: 1, sickDays: 1, absentDays: 1,
      holidaysWorked: 0, offDaysWorked: 0, extraMinutes: 90, weeks: 4, weeks48: 0,
    });
  });
  it("los días trabajados se deducen de los demás", () => {
    const auto: MonthStats = { daysInMonth: 30, daysWorked: 20, daysOff: 8, vacationDays: 2, sickDays: 0, absentDays: 0, holidaysWorked: 0, offDaysWorked: 0, extraMinutes: 0 };
    // 1 día de fiesta a la semana = 4 al mes, sin nada más → 26 trabajados
    const m = mergeStats(auto, { daysOff: 4, vacationDays: 0, extraMinutes: null });
    expect(m.daysWorked).toBe(26);
    expect(m.extraMinutes).toBe(0);
    // mes parcial: 11 días de contrato, 1 de fiesta → 10
    const first = mergeStats(auto, { contractDays: 11, daysOff: 1, vacationDays: 0 });
    expect(first).toMatchObject({ contractDays: 11, daysWorked: 10 });
  });
});

describe("calculadora", () => {
  const cfg = { ...DEFAULT_PAYROLL, baseMonthlyCents: 150000, overtimeMode: "FIXED" as const, overtimeHourCents: 1500, holidayWorkedCents: 4000, ssPercent: 6.5, irpfPercent: 10 };
  // 4 semanas exactas: 20 noches = 160 h = 40 h/semana → sin horas extra por fiestas
  const stats: MonthStats = { daysInMonth: 28, daysWorked: 20, daysOff: 8, vacationDays: 0, sickDays: 0, absentDays: 0, holidaysWorked: 1, offDaysWorked: 0, extraMinutes: 120 };

  it("turno de noche con plus en %", () => {
    const r = calculatePay(cfg, stats, "NIGHT");
    // base 1500 + noche 25% × 7/8 por hora × 20 noches (ver nightPlusPerHourCents) + extra 2h*15 (30) + festivo 40
    const night = Math.round(nightPlusPerHourCents(cfg) * SHIFT_HOURS * stats.daysWorked);
    expect(r.earnings.find((l) => l.key === "night")!.cents).toBe(night);
    expect(r.grossCents).toBe(150000 + night + 3000 + 4000);
    expect(r.deductions.map((d) => d.cents)).toEqual([
      Math.round((r.grossCents * 6.5) / 100),
      Math.round((r.grossCents * 10) / 100),
    ]);
    expect(r.netCents).toBe(r.grossCents - r.deductions[0]!.cents - r.deductions[1]!.cents);
  });
  it("turno de día sin plus de noche", () => {
    const r = calculatePay(cfg, stats, "DAY");
    expect(r.earnings.some((l) => l.key === "night")).toBe(false);
    expect(r.grossCents).toBe(157000);
  });
  it("plus por noche y descuento de faltas", () => {
    const c2 = { ...cfg, nightPlusMode: "PER_NIGHT" as const, nightPlusPerNightCents: 1000 };
    const s2 = { ...stats, daysWorked: 19, absentDays: 1, extraMinutes: 0, holidaysWorked: 0 };
    const r = calculatePay(c2, s2, "NIGHT");
    const night = Math.round(nightPlusPerHourCents(c2) * SHIFT_HOURS * s2.daysWorked);
    expect(r.earnings.find((l) => l.key === "night")!.cents).toBe(night);
    expect(r.earnings.find((l) => l.key === "absent")!.cents).toBe(-5000);
    expect(r.grossCents).toBe(150000 - 5000 + night);
  });
});

describe("parseEuros", () => {
  it("acepta formatos españoles", () => {
    expect(parseEuros("1.234,56")).toBe(123456);
    expect(parseEuros("1234.5")).toBe(123450);
    expect(parseEuros("1.500")).toBe(150000);
    expect(parseEuros("12,5 €")).toBe(1250);
    expect(parseEuros("")).toBe(0);
    expect(parseEuros("abc")).toBeNull();
  });
});

describe("periodos y propuesta salarial", () => {
  const periods = [
    { id: "a", from: "2026-09-21", to: "2026-11-30", baseCents: 156867, respPlusCents: 0 },
    { id: "b", from: "2026-12-01", to: "2027-03-31", baseCents: 156867, respPlusCents: 50000 },
    { id: "c", from: "2027-04-01", to: "2027-09-30", baseCents: 156867, respPlusCents: 95000 },
    { id: "d", from: "2027-10-01", to: null, baseCents: 156867, respPlusCents: 129361 },
  ];

  it("elige el periodo del mes", () => {
    expect(periodForMonth(periods, "2026-08")).toBeNull();
    expect(periodForMonth(periods, "2026-09")!.id).toBe("a");
    expect(periodForMonth(periods, "2027-01")!.id).toBe("b");
    expect(periodForMonth(periods, "2030-01")!.id).toBe("d");
  });
});

describe("Andorra: horas extra por ley, mes parcial e IRPF", () => {
  const law = { ...DEFAULT_PAYROLL, baseMonthlyCents: 156867, nightPlusPercent: 18.5762, ssPercent: 6.5, irpfPercent: 0 };

  it("hora extra = fijo/h × 1,40 (+ nocturnidad/h de noche, también con el recargo)", () => {
    expect(Math.round(overtimeRateCents(law, "DAY"))).toBe(1267); // 9,05 × 1,4
    // (fijo/h + nocturnidad/h) × 1,40 = (905,00 + 147,10) × 1,40 ≈ 1.472,94 → 1473
    expect(Math.round(overtimeRateCents(law, "NIGHT"))).toBe(1473);
    expect(overtimeRateCents({ ...law, overtimeMode: "FIXED", overtimeHourCents: 1374 }, "NIGHT")).toBe(1374);
  });

  it("mes completo: el plus de noche varía con las noches trabajadas (ya no es fijo sea de 28 o 31 días)", () => {
    const base: MonthStats = { daysInMonth: 28, daysWorked: 20, daysOff: 8, vacationDays: 0, sickDays: 0, absentDays: 0, holidaysWorked: 0, offDaysWorked: 0, extraMinutes: 0 };
    const r20 = calculatePay(law, base, "NIGHT");
    const r22 = calculatePay(law, { ...base, daysWorked: 22 }, "NIGHT");
    const night20 = r20.earnings.find((l) => l.key === "night")!.cents;
    const night22 = r22.earnings.find((l) => l.key === "night")!.cents;
    expect(night20).not.toBe(night22);
    expect(night22 - night20).toBe(Math.round(nightPlusPerHourCents(law) * SHIFT_HOURS * 2));
    // cada fiesta trabajada sigue siendo 8 h extra
    expect(offDayOvertimeMinutes({ ...base, offDaysWorked: 2 })).toBe(16 * 60);
  });

  it("vacaciones reducen el plus de noche, no el sueldo", () => {
    const m: MonthStats = { daysInMonth: 30, daysWorked: 15, daysOff: 8, vacationDays: 7, sickDays: 0, absentDays: 0, holidaysWorked: 0, offDaysWorked: 0, extraMinutes: 0 };
    const r = calculatePay(law, m, "NIGHT");
    expect(r.earnings.find((l) => l.key === "base")!.cents).toBe(156867);
    expect(r.earnings.find((l) => l.key === "night")!.cents).toBe(Math.round(nightPlusPerHourCents(law) * SHIFT_HOURS * 15));
  });

  it("fiestas trabajadas desde el cuadrante: semanas con más de 5 noches, en el mes de su domingo", () => {
    // Octubre 2026 sin fiestas fijas → cada semana con domingo en octubre tiene 7 noches = 2 fiestas trabajadas
    const noFixed = { ...me, fixedDaysOff: [] };
    const all = monthStatsFromSchedule("2026-10", noFixed, [], statusTypes, 2);
    expect(all.offDaysWorked).toBe(4 * 2); // domingos 4, 11, 18, 25
    // con fiestas fijas sábado y domingo (2 por semana) no hay ninguna
    expect(monthStatsFromSchedule("2026-10", me, [], statusTypes, 2).offDaysWorked).toBe(0);
    // trabajando un sábado → 1
    const one = monthStatsFromSchedule("2026-10", me, [entry("2026-10-10", "WORK")], statusTypes, 2);
    expect(one.offDaysWorked).toBe(1);
    // semanas aún no cerradas no cuentan
    expect(monthStatsFromSchedule("2026-10", noFixed, [], statusTypes, 2, "2026-10-12").offDaysWorked).toBe(4); // domingos 4 y 11
  });

  it("primera nómina parcial: por horas trabajadas + fiestas trabajadas", () => {
    const stats: MonthStats = {
      daysInMonth: 30, contractDays: 10, daysWorked: 9, daysOff: 1, vacationDays: 0, sickDays: 0, absentDays: 0,
      holidaysWorked: 0, offDaysWorked: 1, extraMinutes: 0,
    };
    const r = calculatePay(law, stats, "NIGHT");
    const line = (k: string) => r.earnings.find((l) => l.key === k)!.cents;
    expect(r.earnings.some((l) => l.key === "base")).toBe(false);
    expect(line("worked")).toBe(Math.round(stats.daysWorked * 8 * ((law.baseMonthlyCents + law.respPlusCents) / ((40 * 52) / 12))));
    expect(line("night")).toBe(Math.round(nightPlusPerHourCents(law) * 8 * 9));
    expect(line("over40")).toBe(Math.round(8 * overtimeRateCents(law, "NIGHT")));
  });

  it("IRPF anual (Llei 5/2014)", () => {
    expect(andorraIrpfAnnualCents(2200000, 6.5)).toBe(0);
    expect(andorraIrpfAnnualCents(3000000, 6.5)).toBe(15750);
  });
});

describe("previsión de la nómina con el calendario de Semana", () => {
  // Nómina de octubre: del 28 sep al último domingo de octubre (25 oct 2026). Hoy = miércoles 7 oct.
  // Sin fiestas fijas (como en el Excel).
  const noFixed = { ...me, fixedDaysOff: [] };
  const entries = [
    entry("2026-10-03", "OFF"), // semana 28 sep–4 oct: 6 noches
    entry("2026-10-06", "WORK", { extraMinutes: 60 }), // 1 h de cierre
    entry("2026-10-10", "OFF"),
    entry("2026-10-11", "OFF"),
    entry("2026-10-17", "OFF"),
    entry("2026-10-18", "OFF"),
    // 19–25 oct: sin planning
  ];
  const f = payForecast("2026-10", noFixed, entries, statusTypes, 2, "2026-10-07");

  it("semanas lunes–domingo con su estado, noches, horas y extra", () => {
    expect([f.from, f.to]).toEqual(["2026-09-28", "2026-10-25"]);
    expect(f.weeks.map((w) => [w.monday, w.nights, w.hours, w.extraHours, w.state])).toEqual([
      ["2026-09-28", 6, 48, 8, "cerrada"],
      ["2026-10-05", 5, 40, 0, "en-curso"],
      ["2026-10-12", 5, 40, 0, "planificada"],
      // sin planning: semana normal (5 noches), no 7
      ["2026-10-19", 5, 40, 0, "estimada"],
    ]);
    // el periodo termina siempre en domingo, así que ya no queda "cola" suelta
    expect(f.tail).toBeNull();
  });

  it("totales del mes: noches, fiestas, horas y horas extra (noches de más + cierre)", () => {
    expect([f.nights, f.offs, f.away]).toEqual([21, 7, 0]);
    expect(f.hours).toBe(21 * 8 + 1);
    expect(f.extraHours).toBe(9);
    expect(f.estimatedDays).toBe(7);
    expect(f.stats).toMatchObject({ daysInMonth: 28, daysWorked: 21, daysOff: 7, offDaysWorked: 1, extraMinutes: 60 });
  });

  it("con fiestas fijas, una semana sin planning usa esas fiestas", () => {
    const g = payForecast("2026-10", me, [], statusTypes, 2, "2026-10-07");
    expect(g.weeks.every((w) => w.nights === 5)).toBe(true);
    expect(g.extraHours).toBe(0);
  });
});

describe("cierre de nómina: último domingo del mes", () => {
  it("periodo del día siguiente al último domingo del mes anterior hasta el último domingo de este mes", () => {
    const oct = payPeriodDays("2026-10");
    expect([oct[0], oct.at(-1), oct.length]).toEqual(["2026-09-28", "2026-10-25", 28]);
    const mar = payPeriodDays("2026-03");
    expect([mar[0], mar.at(-1)]).toEqual(["2026-02-23", "2026-03-29"]);
  });

  it("después del último domingo ya es la nómina del mes siguiente", () => {
    expect(payMonthOf("2026-10-25")).toBe("2026-10");
    expect(payMonthOf("2026-10-26")).toBe("2026-11");
    expect(payMonthOf("2026-12-30")).toBe("2027-01");
  });

  it("las horas extra del día siguiente al cierre en adelante pasan a la nómina siguiente", () => {
    const extra = [entry("2026-10-25", "WORK", { extraMinutes: 60 }), entry("2026-10-26", "WORK", { extraMinutes: 120 })];
    expect(monthStatsFromSchedule("2026-10", me, extra, statusTypes, 2).extraMinutes).toBe(60);
    expect(monthStatsFromSchedule("2026-11", me, extra, statusTypes, 2).extraMinutes).toBe(120);
  });

  it("una fiesta trabajada cuenta en la nómina del periodo de su domingo", () => {
    // sábado 31 oct trabajado → semana del domingo 1 nov → nómina de noviembre
    const sat = [entry("2026-10-31", "WORK")];
    expect(monthStatsFromSchedule("2026-10", me, sat, statusTypes, 2).offDaysWorked).toBe(0);
    expect(monthStatsFromSchedule("2026-11", me, sat, statusTypes, 2).offDaysWorked).toBe(1);
  });
});

describe("nómina real (septiembre y octubre 2026)", () => {
  const cfg = {
    ...DEFAULT_PAYROLL, baseMonthlyCents: 186007, respPlusCents: 0, nightPlusPercent: 20, overtimeSurchargePercent: 40,
    overtimeMode: "LAW" as const, ssPercent: 6.5, irpfPercent: 0,
  };

  it("septiembre: cuadra al céntimo con la nómina en papel (948,21 € bruto · 886,58 € neto)", () => {
    // Primera nómina parcial (alta a mitad de periodo): 10 días de contrato, 8 trabajados, 8 h extra del cierre.
    const stats: MonthStats = {
      daysInMonth: 30, contractDays: 10, daysWorked: 8, daysOff: 2, vacationDays: 0, sickDays: 0, absentDays: 0,
      holidaysWorked: 0, offDaysWorked: 0, extraMinutes: 480,
    };
    const r = calculatePay(cfg, stats, "NIGHT");
    expect(r.grossCents).toBe(94821);
    expect(r.netCents).toBe(88658);
  });

  it("octubre: el plus de noche cuadra (255,40 €); el bruto/neto del mes completo no reproduce el papel al céntimo", () => {
    // Mes completo (sin alta/baja a mitad), 17 noches trabajadas y 38 h extra del cierre (periodo de 25 días
    // de este stats a mano, no del calendario real).
    const stats: MonthStats = {
      daysInMonth: 31, daysWorked: 17, daysOff: 31 - 17, vacationDays: 0, sickDays: 0, absentDays: 0,
      holidaysWorked: 0, offDaysWorked: 0, extraMinutes: 2280,
    };
    const r = calculatePay(cfg, stats, "NIGHT");
    expect(r.earnings.find((l) => l.key === "night")!.cents).toBe(25540);
    // La nómina en papel de octubre reparte cada línea de horas extra una por una (con su propia tarifa);
    // aquí se usa una tarifa media (overtimeRateCents), que da un bruto algo distinto (~2,4 % más) al
    // de la línea a línea del papel. No afirmamos que este test reproduzca la nómina real de octubre.
    expect(r.grossCents).toBe(278628);
    expect(r.netCents).toBe(260517);
  });
});
