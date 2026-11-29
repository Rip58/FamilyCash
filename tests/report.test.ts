import { availableModules, buildShareModel, colorEmoji, pdfShareModel, shareModelToText } from "@/lib/report-share";
import { describe, expect, it } from "vitest";
import type { NoteView } from "@/lib/notes";
import {
  type DayEntryLite, type DepartmentLite, type EmployeeLite, type StatusTypeLite,
  getDayRoster, getWeekGrid,
} from "@/lib/schedule";
import {
  DEFAULT_SHIFT, buildDayReport, buildWeekSummary, formatDuration, lateMinutes, leaveDelta,
  minutesFromShiftStart, reportToText,
} from "@/lib/report";

const note = (o: Partial<NoteView>): NoteView => ({
  id: "n", date: "2026-09-28", time: null, type: "NOTE", done: false, text: "", employeeId: null, employeeName: null,
  departmentId: null, departmentName: null, sectionId: null, sectionName: null, photos: [], ...o, employeeIds: o.employeeIds ?? (o.employeeId ? [o.employeeId] : []),
});

const st = (code: string, label: string, isWorking: boolean, sortOrder: number): StatusTypeLite => ({
  id: `st-${code}`, code, label, color: "#000", isWorking, sortOrder,
});
const WORK = st("WORK", "Trabaja", true, 0);
const OFF = st("OFF", "Fiesta", false, 1);
const VACATION = st("VACATION", "Vacaciones", false, 2);
const SICK = st("SICK", "Baja laboral", false, 3);
const ABSENT = st("ABSENT", "Falta", false, 5);
const statusTypes = [WORK, OFF, SICK, ABSENT];

const dep = (id: string, name: string, sortOrder: number, targetStaff: number): DepartmentLite => ({
  id, name, color: "#123456", sortOrder, targetStaff,
});
const departments = [dep("drog", "Droguería", 0, 2), dep("bot", "Botellería", 1, 1)];
const emp = (id: string, o: Partial<EmployeeLite> = {}): EmployeeLite => ({
  id, name: id, startDate: null, defaultDepartmentId: "drog", sortOrder: 0, fixedDaysOff: [], active: true, ...o,
});
const entry = (employeeId: string, date: string, s: StatusTypeLite, o: Partial<DayEntryLite> = {}): DayEntryLite => ({
  employeeId, date, statusTypeId: s.id, departmentId: null, reason: null,
  arrivedAt: null, leftAt: null, timeReason: null, segments: [], ...o,
});
const seg = (start: string, end: string, label: string, sortOrder = 0) => ({
  sectionId: null, label, start, end, note: null, sortOrder,
});

const MON = "2026-09-28";
const sections = [{ id: "sec1", name: "Cerveza" }];

describe("tiempo desde el inicio del turno", () => {
  it("cruza medianoche", () => {
    expect(minutesFromShiftStart("21:30", "21:30")).toBe(0);
    expect(minutesFromShiftStart("23:00", "21:30")).toBe(90);
    expect(minutesFromShiftStart("00:30", "21:30")).toBe(180);
    expect(minutesFromShiftStart("06:30", "21:30")).toBe(540);
  });
  it("salir antes / después del fin de turno", () => {
    expect(leaveDelta("06:30", DEFAULT_SHIFT)).toBe(0);
    expect(leaveDelta("07:30", DEFAULT_SHIFT)).toBe(60);
    expect(leaveDelta("04:00", DEFAULT_SHIFT)).toBe(-150);
    expect(leaveDelta("23:45", DEFAULT_SHIFT)).toBe(-405);
  });
  it("llegada tarde", () => {
    expect(lateMinutes("22:15", DEFAULT_SHIFT)).toBe(45);
    expect(lateMinutes("00:10", DEFAULT_SHIFT)).toBe(160);
    expect(lateMinutes("21:00", DEFAULT_SHIFT)).toBe(0);
  });
  it("formatea duraciones", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(60)).toBe("1 h");
    expect(formatDuration(75)).toBe("1 h 15 min");
  });
});

function report() {
  const employees = [
    emp("Ana", { sortOrder: 0 }),
    emp("Beto", { sortOrder: 1 }),
    emp("Carla", { sortOrder: 2, defaultDepartmentId: "bot" }),
    emp("Dani", { sortOrder: 3 }),
    emp("Eva", { sortOrder: 4, defaultDepartmentId: "bot" }),
  ];
  const entries = [
    entry("Ana", MON, WORK, {
      arrivedAt: "22:15", timeReason: "Tren",
      segments: [seg("21:30", "05:00", "Cerveza", 0), seg("05:00", "06:30", "Chocolate", 1)],
    }),
    entry("Beto", MON, WORK, { leftAt: "04:00", timeReason: "Médico" }),
    entry("Carla", MON, WORK, { departmentId: "drog" }),
    entry("Dani", MON, SICK, { reason: "Gripe" }),
    entry("Eva", MON, WORK, { leftAt: "07:30", timeReason: "Inventario" }),
  ];
  const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes });
  return buildDayReport({
    roster, shift: DEFAULT_SHIFT, sections, departments,
    notes: [note({ id: "b", employeeId: "beto", employeeName: "Beto", text: "Rápido" }), note({ id: "g", text: "Noche tranquila" })],
  });
}

describe("buildDayReport", () => {
  const r = report();
  it("varias notas de la noche, generales y de empleado", () => {
    const t = reportToText({ ...r, notes: [note({ text: "Han llegado todos a la hora" }), note({ employeeId: "x", employeeName: "Ana", text: "Muy bien con el inventario" })] });
    expect(t).toContain("📝 NOTAS DE LA NOCHE\n• Han llegado todos a la hora\n• Ana: Muy bien con el inventario");
  });
  it("tareas, departamento, tipo y fotos en las notas", () => {
    const t = reportToText({ ...r, notes: [
      note({ id: "t1", employeeId: "x", employeeName: "Ana", type: "TASK", text: "Apuntar horas extra en el Excel" }),
      note({ id: "t2", departmentId: "d", departmentName: "Droguería", type: "TASK", done: true, text: "Pedir cajas" }),
      note({ id: "t3", type: "INCIDENT", text: "Palé roto", sectionName: "Cerveza", photos: [{ id: "p", url: "u", width: 1, height: 1, size: 1 }] }),
    ] });
    expect(t).toContain("• Ana: ☐ Apuntar horas extra en el Excel");
    expect(t).toContain("• Droguería: ✅ Pedir cajas");
    expect(t).toContain("• Incidencia: Palé roto [Cerveza] (📷 1)");
  });
  it("al compartir, las notas de la misma persona van juntas", () => {
    const t = reportToText({ ...r, notes: [
      note({ id: "1", employeeId: "c", employeeName: "Claudia", departmentId: "p", departmentName: "Palets", text: "No podrá venir" }),
      note({ id: "2", text: "Tolva atascada" }),
      note({ id: "3", employeeId: "c", employeeName: "Claudia", text: "Zapatos talla 41" }),
      note({ id: "4", employeeId: "j", employeeName: "Juan", text: "Zapatos talla 41" }),
    ] });
    expect(t).toContain("📝 NOTAS DE LA NOCHE\n• Tolva atascada\n• Claudia:\n   – Palets: No podrá venir\n   – Zapatos talla 41\n• Juan: Zapatos talla 41");
  });
  it("las notas generales van primero", () => {
    expect(r.notes.map((n) => n.text)).toEqual(["Noche tranquila", "Rápido"]);
    expect(reportToText(r)).toContain("📝 NOTAS DE LA NOCHE\n• Noche tranquila\n• Beto: Rápido");
  });
  it("incidencias", () => {
    expect(r.lateArrivals).toEqual([{ name: "Ana", arrivedAt: "22:15", minutes: 45, reason: "Tren" }]);
    expect(r.leaveDeviations.map((d) => [d.name, d.kind, d.minutes])).toEqual([
      ["Beto", "early", 150],
      ["Eva", "stayed", 60],
    ]);
    expect(r.absences[0]).toMatchObject({ label: "Baja laboral", members: [{ name: "Dani", reason: "Gripe" }] });
  });
  it("tramos y departamento movido", () => {
    const ana = r.departments[0]!.members.find((m) => m.name === "Ana")!;
    expect(ana.segments.map((s) => [s.relStart, s.relEnd])).toEqual([[0, 450], [450, 540]]);
    const carla = r.departments[0]!.members.find((m) => m.name === "Carla")!;
    expect(carla.movedFrom).toBe("Botellería");
    expect(r.shift.breakFrom).toBe(270);
    expect(r.shift.breakTo).toBe(330);
  });
  it("texto para compartir", () => {
    const t = reportToText(r);
    expect(t).toContain("🌙 INFORME DE NOCHE\n📅 Lunes 28 sep");
    expect(t).toContain("Beto se va 2 h 30 min antes (sale a las 04:00) — Médico");
    expect(t).toContain("Eva se queda 1 h más");
    expect(t).toContain("🤒 BAJAS (1)\nDani (Gripe)");
    expect(t).not.toContain("FALTAN");
    expect(t).toContain("Ana llega tarde a las 22:15 (+45 min) — Tren");
    // Orden: trabajan → fiesta → faltan.
    expect(t.indexOf("TRABAJAN")).toBeGreaterThan(0);
    expect(t.indexOf("BAJAS")).toBeGreaterThan(t.indexOf("TRABAJAN"));
    // «Trabajan» agrupa por departamento.
    expect(t).toMatch(/✅ TRABAJAN \(\d+\)\n[^\n]*Ana[^\n]*/);
    expect(t).not.toContain("Droguería:");
    expect(t).not.toContain("*");
    expect(t).not.toContain("de Botellería");
    expect(t).toContain("Noche tranquila");
  });
});

describe("horas extra en informes", () => {
  const employees = [emp("Ana"), emp("Beto", { defaultDepartmentId: "bot" })];
  const entries = [
    entry("Ana", MON, WORK, { extraMinutes: 60, extraNote: "Camión" }),
    entry("Beto", MON, WORK, { extraMinutes: 30 }),
    entry("Ana", "2026-09-29", WORK, { extraMinutes: 45 }),
    entry("Beto", "2026-09-30", SICK, { extraMinutes: 120 }),
  ];
  it("bloque diario con total y texto compartido", () => {
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes });
    const r = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments });
    expect(r.overtime.totalMinutes).toBe(90);
    expect(r.overtime.items.map((i) => i.name)).toEqual(["Ana", "Beto"]);
    const t = reportToText(r);
    expect(t).toContain("⏱️ HORAS EXTRA (total 1 h 30 min)");
    expect(t).toContain("• Ana: +1 h — Camión");
    expect(t).toContain("• Beto: +30 min");
  });
  it("sin horas extra no hay bloque", () => {
    const roster = getDayRoster({ date: MON, employees, entries: [], departments, statusTypes });
    const r = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments });
    expect(r.overtime.items).toEqual([]);
    expect(reportToText(r)).not.toContain("HORAS EXTRA");
  });
  it("suma semanal por empleado ignora días que no trabaja", () => {
    const grid = getWeekGrid({ date: MON, employees, entries, departments, statusTypes, daysOffPerWeek: 2 });
    const rosters = grid.days.map((date) => getDayRoster({ date, employees, entries, departments, statusTypes }));
    const s = buildWeekSummary({ date: MON, grid, statusTypes, rosters, shift: DEFAULT_SHIFT });
    expect(s.byEmployee.find((e) => e.name === "Ana")!.extraMinutes).toBe(105);
    expect(s.byEmployee.find((e) => e.name === "Beto")!.extraMinutes).toBe(30);
    expect(s.totalExtraMinutes).toBe(135);
  });
});

describe("buildWeekSummary", () => {
  it("cuenta ausencias, tardes y departamentos vacíos", () => {
    const employees = [emp("Ana", { fixedDaysOff: [5, 6] }), emp("Beto", { defaultDepartmentId: "bot" })];
    const entries = [
      entry("Ana", MON, WORK, { arrivedAt: "22:00" }),
      entry("Beto", MON, SICK, { reason: "Gripe" }),
      entry("Beto", "2026-09-29", SICK),
    ];
    const grid = getWeekGrid({ date: MON, employees, entries, departments, statusTypes, daysOffPerWeek: 2 });
    const rosters = grid.days.map((date) =>
      getDayRoster({ date, employees, entries, departments, statusTypes }),
    );
    const s = buildWeekSummary({ date: MON, grid, statusTypes, rosters, shift: DEFAULT_SHIFT });
    expect(s.byType.map((t) => [t.status.code, t.count])).toEqual([["OFF", 2], ["SICK", 2]]);
    expect(s.totalLate).toBe(1);
    expect(s.byEmployee.find((e) => e.name === "Ana")).toMatchObject({ lateArrivals: 1, counts: { "st-OFF": 2 } });
    expect(s.emptyDays.map((d) => d.date)).toContain(MON);
    expect(s.emptyDays.find((d) => d.date === MON)!.departments).toEqual(["Botellería"]);
    expect(s.range).toBe("28 sep – 4 oct");
  });
});

describe("exportación visual", () => {
  it("color de departamento → emoji", () => {
    expect(colorEmoji("#ff3b30")).toBe("🟥");
    expect(colorEmoji("#34c759")).toBe("🟩");
    expect(colorEmoji("#007aff")).toBe("🟦");
    expect(colorEmoji("#ffcc00")).toBe("🟨");
    expect(colorEmoji("#8e8e93")).toBe("⬛");
    expect(colorEmoji("nada")).toBe("⬜");
  });
  it("faltan = les tocaba trabajar y no han venido; fiesta, vacaciones y bajas aparte", () => {
    const employees = [emp("Jorge"), emp("Mike"), emp("Mikael"), emp("Fran"), emp("Dani"), emp("Ana")];
    const entries = [
      entry("Jorge", MON, WORK, { actualStatusTypeId: SICK.id }),
      entry("Mike", MON, WORK, { actualStatusTypeId: OFF.id, reason: "No avisa" }),
      entry("Mikael", MON, ABSENT),
      entry("Fran", MON, OFF),
      entry("Dani", MON, SICK, { reason: "Gripe" }),
      entry("Ana", MON, WORK),
    ];
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes });
    const m = buildShareModel(buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments }));
    expect(m.off).toEqual(["Fran"]);
    expect(m.sick).toEqual([{ label: "Baja laboral", members: [{ name: "Dani", reason: "Gripe" }] }]);
    expect(m.missing.map((x) => x.name).sort()).toEqual(["Jorge", "Mikael", "Mike"]);
    expect(m.counts).toEqual({ working: 1, off: 1, vacation: 0, sick: 1, missing: 3 });
    const t = shareModelToText(m);
    expect(t).toContain("Mike, Jorge, Mikael");
    expect(t).toContain("• Mike: Incidencia: no ha venido — No avisa");
    expect(m.notes.find((g) => g.who === "Mike")?.incident).toEqual([true]);
    expect(t).toContain("Dani (Gripe)");
    const order = ["TRABAJAN", "FIESTA", "BAJAS", "FALTAN (3)"].map((k) => t.indexOf(k));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
  });
  it("fiesta pegada a vacaciones y ausencias efectivas se clasifican sin duplicar", () => {
    const employees = [emp("Ana"), emp("Luis"), emp("Dani"), emp("Eva"), emp("Sin", { defaultDepartmentId: null })];
    const entries = [entry("Ana", MON, OFF), entry("Ana", "2026-09-29", VACATION), entry("Luis", MON, WORK, { actualStatusTypeId: VACATION.id }), entry("Dani", MON, SICK), entry("Eva", MON, WORK, { actualStatusTypeId: SICK.id }), entry("Sin", MON, WORK)];
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes: [...statusTypes, VACATION] });
    const report = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments });
    const m = buildShareModel(report);
    expect(m.vacation.flatMap((g) => g.members.map((p) => p.name))).toEqual(["Ana"]);
    expect(m.sick.flatMap((g) => g.members.map((p) => p.name))).toEqual(["Dani"]);
    expect(m.missing.map((p) => p.name).sort()).toEqual(["Eva", "Luis"]);
    expect(m.working.at(-1)?.name).toBe("Sin asignar");
    expect(availableModules(report)).toContain("away");
    expect(buildShareModel(report, ["away"]).vacation).toEqual([]);
    expect(shareModelToText(m)).toContain("🌴 VACACIONES (1)");
  });
  it("los pasillos con datos hacen que el informe no esté vacío", () => {
    const roster = getDayRoster({ date: MON, employees: [], entries: [], departments, statusTypes });
    const aisleLogs = { drog: { startTime: "22:00", endTime: null, palletsUp: null, palletsDown: null, palletsSurplus: null, note: null, hidden: false, employeeIds: [] } };
    const r = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments, aisleLogs });
    expect(r.isEmpty).toBe(false);
    expect(availableModules(r)).toEqual(["aisles"]);
  });
  it("ofrece notas cuando el motivo de una falta genera una incidencia", () => {
    const employees = [emp("Ana")];
    const entries = [entry("Ana", MON, ABSENT, { reason: "Enferma" })];
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes });
    const r = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments });
    expect(availableModules(r)).toEqual(["missing", "notes"]);
    expect(buildShareModel(r, ["missing"]).notes).toEqual([]);
  });
  it("resumen de pasillos: quién, hora y palés (los sobrantes no restan, los bajados sin tocar sí); una persona en varios", () => {
    const deps = [...departments, dep("cer", "Cervezas", 2, 1), dep("vac", "Vacío", 3, 1)];
    const employees = [emp("Ana"), emp("Luis", { defaultDepartmentId: "bot", defaultExtraDepartmentIds: ["cer"] })];
    const entries = employees.map((e) => entry(e.id, MON, WORK));
    const roster = getDayRoster({ date: MON, employees, entries, departments: deps, statusTypes });
    const aisleLogs = {
      drog: { startTime: "22:10", endTime: "23:40", palletsUp: 14, palletsDown: 2, palletsSurplus: null, note: "Se encontró mal y paró", hidden: false, employeeIds: [] },
      cer: { startTime: null, endTime: null, palletsUp: 6, palletsDown: null, palletsSurplus: 3, note: null, hidden: false, employeeIds: [] },
      vac: { startTime: null, endTime: null, palletsUp: null, palletsDown: null, palletsSurplus: null, note: null, hidden: false, employeeIds: [] },
    };
    const report = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments: deps, aisleLogs });
    expect(report.aisles.map((a) => [a.name, a.people, a.done])).toEqual([
      ["Droguería", ["Ana"], 12],
      ["Cervezas", ["Luis"], 6],
    ]);
    // Bajados sin tocar restan; los sobrantes no.
    const m = buildShareModel(report);
    expect(m.pallets).toEqual({ up: 20, down: 2, surplus: 3, done: 18 });
    expect(m.aisles[0]).toMatchObject({ name: "Droguería", endTime: "23:40", up: 14, down: 2, surplus: null, done: 12, startTime: "22:10", note: "Se encontró mal y paró" });
    const t = shareModelToText(m);
    expect(t).toContain("📦 PASILLOS (18 palés hechos)");
    expect(t).toContain("Droguería: Ana · empezó 22:10 · acabó 23:40 · 14 subidos · 2 bajados sin tocar · 12 hechos · Nota: Se encontró mal y paró");
    expect(t).toContain("Cervezas: Luis · 6 subidos · 3 sobrantes · 6 hechos");
    expect(buildShareModel(buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments: deps })).aisles).toEqual([]);
  });
  it("pasillos separados (Leche y Café dentro de Droguería): cada uno con su gente y datos, en lugar del departamento", () => {
    const employees = [emp("Ana"), emp("Luis"), emp("Marta")];
    const entries = employees.map((e) => entry(e.id, MON, WORK));
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes });
    const sections = [
      { id: "lec", name: "Leche", departmentId: "drog", aisle: true },
      { id: "caf", name: "Café", departmentId: "drog", aisle: true },
      { id: "tar", name: "Tarea", departmentId: "drog", aisle: false },
    ];
    const aisleLogs = {
      drog: { startTime: "22:00", endTime: null, palletsUp: 99, palletsDown: null, palletsSurplus: null, note: null, hidden: false, employeeIds: [] },
      "drog:lec": { startTime: "22:10", endTime: "23:30", palletsUp: 8, palletsDown: 1, palletsSurplus: null, note: null, hidden: false, employeeIds: ["Luis", "Ana"] },
      "drog:caf": { startTime: null, endTime: null, palletsUp: 5, palletsDown: null, palletsSurplus: 2, note: "Se encontró mal", hidden: false, employeeIds: ["Marta"] },
    };
    const report = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections, departments, aisleLogs });
    expect(report.aisles.map((a) => [a.name, a.parent, a.people, a.done])).toEqual([
      ["Leche", "Droguería", ["Ana", "Luis"], 7],
      ["Café", "Droguería", ["Marta"], 5],
    ]);
    const m = buildShareModel(report);
    expect(m.pallets).toEqual({ up: 13, down: 1, surplus: 2, done: 12 });
    expect(shareModelToText(m)).toContain("Droguería › Leche: Ana, Luis · empezó 22:10 · acabó 23:30 · 8 subidos");
    // Un pasillo separado también se puede ocultar esa noche.
    const hid = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections, departments, aisleLogs: { ...aisleLogs, "drog:lec": { ...aisleLogs["drog:lec"], hidden: true } } });
    expect(hid.aisles.map((a) => a.name)).toEqual(["Café"]);
  });
  it("un pasillo oculto con el ojo esa noche no sale en el resumen", () => {
    const employees = [emp("Ana"), emp("Pau", { defaultDepartmentId: "bot" })];
    const entries = employees.map((e) => entry(e.id, MON, WORK));
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes });
    const aisleLogs = {
      drog: { startTime: "22:00", endTime: null, palletsUp: 5, palletsDown: null, palletsSurplus: null, note: null, hidden: false, employeeIds: [] },
      bot: { startTime: "22:00", endTime: null, palletsUp: 8, palletsDown: null, palletsSurplus: null, note: null, hidden: true, employeeIds: [] },
    };
    const m = buildShareModel(buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments, aisleLogs }));
    expect(m.aisles.map((a) => a.name)).toEqual(["Droguería"]);
    expect(m.pallets?.up).toBe(5);
  });
  it("notificaciones: salen aparte de las notas, con su conformidad y su firma, y siempre en el informe del PDF", () => {
    const employees = [emp("Ana")];
    const roster = getDayRoster({ date: MON, employees, entries: [entry("Ana", MON, WORK)], departments, statusTypes });
    const sig = "data:image/png;base64,iVBORw0KGgo=";
    const photo = { id: "p", url: "/api/files/x.webp", width: 10, height: 10 } as NoteView["photos"][number];
    const notes = [
      note({ id: "n1", text: "Palé roto" }),
      note({
        id: "n2", type: "NOTIFICATION", text: "Ha llegado tarde 3 veces", employeeId: "Ana", employeeName: "Ana",
        agreement: "DISAGREE", signature: sig, signedAt: "2026-09-28T22:40:00.000Z", signedById: "Ana", signedByName: "Ana", photos: [photo],
      }),
      note({ id: "n3", type: "NOTIFICATION", text: "Aviso de uniforme", employeeId: "Ana", employeeName: "Ana" }),
    ];
    const report = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments, notes });
    const m = buildShareModel(report);
    expect(m.notes.flatMap((g) => g.items)).toEqual(["Palé roto"]);
    expect(m.notifications.map((n) => [n.who, n.agreement, n.signature ? "firma" : null])).toEqual([
      ["Ana", "DISAGREE", "firma"],
      ["Ana", null, null],
    ]);
    const t = shareModelToText(m);
    expect(t).toContain("✍️ NOTIFICACIONES (2)");
    expect(t).toMatch(/• Ana: Ha llegado tarde 3 veces — ❌ No conforme · firmada por Ana \(/);
    expect(t).toContain("• Ana: Aviso de uniforme — ⏳ Pendiente de firma");
    // La que tiene foto sigue en el informe (lleva la firma); su foto va además en su hoja.
    expect(pdfShareModel(report).notifications).toHaveLength(2);
  });
  it("módulos quitados: no salen en el modelo, el texto ni el recuento, y no se cuela «sin incidencias»", () => {
    const employees = [emp("Ana"), emp("Luis"), emp("Dani")];
    const entries = [entry("Ana", MON, WORK, { arrivedAt: "22:15" }), entry("Luis", MON, ABSENT, { reason: "No avisa" }), entry("Dani", MON, OFF)];
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes });
    const aisleLogs = { drog: { startTime: "22:00", endTime: null, palletsUp: 5, palletsDown: null, palletsSurplus: null, note: null, hidden: false, employeeIds: [] } };
    const report = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments, aisleLogs, notes: [note({ text: "Todo bien" })] });
    const all = shareModelToText(buildShareModel(report));
    expect(all).toContain("📦 PASILLOS");
    expect(all).toContain("🏖️ FIESTA");
    expect(all).toContain("🔴 FALTAN");
    expect(all).toContain("Incidencia: no ha venido — No avisa");

    const m = buildShareModel(report, ["aisles", "off", "missing", "times", "notes"]);
    expect(m.hidden).toEqual(["aisles", "off", "missing", "times", "notes"]);
    expect([m.aisles, m.pallets, m.off, m.missing, m.times, m.notes]).toEqual([[], null, [], [], [], []]);
    const t = shareModelToText(m);
    expect(t).toContain("✅ 1 trabajan");
    for (const x of ["PASILLOS", "FIESTA", "FALTAN", "HORARIOS", "NOTAS", "Incidencia", "faltan", "Sin incidencias"]) expect(t).not.toContain(x);
    // Sin «Trabajan» ni los demás recuentos, no queda la línea de resumen.
    const none = shareModelToText(buildShareModel(report, ["working", "off", "away", "missing"]));
    expect(none).not.toContain("trabajan");
    expect(none).toContain("📅");
  });
  it("«Trabajan» muestra cada pasillo y marca las coberturas", () => {
    const deps = [...departments, dep("cer", "Cervezas", 2, 1), dep("ace", "Aceitunas", 3, 1)];
    const employees = [emp("Marta"), emp("Ana"), emp("Luis"), emp("Edwin", { defaultExtraDepartmentIds: ["cer", "ace"] }), emp("Pau", { defaultDepartmentId: "bot" })];
    const entries = employees.map((e) => entry(e.id, MON, WORK));
    const roster = getDayRoster({ date: MON, employees, entries, departments: deps, statusTypes });
    const m = buildShareModel(buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments: deps }));
    expect(m.working.map((g) => g.name)).toEqual(["Droguería", "Botellería", "Cervezas", "Aceitunas"]);
    expect(m.working[2]?.people).toEqual([{ name: "Edwin", covering: true }]);
    expect(m.counts.working).toBe(5);
    expect(shareModelToText(m)).toContain("Edwin (cubre)");
  });
  it("PDF: las notas con foto no se repiten en la 1.ª página (van con su foto)", () => {
    const roster = getDayRoster({ date: MON, employees: [emp("Ana")], entries: [entry("Ana", MON, WORK)], departments, statusTypes });
    const photo = { id: "p", url: "/api/files/x.webp", width: 10, height: 10 } as NoteView["photos"][number];
    const notes = [note({ id: "a", text: "Sin foto" }), note({ id: "b", text: "Palé roto", photos: [photo] }), note({ id: "c", text: "Cámara", photos: [photo] })];
    const report = buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments, notes });
    const all = buildShareModel(report).notes.flatMap((g) => g.items).join("|");
    expect(all).toContain("Palé roto");
    const pdf = pdfShareModel(report).notes.flatMap((g) => g.items);
    expect(pdf).toEqual(["Sin foto", "📷 2 notas con foto: en las páginas siguientes"]);
  });
  it("«Grupo»: departamento sin nadie que hacen los compañeros: no es vacío y no cuenta como persona", () => {
    const deps = [...departments, dep("cer", "Cervezas", 2, 1)];
    const employees = [emp("Ana"), emp("Pau", { defaultDepartmentId: "bot" })];
    const entries = employees.map((e) => entry(e.id, MON, WORK));
    const sinGrupo = getDayRoster({ date: MON, employees, entries, departments: deps, statusTypes });
    expect(sinGrupo.emptyDepartments.map((d) => d.name)).toEqual(["Cervezas"]);
    const roster = getDayRoster({ date: MON, employees, entries, departments: deps, statusTypes, groupCovers: [{ date: MON, departmentId: "cer" }, { date: "2026-09-29", departmentId: "bot" }] });
    expect(roster.emptyDepartments).toEqual([]);
    expect(roster.groupDepartments.map((d) => d.name)).toEqual(["Cervezas"]);
    const m = buildShareModel(buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments: deps }));
    // El «Grupo» no es una persona: no sale en «Trabajan» ni cuenta.
    expect(m.working.find((g) => g.name === "Cervezas")).toMatchObject({ group: true, people: [] });
    expect(availableModules(buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments: deps }))).toContain("working");
    expect(m.counts.working).toBe(2);
  });
  it("«Grupo» no cuenta si al final hay alguien en el departamento", () => {
    const employees = [emp("Ana")];
    const roster = getDayRoster({ date: MON, employees, entries: [entry("Ana", MON, WORK)], departments, statusTypes, groupCovers: [{ date: MON, departmentId: "drog" }] });
    expect(roster.groupDepartments).toEqual([]);
  });
  it("una falta resuelta en Semana (cambiada por su fiesta) sigue saliendo como falta esa noche", () => {
    // El planning ya dice fiesta (resuelta) y se quitó lo de Hoy; el registro de faltas guarda que faltó sin avisar.
    const employees = [emp("Cintya")];
    const entries = [entry("Cintya", MON, OFF)];
    const loggedAbsences = [
      { employeeId: "Cintya", date: MON, statusLabel: "Falta", reason: null, notified: false, resolution: "SWAP", resolutionNote: "cambiada por la fiesta del jue 1 oct" },
    ];
    const roster = getDayRoster({ date: MON, employees, entries, departments, statusTypes, loggedAbsences });
    const day = roster.absentByStatus.flatMap((g) => g.members)[0]!.day;
    expect(day.status.code).toBe("ABSENT");
    expect(day.reason).toBe("no avisó · cambiada por la fiesta del jue 1 oct");
    const m = buildShareModel(buildDayReport({ roster, shift: DEFAULT_SHIFT, sections: [], departments }));
    expect(m.off).toEqual([]);
    expect(m.missing.map((x) => x.name)).toEqual(["Cintya"]);
    // Sin resolver todavía (sin resolution) o si al final trabajó, no se toca.
    const sinResolver = getDayRoster({ date: MON, employees, entries, departments, statusTypes, loggedAbsences: [{ ...loggedAbsences[0]!, resolution: null }] });
    expect(sinResolver.absentByStatus.flatMap((g) => g.members)[0]!.day.status.code).toBe("OFF");
    const trabajo = getDayRoster({ date: MON, employees, entries: [entry("Cintya", MON, WORK)], departments, statusTypes, loggedAbsences });
    expect(trabajo.presentCount).toBe(1);
  });
});
