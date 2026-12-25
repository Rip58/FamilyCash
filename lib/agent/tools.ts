/**
 * Herramientas del asistente (Claude): consultas de solo lectura y, si `AGENT_WRITE=1`, cambios del planning con vista
 * previa y confirmación. Todo el cálculo del día sale de lib/schedule.ts (`getEffectiveDay`, `getDayRoster`), igual que
 * la app, y los cambios pasan por `writePlanningDays` (la misma escritura de Semana). Solo servidor.
 */
import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "../db";
import { getLoggedAbsences } from "../absence-log";
import {
  type DateStr,
  addDays,
  diffDays,
  formatDayLong,
  fromDbDate,
  isDateStr,
  operationalToday,
  toDbDate,
  weekDays,
  WEEKDAY_LONG,
} from "../dates";
import { getGroupCovers } from "../group-covers";
import { formatOvertime, sumOvertimeByEmployee } from "../overtime";
import { writePlanningDays } from "../planning-write";
import { getDepartments, getEmployees, getEntriesBetween, getSettings, getStatusTypes, toEntryLite } from "../queries";
import {
  type DayEntryLite,
  type DayRoster,
  type EmployeeLite,
  type StatusTypeLite,
  getDayRoster,
  getEffectiveDay,
  hasStarted,
} from "../schedule";
import { VACATION_STATUS_LABEL, vacationSpan } from "../vacations";
import { agentToken, agentWriteEnabled } from "./auth";
import {
  type PlannedChange,
  buildAbsenceReport,
  confirmationCode,
  countByStatus,
  datesBetween,
  dateInfo,
  findEmployee,
  findStatus,
  groupConsecutive,
  isAgentWritable,
  peakDay,
  planMoveDayOff,
  resolveRange,
} from "./logic";
import { AgentError, type AgentTool } from "./mcp";

// ---- Utilidades comunes ------------------------------------------------------------------------------------------

const dateArg = (what: string) =>
  z.string().refine(isDateStr, "Debe ser una fecha AAAA-MM-DD válida").describe(`${what} (AAAA-MM-DD)`);
const employeeArg = z.string().min(1).max(80).describe("Nombre del empleado tal como lo diga el usuario («Cintya», «Fabián»…). No hace falta que sea exacto.");
const rangeArgs = {
  month: z.string().optional().describe("Un mes entero, AAAA-MM (por ejemplo 2026-11). Si el usuario solo dice el mes, deduce el año con la fecha de hoy (get_context) y, si hay duda, pregúntale."),
  from: z.string().optional().describe("Primer día (AAAA-MM-DD). Alternativa a `month`."),
  to: z.string().optional().describe("Último día (AAAA-MM-DD). Por defecto, igual que `from`."),
};

function tool<S extends z.ZodType>(def: {
  name: string;
  description: string;
  schema: S;
  write?: boolean;
  run: (args: z.infer<S>) => Promise<unknown>;
}): AgentTool {
  return def as unknown as AgentTool;
}

interface Base {
  today: DateStr;
  rollover: number;
  employees: EmployeeLite[];
  departments: Awaited<ReturnType<typeof getDepartments>>;
  statusTypes: StatusTypeLite[];
}

async function loadBase(): Promise<Base> {
  const [settings, employees, departments, statusTypes] = await Promise.all([
    getSettings(),
    getEmployees(),
    getDepartments(),
    getStatusTypes(),
  ]);
  return {
    today: operationalToday(new Date(), settings.dayRolloverHour),
    rollover: settings.dayRolloverHour,
    employees,
    departments,
    statusTypes,
  };
}

function needEmployee(query: string, employees: EmployeeLite[]): EmployeeLite {
  const m = findEmployee(query, employees);
  if (m.kind === "found") return m.employee;
  if (m.kind === "ambiguous") {
    throw new AgentError(`«${query}» puede ser varias personas: ${m.candidates.map((e) => e.name).join(", ")}. Pregunta al usuario cuál.`);
  }
  const names = employees.filter((e) => e.active).map((e) => e.name).join(", ");
  throw new AgentError(`No encuentro a nadie llamado «${query}». Plantilla activa: ${names}.`);
}

const rangeOrThrow = (input: { month?: string; from?: string; to?: string }, max?: number) => {
  const r = resolveRange(input, max);
  if (!r.ok) throw new AgentError(r.error);
  return r;
};

/** Rosters de varios días con los mismos datos que usa la app (entradas de ±7 días, «Grupo» y faltas del registro). */
async function loadRosters(
  base: Base,
  dates: DateStr[],
  override?: DayEntryLite[],
): Promise<{ rosters: Map<DateStr, DayRoster>; entries: DayEntryLite[] }> {
  const from = dates[0]!;
  const to = dates[dates.length - 1]!;
  const [entries, groupCovers, loggedAbsences] = await Promise.all([
    override ? Promise.resolve(override) : getEntriesBetween(addDays(from, -7), addDays(to, 7)),
    getGroupCovers(from, to),
    getLoggedAbsences(db, from, to),
  ]);
  const rosters = new Map<DateStr, DayRoster>();
  for (const date of dates) {
    rosters.set(
      date,
      getDayRoster({ date, employees: base.employees, entries, departments: base.departments, statusTypes: base.statusTypes, groupCovers, loggedAbsences }),
    );
  }
  return { rosters, entries };
}

const countOf = (r: DayRoster, ...codes: string[]) =>
  r.countsByStatus.filter((c) => codes.includes(c.status.code)).reduce((n, c) => n + c.count, 0);

// ---- Lectura -----------------------------------------------------------------------------------------------------

const getContext = tool({
  name: "get_context",
  description:
    "Empieza SIEMPRE por aquí: fecha de hoy (la noche cuenta en el día en que empieza el turno), las fechas de esta semana y la próxima " +
    "(para no calcular días de la semana), la plantilla, departamentos, estados posibles y si puedes cambiar el planning.",
  schema: z.object({}),
  run: async () => {
    const b = await loadBase();
    const dep = (id: string | null) => b.departments.find((d) => d.id === id)?.name ?? null;
    return {
      resumen: `Hoy es ${formatDayLong(b.today)} (${b.today}). Plantilla activa: ${b.employees.filter((e) => e.active).length} personas.`,
      hoy: dateInfo(b.today),
      nota: `La noche cuenta en el día en que EMPIEZA el turno; antes de las ${b.rollover}:00 todavía es la noche de ayer.`,
      semanas: {
        esta: weekDays(b.today).map(dateInfo),
        proxima: weekDays(addDays(b.today, 7)).map(dateInfo),
      },
      empleados: b.employees.map((e) => ({
        nombre: e.name,
        apodo: e.alias ?? null,
        activo: e.active,
        departamento: dep(e.defaultDepartmentId),
        fiestasFijas: e.fixedDaysOff.map((i) => WEEKDAY_LONG[i]!.toLowerCase()),
        empiezaEl: e.startDate,
      })),
      departamentos: b.departments.filter((d) => d.active !== false).map((d) => ({ nombre: d.name, plazas: d.targetStaff, secundario: !!d.secondary })),
      estados: b.statusTypes.map((s) => ({ codigo: s.code, etiqueta: s.label, trabaja: s.isWorking })),
      puedeCambiarPlanning: agentWriteEnabled(),
    };
  },
});

const absences = tool({
  name: "absences",
  description:
    "Faltas de UNA persona en un periodo (noches en que tocaba trabajar y no vino, más las del registro de faltas, que cuentan aunque luego se cambiara el día). " +
    "Devuelve el total, cada falta con motivo y si avisó, y cuántos días tuvo de cada estado (trabaja, fiesta, vacaciones, baja…).",
  schema: z.object({ employee: employeeArg, ...rangeArgs }),
  run: async (a) => {
    const { from, to } = rangeOrThrow(a);
    const b = await loadBase();
    const emp = needEmployee(a.employee, b.employees);
    const [rows, logged] = await Promise.all([
      db.dayEntry.findMany({
        where: { employeeId: emp.id, date: { gte: toDbDate(from), lte: toDbDate(to) } },
        include: { segments: { orderBy: { sortOrder: "asc" } } },
      }),
      db.absence.findMany({ where: { employeeId: emp.id, date: { gte: toDbDate(from), lte: toDbDate(to) } }, orderBy: { date: "asc" } }),
    ]);
    const entries = rows.map(toEntryLite);
    const days = datesBetween(from, to)
      .filter((d) => hasStarted(emp, d))
      .map((d) => getEffectiveDay(emp, d, entries.find((e) => e.date === d), b.statusTypes));
    const report = buildAbsenceReport({
      days,
      today: b.today,
      logged: logged.map((l) => ({ date: fromDbDate(l.date), statusLabel: l.statusLabel, reason: l.reason, notified: l.notified, resolution: l.resolution, resolutionNote: l.resolutionNote })),
    });
    const n = report.total;
    return {
      resumen:
        n === 0
          ? `${emp.name} no tiene faltas entre ${from} y ${to}.`
          : `${emp.name} tuvo ${n} ${n === 1 ? "falta" : "faltas"} entre ${from} y ${to}: ${report.filas.map((f) => f.fecha).join(", ")}.`,
      empleado: emp.name,
      desde: from,
      hasta: to,
      faltas: n,
      detalle: report.filas,
      diasPorEstado: countByStatus(days),
    };
  },
});

function describeRoster(r: DayRoster) {
  const nameSet = new Set<string>();
  for (const d of r.departments) for (const m of [...d.present, ...d.covering]) nameSet.add(m.employee.name);
  for (const m of r.unassigned) nameSet.add(m.employee.name);
  return {
    trabajan: r.presentCount,
    nombresTrabajan: [...nameSet].sort((x, y) => x.localeCompare(y, "es")),
    porDepartamento: r.departments
      .filter((d) => d.staffed > 0 || d.isEmpty || d.isUnderStaffed)
      .map((d) => ({
        departamento: d.department.name,
        plazas: d.targetStaff,
        trabajan: d.present.map((m) => m.employee.name),
        cubren: d.covering.map((m) => m.employee.name),
        ...(d.isEmpty ? { aviso: "sin nadie" } : d.isUnderStaffed ? { aviso: "faltan plazas" } : d.byGroup ? { aviso: "lo hace el grupo" } : {}),
      })),
    noVienen: r.absentByStatus.map((g) => ({
      estado: g.status.label,
      personas: g.members.map((m) => ({ nombre: m.employee.name, motivo: m.day.reason })),
    })),
  };
}

const whoWorks = tool({
  name: "who_works",
  description:
    "Cuántos vienen a trabajar y quiénes (por departamento), y quién no viene y por qué (fiesta, vacaciones, baja, falta). " +
    "Con `date` da el detalle de una noche; con `from`/`to` (máximo 31 días) da un resumen por día. Usa el planning y lo validado en Hoy, igual que la app.",
  schema: z.object({
    date: z.string().optional().describe("Una noche (AAAA-MM-DD). Si no indicas nada, hoy."),
    from: z.string().optional().describe("Primer día de un resumen por días."),
    to: z.string().optional().describe("Último día del resumen."),
  }),
  run: async (a) => {
    const b = await loadBase();
    if (a.from || a.to) {
      const { from, to } = rangeOrThrow({ from: a.from, to: a.to }, 31);
      const dates = datesBetween(from, to);
      const { rosters } = await loadRosters(b, dates);
      const dias = dates.map((d) => {
        const r = rosters.get(d)!;
        return {
          ...dateInfo(d),
          trabajan: r.presentCount,
          fiesta: countOf(r, "OFF", "PAID_OFF"),
          vacaciones: countOf(r, "VACATION"),
          baja: countOf(r, "SICK"),
          faltas: countOf(r, "ABSENT"),
        };
      });
      const min = dias.reduce((m, d) => (d.trabajan < m.trabajan ? d : m), dias[0]!);
      const max = dias.reduce((m, d) => (d.trabajan > m.trabajan ? d : m), dias[0]!);
      return {
        resumen:
          min.trabajan === max.trabajan
            ? `Entre ${from} y ${to} vienen ${min.trabajan} personas cada noche.`
            : `Entre ${from} y ${to} vienen entre ${min.trabajan} (${min.dia}) y ${max.trabajan} (${max.dia}) personas por noche.`,
        dias,
      };
    }
    const date = a.date ?? b.today;
    if (!isDateStr(date)) throw new AgentError("La fecha debe ser AAAA-MM-DD.");
    const { rosters } = await loadRosters(b, [date]);
    const r = rosters.get(date)!;
    const total = r.countsByStatus.reduce((n, c) => n + c.count, 0);
    const others = r.countsByStatus.filter((c) => !c.status.isWorking).map((c) => `${c.count} ${c.status.label.toLowerCase()}`);
    return {
      resumen: `El ${formatDayLong(date)} trabajan ${r.presentCount} de ${total}${others.length ? ` (${others.join(", ")})` : ""}.`,
      ...dateInfo(date),
      plantilla: total,
      ...describeRoster(r),
      departamentosVacios: r.emptyDepartments.map((d) => d.name),
    };
  },
});

const vacations = tool({
  name: "vacations",
  description:
    "Quién está de vacaciones en un periodo. Da DOS cosas separadas: lo que ya está en el planning (con periodos por persona y el día con más gente a la vez) " +
    "y las peticiones de vacaciones de los empleados (campaña anual) con su estado. Si solo hay peticiones, dilo: aún no están en el planning. Máximo 92 días.",
  schema: z.object(rangeArgs),
  run: async (a) => {
    const { from, to } = rangeOrThrow(a, 92);
    const b = await loadBase();
    const dates = datesBetween(from, to);
    const { rosters } = await loadRosters(b, dates);
    const perDay = dates.map((date) => ({
      date,
      names: (rosters.get(date)!.absentByStatus.find((g) => g.status.code === "VACATION")?.members ?? []).map((m) => m.employee.name),
    }));
    const periodos = groupConsecutive(perDay);
    const personas = new Set(perDay.flatMap((d) => d.names));
    const peak = peakDay(perDay);

    const rows = await db.vacationPeriod.findMany({
      where: { start: { lte: toDbDate(to) }, end: { gte: toDbDate(from) }, employee: { active: true } },
      include: { employee: { select: { name: true } } },
      orderBy: [{ start: "asc" }],
    });
    const peticiones = rows.map((p) => {
      const range = { start: fromDbDate(p.start), end: fromDbDate(p.end) };
      return {
        nombre: p.employee.name,
        desde: range.start,
        hasta: range.end,
        diasLaborablesQueDescuenta: vacationSpan(range).counted,
        estado: VACATION_STATUS_LABEL[p.status] ?? p.status,
        yaEnPlanning: p.status === "APPLIED",
      };
    });
    const pendientes = peticiones.filter((p) => !p.yaEnPlanning);
    return {
      resumen:
        `Entre ${from} y ${to}: ${personas.size} ${personas.size === 1 ? "persona" : "personas"} con vacaciones en el planning` +
        (peak ? ` (máximo ${peak.personas} a la vez el ${formatDayLong(peak.fecha)})` : "") +
        `; ${pendientes.length} ${pendientes.length === 1 ? "petición" : "peticiones"} de vacaciones todavía no pasada${pendientes.length === 1 ? "" : "s"} al planning.`,
      enPlanning: { personasDistintas: personas.size, maximoALaVez: peak, periodos: periodos },
      peticiones,
    };
  },
});

const overtime = tool({
  name: "overtime",
  description:
    "Horas extra netas apuntadas en el cierre del turno (los retrasos restan) por persona en un periodo, o solo de una persona con el detalle de cada noche. Máximo 92 días.",
  schema: z.object({ employee: employeeArg.optional(), ...rangeArgs }),
  run: async (a) => {
    const { from, to } = rangeOrThrow(a, 92);
    const b = await loadBase();
    const emp = a.employee ? needEmployee(a.employee, b.employees) : null;
    const rows = await db.dayEntry.findMany({
      where: { date: { gte: toDbDate(from), lte: toDbDate(to) }, extraMinutes: { not: null }, ...(emp ? { employeeId: emp.id } : {}) },
      select: { employeeId: true, date: true, extraMinutes: true, extraNote: true, extraRecovers: true },
      orderBy: { date: "asc" },
    });
    const totals = sumOvertimeByEmployee(rows);
    const nameOf = (id: string) => b.employees.find((e) => e.id === id)?.name ?? id;
    const porPersona = [...totals.entries()]
      .map(([id, min]) => ({ nombre: nameOf(id), minutos: min, neto: formatOvertime(min, true) }))
      .sort((x, y) => y.minutos - x.minutos);
    const total = porPersona.reduce((n, p) => n + p.minutos, 0);
    return {
      resumen: emp
        ? `${emp.name}: ${formatOvertime(totals.get(emp.id) ?? 0, true)} netas entre ${from} y ${to}.`
        : `Entre ${from} y ${to}: ${formatOvertime(total, true)} netas en total (${porPersona.length} personas con algo apuntado).`,
      porPersona,
      ...(emp
        ? { detalle: rows.map((r) => ({ ...dateInfo(fromDbDate(r.date)), neto: formatOvertime(r.extraMinutes ?? 0, true), nota: r.extraNote, recuperaRetraso: r.extraRecovers })) }
        : {}),
    };
  },
});

const employeeSchedule = tool({
  name: "employee_schedule",
  description:
    "Planning día a día de UNA persona (trabaja, fiesta, vacaciones, baja, falta; departamento y motivo). Úsala para ver su semana antes de cambiarle algo. Máximo 62 días.",
  schema: z.object({ employee: employeeArg, ...rangeArgs }),
  run: async (a) => {
    const { from, to } = rangeOrThrow(a, 62);
    const b = await loadBase();
    const emp = needEmployee(a.employee, b.employees);
    const entries = (await getEntriesBetween(from, to)).filter((e) => e.employeeId === emp.id);
    const dep = (id: string | null) => b.departments.find((d) => d.id === id)?.name ?? null;
    const dias = datesBetween(from, to)
      .filter((d) => hasStarted(emp, d))
      .map((d) => {
        const day = getEffectiveDay(emp, d, entries.find((e) => e.date === d), b.statusTypes);
        return {
          ...dateInfo(d),
          estado: day.status.label,
          trabaja: day.isWorking,
          departamento: day.isWorking ? dep(day.departmentId) : null,
          motivo: day.reason,
          ...(day.planned ? { planning: day.planned.label } : {}),
        };
      });
    return { resumen: `Planning de ${emp.name} del ${from} al ${to}.`, empleado: emp.name, dias };
  },
});

const recentChanges = tool({
  name: "recent_changes",
  description: "Últimos cambios que ha hecho el asistente en el planning (qué se tocó y cómo estaba antes), por si hay que deshacer alguno.",
  schema: z.object({ limit: z.number().int().min(1).max(30).optional().describe("Cuántos (por defecto 10).") }),
  run: async (a) => {
    const rows = await db.agentChange.findMany({ orderBy: { createdAt: "desc" }, take: a.limit ?? 10 });
    return {
      resumen: rows.length ? `${rows.length} cambio(s) recientes del asistente.` : "El asistente aún no ha cambiado nada.",
      cambios: rows.map((r) => ({ cuando: r.createdAt.toISOString(), herramienta: r.tool, resumen: r.summary, antes: r.before })),
    };
  },
});

// ---- Escritura (solo con AGENT_WRITE=1): siempre vista previa → confirmación ---------------------------------------

const MAX_DAYS_AHEAD = 400;

interface Prepared {
  base: Base;
  employee: EmployeeLite;
  entries: DayEntryLite[];
  changes: PlannedChange[];
  statusByCode: (code: string) => StatusTypeLite;
}

/** Valida las fechas y calcula el cambio con el planning actual. `decide` recibe el código del planning de cada día. */
async function prepare(
  employeeQuery: string,
  dates: DateStr[],
  decide: (planCode: (d: DateStr) => string) => PlannedChange[],
): Promise<Prepared> {
  const base = await loadBase();
  const employee = needEmployee(employeeQuery, base.employees);
  if (!employee.active) throw new AgentError(`${employee.name} no está activo en la plantilla.`);
  const sorted = [...dates].sort();
  const entries = await getEntriesBetween(addDays(sorted[0]!, -7), addDays(sorted[sorted.length - 1]!, 7));
  const mine = (d: DateStr) => entries.find((e) => e.employeeId === employee.id && e.date === d) ?? null;
  for (const d of dates) {
    if (d < base.today) throw new AgentError(`El ${formatDayLong(d)} ya ha pasado. Solo puedo cambiar hoy o días futuros; lo pasado se corrige en la app.`);
    if (diffDays(base.today, d) > MAX_DAYS_AHEAD) throw new AgentError(`El ${d} queda demasiado lejos (máximo ${MAX_DAYS_AHEAD} días).`);
    if (!hasStarted(employee, d)) throw new AgentError(`${employee.name} aún no había empezado el ${formatDayLong(d)}.`);
    const e = mine(d);
    if (e && (e.present === true || e.actualStatusTypeId)) {
      throw new AgentError(`El ${formatDayLong(d)} de ${employee.name} ya está validado en Hoy; cámbialo ahí.`);
    }
  }
  const planOf = (d: DateStr) => {
    const day = getEffectiveDay(employee, d, mine(d), base.statusTypes);
    return (day.planned ?? day.status).code;
  };
  const statusByCode = (code: string) => {
    const s = base.statusTypes.find((x) => x.code === code);
    if (!s) throw new AgentError(`Falta el estado ${code} en la app.`);
    return s;
  };
  return { base, employee, entries, changes: decide(planOf), statusByCode };
}

/** Cómo quedaría la plantilla esos días: cuántos trabajan y si el departamento de la persona se queda corto. */
async function impact(p: Prepared) {
  const { base, employee, entries, changes } = p;
  const dates = changes.map((c) => c.date).sort();
  const lite = (c: PlannedChange): DayEntryLite => {
    const existing = entries.find((e) => e.employeeId === employee.id && e.date === c.date);
    const blank: DayEntryLite = {
      employeeId: employee.id, date: c.date, statusTypeId: "", departmentId: null,
      arrivedAt: null, leftAt: null, timeReason: null, reason: null, segments: [],
    };
    return { ...(existing ?? blank), statusTypeId: p.statusByCode(c.to).id, reason: null, actualStatusTypeId: null };
  };
  const simulated = [
    ...entries.filter((e) => !(e.employeeId === employee.id && changes.some((c) => c.date === e.date))),
    ...changes.map(lite),
  ];
  const span = datesBetween(dates[0]!, dates[dates.length - 1]!);
  const [before, after] = await Promise.all([loadRosters(base, span, entries), loadRosters(base, span, simulated)]);
  const rows: unknown[] = [];
  const avisos: string[] = [];
  for (const c of changes) {
    const b = before.rosters.get(c.date)!;
    const a = after.rosters.get(c.date)!;
    const depId = getEffectiveDay(employee, c.date, entries.find((e) => e.employeeId === employee.id && e.date === c.date), base.statusTypes).departmentId;
    const db0 = b.departments.find((d) => d.department.id === depId);
    const da = a.departments.find((d) => d.department.id === depId);
    rows.push({
      ...dateInfo(c.date),
      trabajanAntes: b.presentCount,
      trabajanDespues: a.presentCount,
      ...(da && db0 ? { departamento: da.department.name, plazas: da.targetStaff, cubiertosAntes: db0.staffed, cubiertosDespues: da.staffed } : {}),
    });
    if (da && db0) {
      if (da.isEmpty && !db0.isEmpty) avisos.push(`El ${formatDayLong(c.date)} ${da.department.name} se quedaría sin nadie.`);
      else if (da.isUnderStaffed && !db0.isUnderStaffed) avisos.push(`El ${formatDayLong(c.date)} ${da.department.name} quedaría con ${da.staffed} de ${da.targetStaff} plazas.`);
    }
  }
  return { rows, avisos };
}

/**
 * Vista previa → confirmación. Sin `confirm` (o con uno que no coincide) solo ENSEÑA el cambio y da un código; con el
 * código exacto, lo aplica en una transacción (con el registro de faltas) y lo apunta en `AgentChange`.
 */
async function proposeOrApply(args: {
  tool: string;
  employeeQuery: string;
  dates: DateStr[];
  decide: (planCode: (d: DateStr) => string) => PlannedChange[];
  confirm?: string;
  reason?: string | null;
}): Promise<unknown> {
  const secret = agentToken();
  if (!secret) throw new AgentError("El acceso del asistente no está configurado.");
  const p = await prepare(args.employeeQuery, args.dates, args.decide);
  const label = (code: string) => p.base.statusTypes.find((s) => s.code === code)?.label ?? code;
  const real = p.changes.filter((c) => c.from !== c.to);
  if (real.length === 0) {
    return { aplicado: false, resumen: `No hay nada que cambiar: ${p.employee.name} ya está así en el planning.` };
  }
  const lines = real.map((c) => `${formatDayLong(c.date)}: ${label(c.from).toLowerCase()} → ${label(c.to).toLowerCase()}`);
  const code = confirmationCode(secret, p.employee.id, real);

  if (args.confirm !== code) {
    const imp = await impact({ ...p, changes: real });
    return {
      aplicado: false,
      resumen: `Cambio propuesto para ${p.employee.name}: ${lines.join("; ")}.`,
      cambios: real.map((c) => ({ ...dateInfo(c.date), antes: label(c.from), despues: label(c.to) })),
      impacto: imp.rows,
      avisos: imp.avisos,
      codigo: code,
      siguientePaso:
        "NO está aplicado. Enseña estos cambios (y los avisos) al usuario y pregúntale si los confirma. " +
        `Solo si dice que sí, repite la misma llamada añadiendo confirm="${code}".` +
        (args.confirm ? " (El código que enviaste no coincidía: puede haber cambiado el planning; esta es la vista previa actual.)" : ""),
    };
  }

  const days = real.map((c) => ({ date: c.date, statusTypeId: p.statusByCode(c.to).id, reason: args.reason ?? null }));
  const summary = `${p.employee.name}: ${lines.join("; ")}`;
  await db.$transaction(async (tx) => {
    await writePlanningDays(tx, p.employee, days, p.entries, p.base.statusTypes);
    await tx.agentChange.create({
      data: { tool: args.tool, summary, before: real.map((c) => ({ employeeId: p.employee.id, empleado: p.employee.name, date: c.date, estado: c.from })) },
    });
  });
  revalidatePath("/semana", "layout");
  revalidatePath("/hoy", "layout");
  revalidatePath("/informe", "layout");
  console.log(`[agent] ${args.tool}: ${summary}`);
  return {
    aplicado: true,
    resumen: `Hecho. ${summary}.`,
    deshacer: `Para deshacerlo, repite ${args.tool === "move_day_off" ? "move_day_off con from y to al revés" : "set_day_status con el estado anterior"} (pasará otra vez por vista previa y confirmación).`,
  };
}

const setDayStatus = tool({
  name: "set_day_status",
  write: true,
  description:
    "Cambia el estado de UN día de una persona en el planning (Semana): solo Trabaja, Fiesta o Fiesta retribuida, hoy o días futuros. " +
    "Para vacaciones, bajas o faltas usa la app. NUNCA se aplica a la primera: primero devuelve una vista previa con un código; " +
    "enséñasela al usuario, pídele confirmación y solo entonces repite la llamada con confirm=<código>.",
  schema: z.object({
    employee: employeeArg,
    date: dateArg("Día (noche) a cambiar"),
    status: z.string().min(1).max(40).describe("Nuevo estado: «trabaja», «fiesta» o «fiesta retribuida»."),
    reason: z.string().max(200).optional().describe("Motivo opcional."),
    confirm: z.string().max(40).optional().describe("Código de la vista previa, solo tras la confirmación del usuario."),
  }),
  run: async (a) => {
    const base = await loadBase();
    const target = findStatus(a.status, base.statusTypes);
    if (!target) throw new AgentError(`No conozco el estado «${a.status}». Opciones: ${base.statusTypes.filter(isAgentWritable).map((s) => s.label).join(", ")}.`);
    if (!isAgentWritable(target)) throw new AgentError(`Solo puedo poner Trabaja o días de fiesta. «${target.label}» se cambia desde la app.`);
    return proposeOrApply({
      tool: "set_day_status",
      employeeQuery: a.employee,
      dates: [a.date],
      confirm: a.confirm,
      reason: a.reason ?? null,
      decide: (planCode) => [{ date: a.date, from: planCode(a.date), to: target.code }],
    });
  },
});

const moveDayOff = tool({
  name: "move_day_off",
  write: true,
  description:
    "Mueve la fiesta de una persona de un día a otro (por ejemplo «cambia el festivo de Fabián de lunes a martes»): `from` debe ser su día de fiesta y `to` un día que trabaja; " +
    "se intercambian. Hoy o días futuros. NUNCA se aplica a la primera: devuelve una vista previa (con cuántos trabajan cada día y si un departamento se queda corto) y un código; " +
    "enséñasela al usuario, pídele confirmación y solo entonces repite la llamada con confirm=<código>. Las fechas exactas salen de get_context (semanas).",
  schema: z.object({
    employee: employeeArg,
    from: dateArg("Día de fiesta actual que se quita"),
    to: dateArg("Día que pasa a ser de fiesta"),
    confirm: z.string().max(40).optional().describe("Código de la vista previa, solo tras la confirmación del usuario."),
  }),
  run: async (a) =>
    proposeOrApply({
      tool: "move_day_off",
      employeeQuery: a.employee,
      dates: [a.from, a.to],
      confirm: a.confirm,
      decide: (planCode) => {
        const r = planMoveDayOff({ from: a.from, to: a.to, planCode });
        if (!r.ok) throw new AgentError(r.error);
        return r.changes;
      },
    }),
});

export const AGENT_TOOLS: AgentTool[] = [
  getContext,
  absences,
  whoWorks,
  vacations,
  overtime,
  employeeSchedule,
  recentChanges,
  setDayStatus,
  moveDayOff,
];

export const AGENT_INSTRUCTIONS =
  "Asistente de la plantilla del turno de noche (FamilyCash). Responde en español. " +
  "Empieza con get_context para saber la fecha de hoy y los nombres exactos; resuelve «mañana», «la semana que viene», «julio» con esas fechas. " +
  "Las cifras salen de la propia app (planning + lo validado en Hoy), no las inventes ni las estimes: si una herramienta no da el dato, dilo. " +
  "Los datos son de compañeros reales: no los compartas fuera de lo que pida el usuario. " +
  "Para cambiar el planning usa set_day_status o move_day_off: primero la vista previa, enséñala al usuario y espera su «sí» antes de confirmar.";
