import { describe, expect, it } from "vitest";
import type { DayEntryLite, EmployeeLite, StatusTypeLite } from "@/lib/schedule";
import {
  WEEK_PICKER_AHEAD, WEEK_PICKER_BACK, compactNames, formatHoursShort, planCopyWeek, planSetCell, shortNames, statusAbbr,
  weekHref, weekPickerMonths, weekSummary,
} from "@/lib/week";

const st = (code: string, isWorking: boolean, sortOrder: number): StatusTypeLite => ({
  id: `st-${code}`, code, label: code, color: "#000", isWorking, sortOrder,
});
const WORK = st("WORK", true, 0);
const OFF = st("OFF", false, 1);
const PAID = st("PAID_OFF", false, 2);
const SICK = st("SICK", false, 3);
const statusTypes = [WORK, OFF, PAID, SICK];

const emp = (id: string, o: Partial<EmployeeLite> = {}): EmployeeLite => ({
  id, name: id, startDate: null, defaultDepartmentId: "d1", sortOrder: 0, fixedDaysOff: [5, 6], active: true, ...o,
});
const entry = (employeeId: string, date: string, s: StatusTypeLite, o: Partial<DayEntryLite> = {}): DayEntryLite => ({
  employeeId, date, statusTypeId: s.id, departmentId: null, reason: null,
  arrivedAt: null, leftAt: null, timeReason: null, segments: [], ...o,
});

describe("resumen semanal", () => {
  const VAC = st("VACATION", false, 4);
  const all = [...statusTypes, VAC];
  const cell = (status: StatusTypeLite, extraMinutes: number | null = null) => ({ status, extraMinutes });
  const texts = (cells: ReturnType<typeof cell>[]) => weekSummary(cells, all).map((t) => t.text);

  it("solo muestra lo que hay: 6 trabaja y 1 fiesta", () => {
    expect(texts([...Array(6)].map(() => cell(WORK)).concat(cell(OFF)))).toEqual(["6T", "1F"]);
  });
  it("suma las horas extra al final", () => {
    const cells = [cell(WORK, 60), cell(WORK, 60), cell(WORK), cell(WORK), cell(WORK), cell(OFF), cell(OFF)];
    expect(texts(cells)).toEqual(["5T", "2F", "2X"]);
  });
  it("vacaciones, baja y fiesta retribuida en el orden de los estados", () => {
    const cells = [cell(VAC), cell(VAC), cell(SICK), cell(PAID), cell(WORK, 90), cell(WORK), cell(OFF)];
    expect(texts(cells)).toEqual(["2T", "1F", "1R", "1B", "2V", "1,5X"]);
  });
  it("marca los tokens de días libres", () => {
    const t = weekSummary([cell(WORK), cell(OFF), cell(PAID), cell(SICK)], all);
    expect(t.filter((x) => x.dayOff).map((x) => x.text)).toEqual(["1F", "1R"]);
  });
  it("formatea horas cortas", () => {
    expect(formatHoursShort(120)).toBe("2");
    expect(formatHoursShort(45)).toBe("0,75");
    expect(formatHoursShort(15)).toBe("0,25");
  });
});

describe("statusAbbr / shortNames / weekHref", () => {
  it("abrevia por código y por etiqueta", () => {
    expect(statusAbbr({ code: "OFF", label: "Fiesta" })).toBe("F");
    expect(statusAbbr({ code: "X", label: "curso" })).toBe("C");
  });
  it("desambigua nombres repetidos", () => {
    expect(shortNames(["Alejandro Erwin", "Alejandro Gomez", "Gerard Deu"])).toEqual([
      "Alejandro E.", "Alejandro G.", "Gerard",
    ]);
  });
  it("conserva la vista en el enlace", () => {
    expect(weekHref("2026-09-29", "personas")).toBe("/semana/2026-09-29?v=personas");
    expect(weekHref(null, "dias")).toBe("/semana");
  });
});

describe("planSetCell", () => {
  const e = emp("a"); // fiesta fija sáb (5) y dom (6)
  const base = { employee: e, statusTypes, reason: null, existing: null };
  it("borra si el estado es el del patrón y no hay más datos", () => {
    expect(planSetCell({ ...base, date: "2026-09-29", statusTypeId: WORK.id })).toEqual({ kind: "delete" });
    expect(planSetCell({ ...base, date: "2026-10-03", statusTypeId: OFF.id })).toEqual({ kind: "delete" });
  });
  it("guarda si difiere del patrón", () => {
    expect(planSetCell({ ...base, date: "2026-09-29", statusTypeId: OFF.id })).toEqual({
      kind: "upsert", statusTypeId: OFF.id, reason: null,
    });
    expect(planSetCell({ ...base, date: "2026-10-03", statusTypeId: WORK.id }).kind).toBe("upsert");
  });
  it("guarda si hay motivo o datos extra aunque coincida con el patrón", () => {
    expect(planSetCell({ ...base, date: "2026-09-29", statusTypeId: WORK.id, reason: " tarde " })).toEqual({
      kind: "upsert", statusTypeId: WORK.id, reason: "tarde",
    });
    const existing = entry("a", "2026-09-29", OFF, { arrivedAt: "22:00" });
    expect(planSetCell({ ...base, date: "2026-09-29", statusTypeId: WORK.id, existing }).kind).toBe("upsert");
  });
});

describe("planCopyWeek", () => {
  const employees = [emp("a"), emp("b")];
  const weekStart = "2026-10-05";
  const run = (prevEntries: DayEntryLite[], curEntries: DayEntryLite[] = []) =>
    planCopyWeek({ weekStart, employees, statusTypes, prevEntries, curEntries });

  it("copia entradas de la semana previa desplazadas 7 días", () => {
    expect(run([entry("a", "2026-09-29", SICK, { reason: "gripe" })])).toEqual([
      { kind: "upsert", employeeId: "a", date: "2026-10-06", statusTypeId: SICK.id, departmentId: null, reason: "gripe" },
    ]);
  });
  it("vuelve al patrón donde la previa no tenía entrada (borra entradas vacías)", () => {
    expect(run([], [entry("b", "2026-10-07", OFF)])).toEqual([
      { kind: "delete", employeeId: "b", date: "2026-10-07" },
    ]);
  });
  it("conserva entradas con datos de Hoy, restaurando el estado del patrón", () => {
    expect(run([], [entry("b", "2026-10-07", OFF, { arrivedAt: "22:00" })])).toEqual([
      { kind: "upsert", employeeId: "b", date: "2026-10-07", statusTypeId: WORK.id, departmentId: null, reason: null },
    ]);
  });
  it("no copia horas extra y conserva las de la semana destino", () => {
    const prev = entry("a", "2026-09-29", SICK, { extraMinutes: 60 });
    expect(run([prev])).toEqual([
      { kind: "upsert", employeeId: "a", date: "2026-10-06", statusTypeId: SICK.id, departmentId: null, reason: null },
    ]);
    // destino con horas extra: no se borra aunque la previa siga el patrón
    expect(run([], [entry("b", "2026-10-07", OFF, { extraMinutes: 30 })])).toEqual([
      { kind: "upsert", employeeId: "b", date: "2026-10-07", statusTypeId: WORK.id, departmentId: null, reason: null },
    ]);
  });
  it("no hace nada si ya coincide y borra copias redundantes", () => {
    const p = entry("a", "2026-09-29", SICK);
    expect(run([p], [entry("a", "2026-10-06", SICK)])).toEqual([]);
    expect(run([entry("a", "2026-09-29", WORK)], [entry("a", "2026-10-06", OFF)])).toEqual([
      { kind: "delete", employeeId: "a", date: "2026-10-06" },
    ]);
  });
  it("ignora empleados inactivos", () => {
    const r = planCopyWeek({
      weekStart, employees: [emp("z", { active: false })], statusTypes,
      prevEntries: [entry("z", "2026-09-29", SICK)], curEntries: [],
    });
    expect(r).toEqual([]);
  });
});

describe("compactNames", () => {
  it("usa el alias si existe y el nombre corto si no", () => {
    expect(
      compactNames([
        { name: "Jose Alexander Roman", alias: "Jose A." },
        { name: "Alejandro Erwin", alias: "  " },
        { name: "Alejandro Gomez", alias: null },
        { name: "Fabian" },
      ]),
    ).toEqual(["Jose A.", "Alejandro E.", "Alejandro G.", "Fabian"]);
  });
});

describe("vacaciones / baja de varios días", () => {
  it("solo vacaciones y baja piden días", async () => {
    const { isMultiDayStatus } = await import("@/lib/week");
    expect(isMultiDayStatus("VACATION")).toBe(true);
    expect(isMultiDayStatus("SICK")).toBe(true);
    expect(isMultiDayStatus("OFF")).toBe(false);
  });
  it("días seguidos, también pasando a la semana y al mes siguiente", async () => {
    const { rangeDates } = await import("@/lib/week");
    expect(rangeDates("2026-10-29", 5)).toEqual(["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(rangeDates("2026-10-05", 0)).toEqual(["2026-10-05"]);
    expect(rangeDates("2026-10-05", 500)).toHaveLength(60);
  });
});

describe("resolver falta", () => {
  it("falta en el planning o validada en Hoy", async () => {
    const { isAbsence } = await import("@/lib/week");
    expect(isAbsence("ABSENT", null)).toBe(true);
    expect(isAbsence("WORK", "ABSENT")).toBe(true);
    expect(isAbsence("WORK", "SICK")).toBe(false);
    expect(isAbsence("OFF", null)).toBe(false);
  });
});

describe("selector de semanas", () => {
  const months = weekPickerMonths("2026-11-11", "2026-11-08"); // miércoles de la semana del 9 nov; hoy domingo 8 nov
  const weeks = months.flatMap((m) => m.weeks);

  it("todas son lunes consecutivos y sin repetir", () => {
    for (let i = 1; i < weeks.length; i++) {
      expect(weeks[i]!.start > weeks[i - 1]!.start).toBe(true);
    }
    expect(weeks.every((w) => new Date(`${w.start}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    expect(new Set(weeks.map((w) => w.start)).size).toBe(weeks.length);
  });
  it("va de unas semanas antes de la más temprana a muchas después de la más tardía", () => {
    // hoy (8 nov) cae en la semana del 2 nov; se ve la del 9 nov
    expect(weeks[0]!.start).toBe("2026-09-07"); // 2 nov − 8 semanas
    expect(weeks[weeks.length - 1]!.start).toBe("2028-05-08"); // 9 nov 2026 + 78 semanas
    expect(weeks).toHaveLength(WEEK_PICKER_BACK + 1 + 1 + WEEK_PICKER_AHEAD);
  });
  it("marca la semana que se ve y la de hoy", () => {
    expect(weeks.filter((w) => w.selected).map((w) => w.start)).toEqual(["2026-11-09"]);
    expect(weeks.filter((w) => w.current).map((w) => w.start)).toEqual(["2026-11-02"]);
  });
  it("cada semana cuenta en el mes de su jueves", () => {
    // 26 oct – 1 nov (jueves 29 oct) es de octubre; 30 nov – 6 dic (jueves 3 dic) es de diciembre
    const oct = months.find((m) => m.key === "2026-10")!;
    const nov = months.find((m) => m.key === "2026-11")!;
    expect(oct.weeks.map((w) => w.start)).toContain("2026-10-26");
    expect(nov.weeks.map((w) => w.start)).not.toContain("2026-10-26");
    expect(nov.weeks.map((w) => w.start)).not.toContain("2026-11-30");
    expect(nov.label).toBe("Noviembre 2026");
    expect(nov.weeks[0]).toMatchObject({ start: "2026-11-02", number: 45, range: "2 nov – 8 nov" });
  });
  it("si se ve una semana lejana, también se ofrecen las de después y las de hoy", () => {
    const far = weekPickerMonths("2027-06-14", "2026-11-08").flatMap((m) => m.weeks);
    expect(far[0]!.start).toBe("2026-09-07");
    expect(far.some((w) => w.current)).toBe(true);
    expect(far.find((w) => w.selected)!.start).toBe("2027-06-14");
    expect(far[far.length - 1]!.start).toBe("2028-12-11"); // 14 jun 2027 + 78 semanas
  });
  it("si se ve una semana pasada, empieza antes de ella", () => {
    const past = weekPickerMonths("2026-01-07", "2026-11-08").flatMap((m) => m.weeks);
    expect(past[0]!.start).toBe("2025-11-10"); // 5 ene 2026 − 8 semanas
    expect(past.some((w) => w.current)).toBe(true);
  });
});
