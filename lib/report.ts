/**
 * Lógica pura del Informe (día y semana) y su texto para compartir.
 * Parte de `getDayRoster` / `getWeekGrid` (lib/schedule.ts): NO reimplementa
 * la regla del "día efectivo". No accede a datos.
 *
 * Los minutos se miden desde el inicio del turno (cruzando medianoche):
 * con turno 21:30–06:30, "00:30" = 180 y "06:30" = 540.
 */
import { type DateStr, formatDayLong, formatWeekRange, isoWeekNumber, weekDays } from "./dates";
import { totalOvertime } from "./overtime";
import { type NoteView, sortNotes } from "./notes";
import { type AisleInfo, aisleKey, palletsDone } from "./aisle-format";
import { buildShareModel, shareModelToText } from "./report-share";
import { type DayRoster, type RosterMember, type StatusTypeLite, type WeekGrid, isDayOffStatus } from "./schedule";

export interface ShiftConfig {
  shiftStart: string;
  shiftEnd: string;
  breakStart: string;
  breakEnd: string;
}

export const DEFAULT_SHIFT: ShiftConfig = {
  shiftStart: "21:30",
  shiftEnd: "06:30",
  breakStart: "02:00",
  breakEnd: "03:00",
};

const DAY = 1440;

export function toMinutes(time: string): number {
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m);
}

/** Minutos desde el inicio del turno (0..1439), cruzando medianoche. */
export function minutesFromShiftStart(time: string, shiftStart: string): number {
  return (((toMinutes(time) - toMinutes(shiftStart)) % DAY) + DAY) % DAY;
}

export function shiftLength(cfg: ShiftConfig): number {
  const len = minutesFromShiftStart(cfg.shiftEnd, cfg.shiftStart);
  return len === 0 ? DAY : len;
}

/** "45 min", "1 h", "1 h 15 min". */
export function formatDuration(min: number): string {
  const m = Math.abs(Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/**
 * Diferencia entre la hora de salida real y el fin de turno, en minutos.
 * Positivo = se queda más; negativo = sale antes. Cruza medianoche.
 */
export function leaveDelta(leftAt: string, cfg: ShiftConfig): number {
  const len = shiftLength(cfg);
  let delta = minutesFromShiftStart(leftAt, cfg.shiftStart) - len;
  if (delta > DAY / 2) delta -= DAY; // p. ej. 21:00 con turno 21:30–06:30: antes de empezar
  return delta;
}

/** Minutos de retraso al llegar (0 si no es tarde o la hora es incoherente). */
export function lateMinutes(arrivedAt: string, cfg: ShiftConfig): number {
  const rel = minutesFromShiftStart(arrivedAt, cfg.shiftStart);
  return rel > DAY / 2 ? 0 : rel;
}

// ---- Informe del día -----------------------------------------------------

export interface ReportSegment {
  label: string;
  start: string;
  end: string;
  note: string | null;
  /** Posición en la barra, en minutos desde el inicio del turno. */
  relStart: number;
  relEnd: number;
  /** Índice estable para colorear (mismo nombre = mismo color). */
  colorIndex: number;
}

export interface ReportMember {
  employeeId: string;
  name: string;
  departmentName: string | null;
  /** Departamento habitual, si hoy lo han movido a otro. */
  movedFrom: string | null;
  arrivedAt: string | null;
  leftAt: string | null;
  timeReason: string | null;
  extraMinutes: number | null;
  extraNote: string | null;
  extraRecovers: boolean;
  segments: ReportSegment[];
}

export interface LateArrival {
  name: string;
  arrivedAt: string;
  minutes: number;
  reason: string | null;
}

export interface LeaveDeviation {
  name: string;
  leftAt: string;
  kind: "stayed" | "early";
  minutes: number;
  reason: string | null;
}

export interface OvertimeItem {
  name: string;
  minutes: number;
  note: string | null;
  /** Las horas recuperan un retraso de otra noche (no son horas extra). */
  recovers?: boolean;
}

export interface AbsenceGroup {
  code: string;
  statusId: string;
  label: string;
  color: string;
  /** Fiesta (OFF / PAID_OFF): no es una falta. */
  dayOff: boolean;
  /** Estado «Falta» (ABSENT): siempre es una falta, aunque venga del planning. */
  absent: boolean;
  /** `noShow`: el planning decía que trabajaba y no ha venido (falta de verdad). */
  members: { name: string; reason: string | null; noShow: boolean }[];
}

export interface ReportDepartment {
  id: string | null;
  name: string;
  color: string;
  presentCount: number;
  targetStaff: number;
  members: ReportMember[];
  /** Vienen de otro departamento a cubrir también éste (`extraDepartmentIds`); ya cuentan en el suyo. */
  covering: ReportMember[];
  /** Sin nadie: esa noche lo hace el «Grupo» (los compañeros). No cuenta como persona. */
  byGroup: boolean;
}

/** Resumen de un pasillo (departamento) de la noche: quién lo ha hecho, a qué hora empezó y los palés. */
export interface ReportAisle {
  id: string;
  name: string;
  /** Departamento al que pertenece si es un pasillo separado (Leche dentro de Droguería); null = es el departamento. */
  parent: string | null;
  color: string;
  /** Quién lo ha hecho (los del departamento y los que lo han cubierto). */
  people: string[];
  startTime: string | null;
  endTime: string | null;
  palletsUp: number | null;
  /** Bajados sin tocar. */
  palletsDown: number | null;
  /** Bajados por sobrante (cuentan como hechos). */
  palletsSurplus: number | null;
  /** Nota del pasillo esa noche. */
  note: string | null;
  /** Palés hechos (`palletsDone`); null si no se apuntaron los subidos. */
  done: number | null;
}

export interface DayReport {
  date: DateStr;
  title: string;
  /** Notas de la noche (generales primero). */
  notes: NoteView[];
  shift: {
    start: string;
    end: string;
    breakStart: string;
    breakEnd: string;
    length: number;
    breakFrom: number;
    breakTo: number;
  };
  presentCount: number;
  lateArrivals: LateArrival[];
  leaveDeviations: LeaveDeviation[];
  absences: AbsenceGroup[];
  absentCount: number;
  emptyDepartments: string[];
  departments: ReportDepartment[];
  /** Trabajan pero sin departamento. */
  unassigned: ReportMember[];
  /** Horas extra apuntadas la noche (solo quien trabajó). */
  overtime: { items: OvertimeItem[]; totalMinutes: number };
  /** Control de pasillos: solo los departamentos de los que se apuntó algo (hora o palés). */
  aisles: ReportAisle[];
  hasIncidents: boolean;
  isEmpty: boolean;
}

export interface BuildDayReportInput {
  roster: DayRoster;
  shift: ShiftConfig;
  sections: { id: string; name: string; departmentId?: string | null; aisle?: boolean; active?: boolean }[];
  /** Todos los departamentos (para el nombre del departamento habitual). */
  departments: { id: string; name: string }[];
  /** Notas de la noche (opcional). */
  notes?: NoteView[];
  /** Control de pasillos de la noche, por departamento. */
  aisleLogs?: Record<string, AisleInfo>;
}

export function buildDayReport(input: BuildDayReportInput): DayReport {
  const { roster, shift } = input;
  const len = shiftLength(shift);
  const sectionName = new Map(input.sections.map((s) => [s.id, s.name]));
  const deptName = new Map(input.departments.map((d) => [d.id, d.name]));
  const colorKeys: string[] = [];
  const colorOf = (key: string) => {
    let i = colorKeys.indexOf(key);
    if (i < 0) i = colorKeys.push(key) - 1;
    return i;
  };

  const toMember = (m: RosterMember): ReportMember => {
    const d = m.day;
    const home = m.employee.defaultDepartmentId;
    const moved = d.departmentId !== home;
    const segments: ReportSegment[] = d.segments.map((s) => {
      const label = (s.sectionId ? sectionName.get(s.sectionId) : null) ?? s.label ?? "Tarea";
      const relStart = minutesFromShiftStart(s.start, shift.shiftStart);
      let relEnd = minutesFromShiftStart(s.end, shift.shiftStart);
      if (relEnd <= relStart) relEnd = relEnd === 0 && relStart > 0 ? len : relEnd + DAY;
      return {
        label,
        start: s.start,
        end: s.end,
        note: s.note,
        relStart: Math.min(relStart, len),
        relEnd: Math.min(relEnd, len),
        colorIndex: colorOf(label),
      };
    });
    return {
      employeeId: m.employee.id,
      name: m.employee.name,
      departmentName: d.departmentId ? (deptName.get(d.departmentId) ?? null) : null,
      movedFrom: moved && home ? (deptName.get(home) ?? null) : null,
      arrivedAt: d.arrivedAt,
      leftAt: d.leftAt,
      timeReason: d.timeReason,
      extraMinutes: d.extraMinutes ? d.extraMinutes : null,
      extraNote: d.extraNote,
      extraRecovers: d.extraRecovers,
      segments,
    };
  };

  const departments: ReportDepartment[] = roster.departments
    .filter((r) => r.present.length > 0 || r.covering.length > 0 || r.byGroup)
    .map((r) => ({
      id: r.department.id,
      name: r.department.name,
      color: r.department.color,
      presentCount: r.present.length,
      targetStaff: r.targetStaff,
      members: r.present.map(toMember),
      covering: r.covering.map(toMember),
      byGroup: r.byGroup,
    }));
  const unassigned = roster.unassigned.map(toMember);

  const everyone = [...departments.flatMap((d) => d.members), ...unassigned];
  const lateArrivals: LateArrival[] = [];
  const leaveDeviations: LeaveDeviation[] = [];
  for (const m of everyone) {
    if (m.arrivedAt) {
      const minutes = lateMinutes(m.arrivedAt, shift);
      if (minutes > 0) {
        lateArrivals.push({ name: m.name, arrivedAt: m.arrivedAt, minutes, reason: m.timeReason });
      }
    }
    if (m.leftAt) {
      const delta = leaveDelta(m.leftAt, shift);
      if (delta !== 0) {
        leaveDeviations.push({
          name: m.name,
          leftAt: m.leftAt,
          kind: delta > 0 ? "stayed" : "early",
          minutes: Math.abs(delta),
          reason: m.timeReason,
        });
      }
    }
  }
  const overtimeItems: OvertimeItem[] = everyone
    .filter((m) => m.extraMinutes || m.extraNote)
    .map((m) => ({ name: m.name, minutes: m.extraMinutes ?? 0, note: m.extraNote, recovers: m.extraRecovers }))
    .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "es"));
  lateArrivals.sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt));

  const absences: AbsenceGroup[] = roster.absentByStatus.map((g) => ({
    code: g.status.code,
    statusId: g.status.id,
    label: g.status.label,
    color: g.status.color,
    dayOff: isDayOffStatus(g.status),
    absent: g.status.code === "ABSENT",
    members: g.members.map((m) => ({ name: m.employee.name, reason: m.day.reason, noShow: m.day.planned?.isWorking === true })),
  }));
  const absentCount = absences.reduce((n, g) => n + g.members.length, 0);
  const emptyDepartments = roster.emptyDepartments.map((d) => d.name);
  const notes = sortNotes(input.notes ?? []);
  // Control de pasillos: una fila por departamento, o una por pasillo (sección marcada) si se ha separado en pasillos.
  const personName = new Map<string, string>();
  for (const d of roster.departments) for (const m of [...d.present, ...d.absent, ...d.covering]) personName.set(m.employee.id, m.employee.name);
  for (const m of roster.unassigned) personName.set(m.employee.id, m.employee.name);
  for (const g of roster.absentByStatus) for (const m of g.members) personName.set(m.employee.id, m.employee.name);
  const aisleSections = input.sections.filter((s) => s.aisle && s.active !== false && s.departmentId);
  const aisles: ReportAisle[] = roster.departments.flatMap((r) => {
    const subs = aisleSections.filter((s) => s.departmentId === r.department.id);
    const rows = subs.length > 0
      ? subs.map((s) => ({ section: s as { id: string; name: string } | null, people: null as string[] | null }))
      : [{ section: null, people: null }];
    return rows.flatMap(({ section }) => {
      const l = input.aisleLogs?.[aisleKey(r.department.id, section?.id ?? null)];
      if (l?.hidden) return []; // el ojo: oculto del resumen esa noche
      if (!l || (!l.startTime && !l.endTime && l.palletsUp === null && l.palletsDown === null && l.palletsSurplus === null && !l.note)) return [];
      const people = section
        ? l.employeeIds.map((id) => personName.get(id)).filter((n): n is string => !!n).sort((x, y) => x.localeCompare(y, "es"))
        : [...r.present, ...r.covering].map((m) => m.employee.name);
      return [
        {
          id: aisleKey(r.department.id, section?.id ?? null),
          name: section?.name ?? r.department.name,
          parent: section ? r.department.name : null,
          color: r.department.color,
          people,
          startTime: l.startTime,
          endTime: l.endTime,
          palletsUp: l.palletsUp,
          palletsDown: l.palletsDown,
          palletsSurplus: l.palletsSurplus,
          note: l.note,
          done: palletsDone(l.palletsUp, l.palletsDown),
        },
      ];
    });
  });

  const hasIncidents =
    lateArrivals.length > 0 || leaveDeviations.length > 0 || absentCount > 0 || emptyDepartments.length > 0;

  return {
    date: roster.date,
    title: formatDayLong(roster.date),
    notes,
    shift: {
      start: shift.shiftStart,
      end: shift.shiftEnd,
      breakStart: shift.breakStart,
      breakEnd: shift.breakEnd,
      length: len,
      breakFrom: Math.min(minutesFromShiftStart(shift.breakStart, shift.shiftStart), len),
      breakTo: Math.min(
        minutesFromShiftStart(shift.breakStart, shift.shiftStart) +
          ((minutesFromShiftStart(shift.breakEnd, shift.breakStart) || 0)),
        len,
      ),
    },
    presentCount: roster.presentCount,
    lateArrivals,
    leaveDeviations,
    absences,
    absentCount,
    emptyDepartments,
    departments,
    unassigned,
    overtime: { items: overtimeItems, totalMinutes: totalOvertime(overtimeItems.map((i) => ({ extraMinutes: i.minutes }))) },
    aisles,
    hasIncidents,
    isEmpty: roster.presentCount === 0 && absentCount === 0 && notes.length === 0 && aisles.length === 0,
  };
}

// ---- Resumen semanal -----------------------------------------------------

export interface WeekSummaryEmployee {
  employeeId: string;
  name: string;
  /** statusId -> nº de días (solo estados que no trabajan). */
  counts: Record<string, number>;
  lateArrivals: number;
  /** Minutos de horas extra de la semana. */
  extraMinutes: number;
}

export interface WeekSummary {
  weekStart: DateStr;
  title: string;
  range: string;
  /** Estados no trabajando con algún día en la semana, con su total. */
  byType: { status: StatusTypeLite; count: number }[];
  byEmployee: WeekSummaryEmployee[];
  totalLate: number;
  totalExtraMinutes: number;
  emptyDays: { date: DateStr; label: string; departments: string[] }[];
  /** Notas agrupadas por noche (más antigua primero). */
  notes: { date: DateStr; label: string; items: { name: string | null; text: string }[] }[];
  isEmpty: boolean;
}

export interface BuildWeekSummaryInput {
  date: DateStr;
  grid: WeekGrid;
  statusTypes: StatusTypeLite[];
  /** Un DayRoster por cada día de la semana (mismas fechas que grid.days). */
  rosters: DayRoster[];
  shift: ShiftConfig;
  /** Notas de la semana (Informe, nota del día y notas de empleado), ya con nombre. */
  notes?: { date: DateStr; name: string | null; text: string }[];
}

export function buildWeekSummary(input: BuildWeekSummaryInput): WeekSummary {
  const { grid, shift } = input;
  const days = weekDays(input.date);
  const statuses = [...input.statusTypes].sort((a, b) => a.sortOrder - b.sortOrder);

  const totals = new Map<string, number>();
  const byEmployee: WeekSummaryEmployee[] = [];
  for (const row of grid.rows) {
    const counts: Record<string, number> = {};
    let late = 0;
    let extra = 0;
    for (const [i, cell] of row.cells.entries()) {
      if (!row.started[i]) continue;
      if (cell.isWorking && cell.extraMinutes) extra += cell.extraMinutes;
      if (!cell.isWorking) {
        counts[cell.status.id] = (counts[cell.status.id] ?? 0) + 1;
        totals.set(cell.status.id, (totals.get(cell.status.id) ?? 0) + 1);
      } else if (cell.arrivedAt && lateMinutes(cell.arrivedAt, shift) > 0) {
        late += 1;
      }
    }
    if (late > 0 || extra > 0 || Object.keys(counts).length > 0) {
      byEmployee.push({ employeeId: row.employee.id, name: row.employee.name, counts, lateArrivals: late, extraMinutes: extra });
    }
  }

  const byType = statuses
    .filter((s) => !s.isWorking && (totals.get(s.id) ?? 0) > 0)
    .map((status) => ({ status, count: totals.get(status.id)! }));

  const emptyDays = input.rosters
    .filter((r) => r.emptyDepartments.length > 0)
    .map((r) => ({
      date: r.date,
      label: formatDayLong(r.date),
      departments: r.emptyDepartments.map((d) => d.name),
    }));

  const notes = days
    .map((d) => ({
      date: d,
      label: formatDayLong(d),
      items: (input.notes ?? []).filter((n) => n.date === d).map((n) => ({ name: n.name, text: n.text })),
    }))
    .filter((d) => d.items.length > 0);

  const totalLate = byEmployee.reduce((n, e) => n + e.lateArrivals, 0);
  const totalExtraMinutes = byEmployee.reduce((n, e) => n + e.extraMinutes, 0);
  return {
    weekStart: days[0]!,
    title: `Semana ${isoWeekNumber(days[0]!)}`,
    range: formatWeekRange(input.date),
    byType,
    byEmployee,
    totalLate,
    totalExtraMinutes,
    emptyDays,
    notes,
    isEmpty: byType.length === 0 && totalLate === 0 && totalExtraMinutes === 0 && emptyDays.length === 0 && notes.length === 0,
  };
}

// ---- Texto para compartir (WhatsApp) -------------------------------------

/** Texto con emojis y *negritas* estilo WhatsApp (ver `lib/report-share.ts`). */
export function reportToText(report: DayReport): string {
  return shareModelToText(buildShareModel(report));
}
