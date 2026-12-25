/**
 * Lógica pura del asistente (sin BD): buscar empleados y estados por nombre, rangos de fechas, informe de faltas,
 * periodos de vacaciones y cambios de planning con su vista previa. Todo el cálculo del día sale de lib/schedule.ts.
 */
import { isMissedDay } from "../absence";
import {
  type DateStr,
  WEEKDAY_LONG,
  addDays,
  diffDays,
  formatDayLong,
  isDateStr,
  weekdayIndex,
} from "../dates";
import type { EffectiveDay, EmployeeLite, StatusTypeLite } from "../schedule";
import { createHmac } from "node:crypto";

/** Minúsculas y sin acentos, para comparar nombres. */
export const fold = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// ---- Empleados -----------------------------------------------------------

export type EmployeeMatch =
  | { kind: "found"; employee: EmployeeLite }
  | { kind: "ambiguous"; candidates: EmployeeLite[] }
  | { kind: "none" };

/**
 * «Cintya», «cintya sanchez», «Fabian»: sin acentos ni mayúsculas. Gana el nombre o alias exacto; si no, vale que cada
 * palabra de la búsqueda sea el principio de alguna palabra del nombre. Si hay varios y solo uno está activo, ése.
 */
export function findEmployee(query: string, employees: EmployeeLite[]): EmployeeMatch {
  const q = fold(query);
  if (!q) return { kind: "none" };
  const exact = employees.filter((e) => fold(e.name) === q || (e.alias ? fold(e.alias) === q : false));
  const pick = (list: EmployeeLite[]): EmployeeMatch => {
    if (list.length === 1) return { kind: "found", employee: list[0]! };
    const active = list.filter((e) => e.active);
    if (active.length === 1) return { kind: "found", employee: active[0]! };
    return { kind: "ambiguous", candidates: list };
  };
  if (exact.length > 0) return pick(exact);
  const words = q.split(" ");
  const matches = employees.filter((e) => {
    const nameWords = [...fold(e.name).split(" "), ...(e.alias ? fold(e.alias).split(" ") : [])];
    return words.every((w) => nameWords.some((nw) => nw.startsWith(w)));
  });
  if (matches.length === 0) return { kind: "none" };
  return pick(matches);
}

// ---- Estados -------------------------------------------------------------

const STATUS_SYNONYMS: Record<string, string> = {
  trabaja: "WORK", trabajo: "WORK", trabajar: "WORK", work: "WORK", viene: "WORK",
  fiesta: "OFF", festivo: "OFF", libra: "OFF", libre: "OFF", descanso: "OFF", off: "OFF",
  "fiesta retribuida": "PAID_OFF", retribuida: "PAID_OFF", permiso: "PAID_OFF", paid_off: "PAID_OFF",
  vacaciones: "VACATION", vacation: "VACATION",
  baja: "SICK", "baja laboral": "SICK", sick: "SICK",
  falta: "ABSENT", absent: "ABSENT",
};

/** Estado por código, etiqueta o sinónimo («trabaja», «fiesta», «libra»…). */
export function findStatus(query: string, statusTypes: StatusTypeLite[]): StatusTypeLite | null {
  const q = fold(query);
  if (!q) return null;
  const byLabel = statusTypes.find((s) => fold(s.label) === q || fold(s.code) === q);
  if (byLabel) return byLabel;
  const code = STATUS_SYNONYMS[q];
  return (code && statusTypes.find((s) => s.code === code)) || null;
}

/** Estados que el asistente puede poner en el planning: trabajar y los días libres. Lo demás se hace en la app. */
export const AGENT_WRITABLE_CODES = ["WORK", "OFF", "PAID_OFF"] as const;
export const isAgentWritable = (s: StatusTypeLite): boolean => (AGENT_WRITABLE_CODES as readonly string[]).includes(s.code);

// ---- Fechas --------------------------------------------------------------

export const MAX_RANGE = 370;

export type RangeResult = { ok: true; from: DateStr; to: DateStr } | { ok: false; error: string };

/** `month` ("2026-11") o `from`/`to`; `to` por defecto = `from`. Máximo `max` días. */
export function resolveRange(
  input: { from?: string; to?: string; month?: string },
  max: number = MAX_RANGE,
): RangeResult {
  let from: string | undefined;
  let to: string | undefined;
  if (input.month) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(input.month.trim());
    if (!m) return { ok: false, error: `Mes no válido: «${input.month}». Usa el formato AAAA-MM (por ejemplo 2026-11).` };
    from = `${m[1]}-${m[2]}-01`;
    const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
    to = `${m[1]}-${m[2]}-${String(last).padStart(2, "0")}`;
  } else {
    from = input.from?.trim();
    to = (input.to ?? input.from)?.trim();
  }
  if (!from || !to) return { ok: false, error: "Indica `month` (AAAA-MM) o `from` y `to` (AAAA-MM-DD)." };
  if (!isDateStr(from) || !isDateStr(to)) return { ok: false, error: "Las fechas deben ser AAAA-MM-DD y existir en el calendario." };
  if (to < from) return { ok: false, error: "`to` no puede ser anterior a `from`." };
  if (diffDays(from, to) + 1 > max) return { ok: false, error: `El rango es demasiado largo (máximo ${max} días).` };
  return { ok: true, from, to };
}

export const datesBetween = (from: DateStr, to: DateStr): DateStr[] =>
  Array.from({ length: diffDays(from, to) + 1 }, (_, i) => addDays(from, i));

export const weekdayName = (date: DateStr): string => WEEKDAY_LONG[weekdayIndex(date)]!.toLowerCase();

/** "2026-11-16" → { fecha, dia: "Lunes 16 nov" } para que el asistente no tenga que calcular el día de la semana. */
export const dateInfo = (date: DateStr): { fecha: DateStr; dia: string } => ({ fecha: date, dia: formatDayLong(date) });

// ---- Faltas --------------------------------------------------------------

export interface LoggedAbsenceRow {
  date: DateStr;
  statusLabel: string;
  reason: string | null;
  notified: boolean | null;
  resolution: string | null;
  resolutionNote: string | null;
}

export interface AbsenceReportRow {
  fecha: DateStr;
  dia: string;
  estado: string;
  motivo: string | null;
  aviso: "sí" | "no" | "sin indicar";
  despues: string | null;
  /** Aún no ha llegado esa noche: es una falta prevista en el planning. */
  prevista?: true;
}

/**
 * Faltas de una persona: las noches en que tocaba trabajar y no vino (o «Falta») y las del registro `Absence`, que
 * siguen contando aunque luego el día se cambiara a fiesta (la del registro manda: lleva el aviso y cómo se resolvió).
 */
export function buildAbsenceReport(input: { days: EffectiveDay[]; logged: LoggedAbsenceRow[]; today: DateStr }): {
  total: number;
  filas: AbsenceReportRow[];
} {
  const rows = new Map<DateStr, AbsenceReportRow>();
  const notified = (n: boolean | null): AbsenceReportRow["aviso"] => (n === true ? "sí" : n === false ? "no" : "sin indicar");
  for (const d of input.days) {
    if (!isMissedDay(d)) continue;
    rows.set(d.date, {
      fecha: d.date,
      dia: formatDayLong(d.date),
      estado: d.status.label,
      motivo: d.reason,
      aviso: "sin indicar",
      despues: null,
      ...(d.date > input.today ? { prevista: true as const } : {}),
    });
  }
  for (const a of input.logged) {
    rows.set(a.date, {
      fecha: a.date,
      dia: formatDayLong(a.date),
      estado: a.statusLabel,
      motivo: a.reason,
      aviso: notified(a.notified),
      despues: a.resolutionNote,
      ...(a.date > input.today ? { prevista: true as const } : {}),
    });
  }
  const filas = [...rows.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { total: filas.length, filas };
}

/** Cuenta los días del rango por estado («Trabaja: 18, Fiesta: 8, Falta: 2…»). */
export function countByStatus(days: EffectiveDay[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of days) out[d.status.label] = (out[d.status.label] ?? 0) + 1;
  return out;
}

// ---- Vacaciones ----------------------------------------------------------

export interface DayPeople {
  date: DateStr;
  names: string[];
}

export interface PersonPeriod {
  nombre: string;
  desde: DateStr;
  hasta: DateStr;
  dias: number;
}

/** Junta los días seguidos de cada persona en periodos («Ana: 6 jul – 19 jul, 14 días»). */
export function groupConsecutive(days: DayPeople[]): PersonPeriod[] {
  const byPerson = new Map<string, DateStr[]>();
  for (const d of days) for (const n of d.names) byPerson.set(n, [...(byPerson.get(n) ?? []), d.date]);
  const out: PersonPeriod[] = [];
  for (const [nombre, dates] of byPerson) {
    const sorted = [...dates].sort();
    let start = sorted[0]!;
    let prev = start;
    const close = () => out.push({ nombre, desde: start, hasta: prev, dias: diffDays(start, prev) + 1 });
    for (const d of sorted.slice(1)) {
      if (diffDays(prev, d) === 1) prev = d;
      else {
        close();
        start = d;
        prev = d;
      }
    }
    close();
  }
  return out.sort((a, b) => a.desde.localeCompare(b.desde) || a.nombre.localeCompare(b.nombre, "es"));
}

/** El día con más gente de vacaciones a la vez. */
export function peakDay(days: DayPeople[]): { fecha: DateStr; personas: number } | null {
  let best: { fecha: DateStr; personas: number } | null = null;
  for (const d of days) if (d.names.length > 0 && (!best || d.names.length > best.personas)) best = { fecha: d.date, personas: d.names.length };
  return best;
}

// ---- Cambios de planning (vista previa + confirmación) ---------------------

export interface PlannedChange {
  date: DateStr;
  from: string; // código del estado de antes (WORK, OFF…)
  to: string; // código del estado de después
}

/**
 * Código de confirmación: es la huella (HMAC con el token) de EXACTAMENTE el cambio que se enseñó. Si algo cambia
 * entre la vista previa y la confirmación (otra fecha, otro estado, el planning ya movido), no coincide.
 */
export function confirmationCode(secret: string, employeeId: string, changes: PlannedChange[]): string {
  const canon = JSON.stringify({ e: employeeId, c: changes.map((c) => [c.date, c.from, c.to]) });
  return createHmac("sha256", secret).update(canon).digest("hex").slice(0, 10);
}

export type MoveCheck =
  | { ok: true; changes: PlannedChange[]; offCode: string }
  | { ok: false; error: string };

/**
 * Mover la fiesta de un día a otro: `from` debe ser fiesta (OFF / retribuida) y `to` día de trabajo, los dos en el
 * PLANNING. `planCode(date)` da el código del planning de cada día.
 */
export function planMoveDayOff(input: { from: DateStr; to: DateStr; planCode: (d: DateStr) => string }): MoveCheck {
  const { from, to } = input;
  if (from === to) return { ok: false, error: "El día de origen y el de destino son el mismo." };
  const a = input.planCode(from);
  const b = input.planCode(to);
  if (a !== "OFF" && a !== "PAID_OFF") {
    return { ok: false, error: `El ${formatDayLong(from)} no es un día de fiesta en el planning (es «${a}»), no hay nada que mover.` };
  }
  if (b !== "WORK") {
    return { ok: false, error: `El ${formatDayLong(to)} no es un día de trabajo en el planning (es «${b}»), no se puede poner la fiesta ahí.` };
  }
  return { ok: true, offCode: a, changes: [{ date: from, from: a, to: "WORK" }, { date: to, from: "WORK", to: a }] };
}

export function describeChange(name: string, c: PlannedChange, label: (code: string) => string): string {
  return `${name}: ${formatDayLong(c.date)} ${label(c.from).toLowerCase()} → ${label(c.to).toLowerCase()}`;
}
