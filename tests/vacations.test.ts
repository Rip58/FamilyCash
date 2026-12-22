import { describe, expect, it } from "vitest";
import { deletionMessage, MAX_MESSAGE_TEXT, isTrivialPin, maxAtOnce, parseDepartmentMax, pickPin, vacationInvite, weekLabel } from "@/lib/vacations";

describe("PIN de vacaciones", () => {
  it("descarta los fáciles", () => {
    for (const p of ["0000", "1111", "1234", "4321", "6789", "123", "12a4"]) expect(isTrivialPin(p)).toBe(true);
    for (const p of ["4821", "1357", "0912"]) expect(isTrivialPin(p)).toBe(false);
  });
  it("nunca repite uno ya dado", () => {
    const taken = new Set(["4821"]);
    let n = 0;
    const seq = [0.4821, 0.4821, 0.1111, 0.5309];
    expect(pickPin(taken, () => seq[n++ % seq.length]!)).toBe("5309");
  });
  it("encuentra hueco aunque el azar falle", () => {
    const taken = new Set(Array.from({ length: 9000 }, (_, i) => String(i).padStart(4, "0")));
    const pin = pickPin(taken, () => 0);
    expect(taken.has(pin)).toBe(false);
    expect(isTrivialPin(pin)).toBe(false);
  });
});

describe("máximo a la vez", () => {
  const c = { defaultMax: 2, departmentMax: { drog: 1 } };
  it("por departamento, con el general para el resto", () => {
    expect(maxAtOnce(c, "drog")).toBe(1);
    expect(maxAtOnce(c, "bot")).toBe(2);
    expect(maxAtOnce(c, null)).toBe(2);
  });
  it("una semana con su propio máximo manda", () => {
    expect(maxAtOnce(c, "drog", { maxOverride: 3 })).toBe(3);
    expect(maxAtOnce(c, "drog", { maxOverride: null })).toBe(1);
  });
  it("lee el JSON de la BD sin fiarse", () => {
    expect(parseDepartmentMax({ a: 1, b: "2", c: -1, d: 1.5 })).toEqual({ a: 1 });
    expect(parseDepartmentMax(null)).toEqual({});
  });
});

describe("textos", () => {
  it("semana con su número y fechas", () => {
    expect(weekLabel("2027-07-26")).toBe("S30 · 26 jul – 1 ago");
  });
  it("mensaje para WhatsApp con enlace, PIN y plazo", () => {
    expect(vacationInvite("Cintya Sanchez", "https://x.app/vacaciones", "4821", { year: 2027, deadline: "2027-01-30" })).toBe(
      "Hola Cintya: elige tus vacaciones de 2027 aquí https://x.app/vacaciones con tu PIN 4821. Tienes hasta el 30/1/2027.",
    );
  });
});

import { checkVacations, countedDays, rangeLabel, vacationLockAfter, vacationSpan } from "@/lib/vacations";

const kinds = (s: ReturnType<typeof vacationSpan>) => s.days.map((d) => `${d.date.slice(5)}${d.kind === "work" ? "T" : "F"}`).join(" ");

describe("días de un periodo (22 laborables, 2 de fiesta por semana)", () => {
  it("semana entera: L–V descuentan, S–D son su fiesta", () => {
    const s = vacationSpan({ start: "2027-08-02", end: "2027-08-08" });
    expect(s.counted).toBe(5);
    expect(s.last).toBe("2027-08-08");
  });
  it("de lunes a viernes: se añaden sábado y domingo", () => {
    const s = vacationSpan({ start: "2027-08-02", end: "2027-08-06" });
    expect(s.counted).toBe(5);
    expect(s.last).toBe("2027-08-08");
  });
  it("3 días de miércoles a viernes: + sábado y domingo = 5 días, descuenta 3", () => {
    const s = vacationSpan({ start: "2027-07-07", end: "2027-07-09" });
    expect(kinds(s)).toBe("07-07T 07-08T 07-09T 07-10F 07-11F");
    expect(s.counted).toBe(3);
  });
  it("3 días de lunes a miércoles: la fiesta va al final (jueves y viernes)", () => {
    const s = vacationSpan({ start: "2027-07-05", end: "2027-07-07" });
    expect(kinds(s)).toBe("07-05T 07-06T 07-07T 07-08F 07-09F");
    expect(s.counted).toBe(3);
  });
  it("dos semanas y media: cada fin de semana es fiesta y la última semana completa sus 2", () => {
    const s = vacationSpan({ start: "2027-08-02", end: "2027-08-18" });
    expect(s.counted).toBe(13);
    expect(s.last).toBe("2027-08-20");
  });
  it("acabar en sábado: solo se añade el domingo", () => {
    expect(vacationSpan({ start: "2027-07-07", end: "2027-07-10" }).last).toBe("2027-07-11");
  });
  it("etiqueta con la fiesta incluida", () => {
    expect(rangeLabel({ start: "2027-07-07", end: "2027-07-09" })).toBe("7 jul – 11 jul");
  });
});

describe("comprobar lo que pide el empleado", () => {
  const rules = { year: 2027, workDays: 22, blocked: new Set(["2027-07-26"]) };
  it("vale si cabe en sus 22 días y no pisa nada", () => {
    const r = [{ start: "2027-08-02", end: "2027-08-15" }, { start: "2027-07-07", end: "2027-07-09" }];
    expect(checkVacations(r, rules)).toBeNull();
    expect(countedDays(r)).toBe(13);
  });
  it("no deja pasarse de los días", () => {
    const r = [{ start: "2027-03-01", end: "2027-04-04" }];
    expect(checkVacations(r, rules)).toBe("Te pasas: 25 de 22 días laborables.");
  });
  it("no deja coger una semana bloqueada", () => {
    expect(checkVacations([{ start: "2027-07-28", end: "2027-07-30" }], rules)).toMatch(/26 jul no se puede/);
  });
  it("la fiesta que se añade al final también cuenta para no pisarse", () => {
    const r = [{ start: "2027-07-05", end: "2027-07-07" }, { start: "2027-07-09", end: "2027-07-09" }];
    expect(checkVacations(r, rules)).toMatch(/se pisan/);
  });
  it("solo días del año y al menos uno de lunes a viernes", () => {
    expect(checkVacations([{ start: "2026-12-28", end: "2027-01-01" }], rules)).toMatch(/2027/);
    expect(checkVacations([{ start: "2027-07-10", end: "2027-07-11" }], rules)).toMatch(/al menos un día/);
  });
});

describe("bloqueo del PIN de vacaciones", () => {
  it("15 minutos cada 5 fallos", () => {
    const now = new Date("2027-01-10T10:00:00Z");
    expect(vacationLockAfter(4, now)).toBeNull();
    expect(vacationLockAfter(5, now)?.toISOString()).toBe("2027-01-10T10:15:00.000Z");
    expect(vacationLockAfter(10, now)).not.toBeNull();
  });
});

import { vacationWeekGrid, yearWeeks } from "@/lib/vacations";

describe("vista general de una semana", () => {
  const departments = [
    { id: "drog", name: "Droguería", color: "#0ea5e9", secondary: false },
    { id: "comod", name: "Comodín", color: "#999", secondary: true },
  ];
  const employees = [
    { id: "c", name: "Cintya", departmentId: "drog" },
    { id: "a", name: "Alex", departmentId: "drog" },
    { id: "f", name: "Fabian", departmentId: null },
    { id: "k", name: "Kim", departmentId: "comod" },
  ];
  const periods = [
    { employeeId: "c", start: "2027-08-02", end: "2027-08-13", status: "SENT" },
    { employeeId: "a", start: "2027-08-09", end: "2027-08-20", status: "SENT" },
    { employeeId: "f", start: "2027-08-11", end: "2027-08-13", status: "OK" },
    { employeeId: "k", start: "2027-08-09", end: "2027-08-13", status: "SENT" },
  ];
  const campaign = { defaultMax: 2, departmentMax: { drog: 1 } };

  it("cuenta por departamento y marca lo que pasa del máximo", () => {
    const g = vacationWeekGrid({ monday: "2027-08-09", employees, departments, periods, campaign, week: null });
    const drog = g.groups.find((x) => x.id === "drog")!;
    expect(drog.max).toBe(1);
    expect(drog.counts).toEqual([2, 2, 2, 2, 2, 0, 0]);
    expect(drog.over).toEqual([true, true, true, true, true, false, false]);
    expect(drog.rows[0]!.cells.join()).toBe("work,work,work,work,work,fiesta,fiesta");
    const none = g.groups.find((x) => x.id === "none")!;
    expect(none.rows[0]!.cells.join()).toBe(",,work,work,work,fiesta,fiesta");
    expect(none.over.some(Boolean)).toBe(false);
    expect(g.groups.find((x) => x.id === "comod")!.max).toBeNull();
    expect(g.overDays).toBe(5);
  });
  it("una semana con otro máximo lo cambia para todos los que cuentan", () => {
    const g = vacationWeekGrid({ monday: "2027-08-09", employees, departments, periods, campaign, week: { maxOverride: 2 } });
    expect(g.overDays).toBe(0);
  });
  it("semanas del año, la primera empieza en diciembre", () => {
    const w = yearWeeks(2027);
    expect(w[0]).toBe("2026-12-28");
    expect(w.at(-1)).toBe("2027-12-27");
    expect(w).toHaveLength(53);
  });
});

import { groupWeekRules, mondaysBetween, ruleRangeLabel } from "@/lib/vacations";

describe("semanas con regla por fechas", () => {
  it("de una fecha a otra = todas las semanas que tocan", () => {
    expect(mondaysBetween("2027-07-28", "2027-08-10")).toEqual(["2027-07-26", "2027-08-02", "2027-08-09"]);
    expect(mondaysBetween("2027-08-10", "2027-07-28")).toHaveLength(3);
    expect(mondaysBetween("2027-07-28", "2027-07-28")).toEqual(["2027-07-26"]);
  });
  it("las semanas seguidas con la misma regla salen juntas", () => {
    const w = (weekStart: string, reason: string | null, blocked = true, maxOverride: number | null = null) => ({ weekStart, blocked, reason, maxOverride });
    const g = groupWeekRules([w("2027-08-02", "Inventario"), w("2027-07-26", "Inventario"), w("2027-08-16", "Inventario"), w("2027-12-20", null, false, 1)]);
    expect(g.map((r) => [ruleRangeLabel(r), r.weeks, r.reason])).toEqual([
      ["26 jul – 8 ago", 2, "Inventario"],
      ["16 ago – 22 ago", 1, "Inventario"],
      ["20 dic – 26 dic", 1, null],
    ]);
  });
});

import { planningDaysFor, vacationConflicts } from "@/lib/vacations";

describe("solapes del año", () => {
  const departments = [{ id: "drog", name: "Droguería", color: "#0ea5e9", secondary: false }];
  const employees = [
    { id: "c", name: "Cintya", departmentId: "drog" },
    { id: "a", name: "Alex", departmentId: "drog" },
    { id: "f", name: "Fabian", departmentId: null },
    { id: "g", name: "Gerard", departmentId: null },
  ];
  const campaign = { defaultMax: 2, departmentMax: { drog: 1 } };
  it("junta los días seguidos (el fin de semana en medio no corta) y dice quién y qué periodos", () => {
    const periods = [
      { id: "p1", employeeId: "c", start: "2027-08-02", end: "2027-08-13", status: "SENT" },
      { id: "p2", employeeId: "a", start: "2027-08-09", end: "2027-08-20", status: "SENT" },
      { id: "p3", employeeId: "f", start: "2027-08-09", end: "2027-08-13", status: "SENT" },
      { id: "p4", employeeId: "g", start: "2027-08-09", end: "2027-08-13", status: "SENT" },
    ];
    const c = vacationConflicts({ year: 2027, employees, departments, periods, campaign, weeks: [] });
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ departmentId: "drog", from: "2027-08-09", to: "2027-08-13", employeeIds: ["a", "c"], max: 1 });
    expect(c[0]!.periodIds.sort()).toEqual(["p1", "p2"]);
  });
  it("una semana con más máximo quita el solape", () => {
    const periods = [
      { id: "p1", employeeId: "c", start: "2027-08-09", end: "2027-08-13", status: "SENT" },
      { id: "p2", employeeId: "a", start: "2027-08-09", end: "2027-08-13", status: "SENT" },
    ];
    const weeks = [{ weekStart: "2027-08-09", blocked: false, reason: null, maxOverride: 2 }];
    expect(vacationConflicts({ year: 2027, employees, departments, periods, campaign, weeks })).toEqual([]);
  });
  it("al pasar a Semana: vacaciones los que descuentan y fiesta los suyos", () => {
    expect(planningDaysFor({ start: "2027-07-05", end: "2027-07-07" }).map((d) => d.code).join()).toBe("VACATION,VACATION,VACATION,OFF,OFF");
  });
});

import { needsSignature, planSubmission } from "@/lib/vacations";

describe("enviar sin firma y firmar al final", () => {
  const p = (id: string, start: string, end: string, status: string) => ({ id, start, end, status });
  it("lo nuevo queda enviado, lo quitado se borra y lo del planning queda «quiere quitarlo»", () => {
    const stored = [p("a", "2027-07-05", "2027-07-09", "APPLIED"), p("b", "2027-08-02", "2027-08-13", "OK"), p("c", "2027-12-20", "2027-12-24", "SENT")];
    const r = planSubmission(stored, [{ start: "2027-12-20", end: "2027-12-24" }, { start: "2027-07-12", end: "2027-07-16" }]);
    expect(r).toEqual({ create: [{ start: "2027-07-12", end: "2027-07-16" }], remove: ["b"], cancel: ["a"], restore: [] });
  });
  it("si vuelve a poner lo que pidió quitar, vuelve a estar en el planning", () => {
    const r = planSubmission([p("a", "2027-07-05", "2027-07-09", "CANCEL")], [{ start: "2027-07-05", end: "2027-07-09" }]);
    expect(r.restore).toEqual(["a"]);
  });
  it("firma solo cuando todo está aprobado y es distinto de lo firmado", () => {
    const ok = [p("a", "2027-07-05", "2027-07-09", "APPLIED"), p("b", "2027-08-02", "2027-08-13", "OK")];
    expect(needsSignature(ok, null)).toBe(true);
    expect(needsSignature(ok, [{ start: "2027-08-02", end: "2027-08-13" }, { start: "2027-07-05", end: "2027-07-09" }])).toBe(false);
    expect(needsSignature([...ok, p("c", "2027-12-20", "2027-12-24", "SENT")], null)).toBe(false);
    expect(needsSignature([], null)).toBe(false);
  });
});

import { monthDays, vacationGrid, vacationYearSummary } from "@/lib/vacations";

describe("vistas de mes y año", () => {
  const departments = [
    { id: "a", name: "Droguería", color: null, secondary: false },
    { id: "b", name: "Drogal", color: null, secondary: false },
    { id: "s", name: "Comodín", color: null, secondary: true },
  ];
  const employees = [
    { id: "1", name: "Uno", departmentId: "a" }, { id: "2", name: "Dos", departmentId: "a" },
    { id: "3", name: "Tres", departmentId: "b" }, { id: "4", name: "Cuatro", departmentId: "b" },
    { id: "5", name: "Cinco", departmentId: "s" },
  ];
  const periods = employees.map((e) => ({ id: e.id, employeeId: e.id, start: "2027-07-05", end: "2027-07-16", status: "SENT" }));
  const campaign = { defaultMax: 1, departmentMax: {} };
  const weeks = [{ weekStart: "2027-07-12", blocked: true, reason: "Inventario", maxOverride: 2 }];
  it("genera meses y aplica el máximo de cada semana, contando fechas únicas", () => {
    expect(monthDays(2027, 1)).toHaveLength(28);
    expect(monthDays(2027, 6)).toHaveLength(31);
    const g = vacationGrid({ days: monthDays(2027, 6), employees, departments, periods, campaign, weekRule: (m) => weeks.find((w) => w.weekStart === m) ?? null });
    expect(g.groups[0]!.maxByDay[4]).toBe(1);
    expect(g.groups[0]!.maxByDay[11]).toBe(2);
    expect(g.groups[0]!.rows[0]!.periodIds[4]).toBe("1");
    expect(g.overDays).toBe(5);
  });
  it("resume picos, personas, reglas, abreviaturas y semanas en los extremos del año", () => {
    const s = vacationYearSummary({ year: 2027, employees, departments, periods, campaign, weeks });
    const over = s.rows.find((r) => r.monday === "2027-07-05")!;
    const full = s.rows.find((r) => r.monday === "2027-07-12")!;
    expect(over.label).toBe("5–11 jul");
    expect(s.rows.find((r) => r.monday === "2027-06-28")!.label).toBe("28 jun – 4 jul");
    expect(over.cells[0]).toEqual({ peak: 2, max: 1, level: "over" });
    expect(over.people).toBe(5);
    expect(full).toMatchObject({ blocked: true, reason: "Inventario" });
    expect(full.cells[0]).toEqual({ peak: 2, max: 2, level: "full" });
    expect(s.overWeeks).toBe(1);
    expect(new Set(s.departments.map((d) => d.short)).size).toBe(s.departments.length);
    expect(s.rows[0]!.monthIndex).toBe(0);
    expect(s.rows.at(-1)!.monthIndex).toBe(11);
  });
});


describe("mensaje al borrar un periodo", () => {
  const range = { start: "2027-07-05", end: "2027-07-16" };
  it("incluye el motivo recortado o termina sin motivo", () => {
    expect(deletionMessage(range, "  era de prueba  ")).toBe("He quitado tus vacaciones del 5 jul – 18 jul: era de prueba.");
    expect(deletionMessage(range, "  ")).toBe("He quitado tus vacaciones del 5 jul – 18 jul.");
  });
  it("limita la longitud del mensaje", () => {
    expect(deletionMessage(range, "x".repeat(2000))).toHaveLength(MAX_MESSAGE_TEXT);
  });
});

import { loadLevel, vacationDayLoad } from "@/lib/vacations";

describe("carga diaria de vacaciones", () => {
  it("incluye fiestas y todos los estados, solo para empleados activos", () => {
    const employees = ["a", "b", "c"].map((id) => ({ id, name: id, departmentId: null }));
    const periods = ["a", "b", "c", "inactivo"].map((employeeId) => ({
      id: employeeId, employeeId, start: "2027-07-07", end: "2027-07-09", status: "CANCEL",
    }));
    const [day] = vacationDayLoad({ days: ["2027-07-10"], employees, periods });
    expect(day!.people).toHaveLength(3);
    expect(day!.people.every((person) => person.kind === "fiesta" && person.status === "CANCEL")).toBe(true);
    expect([0, 1, 2, 3, 5].map(loadLevel)).toEqual([0, 1, 2, 3, 3]);
  });
});

import { vacationRequestRows } from "@/lib/vacations";

describe("filas de peticiones", () => {
  it("clasifica estados y excluye las cancelaciones del cómputo", () => {
    const ids = ["sin", "pendiente", "revision", "firma", "firmada"];
    const employees = ids.map((id) => ({ id, name: id, departmentId: null }));
    const range = { start: "2027-07-07", end: "2027-07-09" };
    const periods = [
      { ...range, employeeId: "pendiente", status: "CANCEL" },
      { ...range, employeeId: "revision", status: "REVIEW" },
      { ...range, employeeId: "firma", status: "OK" },
      { ...range, employeeId: "firmada", status: "APPLIED" },
    ];
    const rows = vacationRequestRows({ employees, departments: [], periods, submissions: [{ employeeId: "firmada", periods: [range] }], workDays: {} });
    expect(rows.map((row) => row.state)).toEqual(["Sin pedir", "Pendiente", "A revisar", "Falta firmar", "Firmada"]);
    expect(rows.map((row) => row.counted)).toEqual([0, 0, 3, 3, 3]);
  });
});

import { calendarStartMonth } from "@/lib/vacations";

describe("periodo inicial del calendario", () => {
  it("valida el año y el mes y limita diciembre a noviembre–diciembre", () => {
    expect(calendarStartMonth(2027, "2027-07-15", "2027-03")).toBe(2);
    expect(calendarStartMonth(2027, "2027-07-15", "2027-12")).toBe(10);
    expect(calendarStartMonth(2027, "2027-07-15", "2028-03")).toBe(6);
    expect(calendarStartMonth(2027, "2027-12-15", "2027-13")).toBe(10);
    expect(calendarStartMonth(2027, "2026-07-15")).toBe(0);
  });
});

import { vacationSignatureReview } from "@/lib/vacations";

describe("clasificación compartida de revisión y firma", () => {
  const range = { start: "2027-07-07", end: "2027-07-09" };
  it("conserva la revisión con una firma anterior y da prioridad a SENT y CANCEL", () => {
    const stored = [
      { ...range, employeeId: "a", status: "REVIEW" },
      { ...range, employeeId: "a", status: "SENT" },
      { ...range, employeeId: "a", status: "CANCEL" },
    ];
    expect(vacationSignatureReview(stored, [range])).toEqual({ needs: false, pending: true, review: true, reviewing: true });
    const [row] = vacationRequestRows({
      employees: [{ id: "a", name: "Ana", departmentId: "d" }],
      departments: [{ id: "d", name: "Droguería", color: "#123456", secondary: false }],
      periods: stored,
      submissions: [{ employeeId: "a", periods: [range] }],
      workDays: { a: 24 },
    });
    expect(row).toMatchObject({ state: "Pendiente", counted: 6, workDays: 24, departmentName: "Droguería", color: "#123456" });
  });
  it("pide otra firma cuando cambian los periodos aprobados y reconoce la firma actual", () => {
    const stored = [{ ...range, status: "OK" }];
    expect(vacationSignatureReview(stored, null)).toEqual({ needs: true, pending: false, review: false, reviewing: false });
    expect(vacationSignatureReview(stored, [range])).toEqual({ needs: false, pending: false, review: false, reviewing: false });
    expect(vacationSignatureReview([], [range])).toEqual({ needs: false, pending: false, review: false, reviewing: false });
  });
});
