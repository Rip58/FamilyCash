"use client";

import { type ReactNode, useEffect, useMemo, useOptimistic, useState, useSyncExternalStore, useTransition } from "react";
import { NoteList } from "@/components/notes/NoteList";
import { NoteSheet } from "@/components/notes/NoteSheet";
import { Card } from "@/components/ui/Card";
import { cn } from "@/components/ui/cn";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Icon, tint } from "@/components/ui/icons";
import {
  addSegment as addSegmentAction,
  deleteSegment as deleteSegmentAction,
  setDepartment as setDepartmentAction,
  setAttendance as setAttendanceAction,
  setOvertimeBulk as setOvertimeBulkAction,
  setReason as setReasonAction,
  setStatus as setStatusAction,
  setTimes as setTimesAction,
  updateSegment as updateSegmentAction,
  type ActionResult,
} from "@/app/actions/day";
import { type DateStr, madridParts } from "@/lib/dates";
import { type PendingDelay, formatOvertime, totalOvertime } from "@/lib/overtime";
import type { NoteType, NoteView } from "@/lib/notes";
import { statusAbbr } from "@/lib/week";
import {
  type DayEntryLite,
  type DepartmentLite,
  type EmployeeLite,
  type LoggedAbsence,
  type RosterMember,
  type StatusTypeLite,
  getDayRoster,
  hasStarted,
} from "@/lib/schedule";
import { type EntryPatch, type ShiftTimes, applyEntryPatch } from "@/lib/segments";
import { setAbsenceNotice } from "@/app/actions/absences";
import { setAisleHidden, setAisleStarts } from "@/app/actions/aisles";
import { useRouter } from "next/navigation";
import { setGroupCover } from "@/app/actions/group";
import { AbsentSheet } from "./AbsentSheet";
import { AislesSheet, type AisleCandidate, type AisleGroup } from "./AislesSheet";
import { type AisleInfo, aisleKey } from "@/lib/aisle-format";
import { EmployeeRow } from "./EmployeeRow";
import { EmployeeSheet } from "./EmployeeSheet";
import { MoveSheet } from "./MoveSheet";
import { OvertimeSheet, type OvertimeGroup } from "./OvertimeSheet";
import { GuestModeContext } from "./guest-mode";
import { useLiveNight } from "./useLiveNight";
import type { SectionLite, SheetOps } from "./types";

interface DayViewProps {
  date: DateStr;
  shift: ShiftTimes;
  employees: EmployeeLite[];
  departments: DepartmentLite[];
  statusTypes: StatusTypeLite[];
  sections: SectionLite[];
  entries: DayEntryLite[];
  /** Notas de la noche. */
  notes: NoteView[];
  /** La fecha mostrada es la noche operativa actual. */
  isToday?: boolean;
  readOnly?: boolean;
  /** Retrasos que aún deben recuperar (de noches anteriores), por empleado. */
  pendingDelays?: Record<string, PendingDelay[]>;
  /** Departamentos sin nadie que esta noche hace el «Grupo». */
  groupDepartmentIds?: string[];
  /** Control de pasillos: lo apuntado de cada departamento esta noche (hora, palés subidos y bajados). */
  aisleLogs?: Record<string, AisleInfo>;
  aislesEnabled?: boolean;
  /** Faltas del registro de esta noche (una falta resuelta en Semana sigue saliendo como falta). */
  loggedAbsences?: LoggedAbsence[];
  /** Abierto con el enlace del compañero (sin ficha ni otras noches). */
  guest?: boolean;
  /** Lo que ha hecho el compañero esta noche (solo en tu Hoy). */
  guestChanges?: { text: string; time: string }[];
}

const subscribeNever = () => () => {};
// Lista sin departamentos (orden del Excel): se recuerda en este móvil.
const FLAT_KEY = "hoy:sinDepartamentos";
const currentMadridHour = () => madridParts(new Date()).hour;

interface OptimisticAction {
  employeeId: string;
  patch: EntryPatch;
}

export function DayView({
  date,
  shift,
  employees,
  departments,
  statusTypes,
  sections,
  entries,
  notes,
  isToday = false,
  readOnly = false,
  pendingDelays = {},
  groupDepartmentIds = [],
  aisleLogs = {},
  aislesEnabled = true,
  loggedAbsences = [],
  guest = false,
  guestChanges = [],
}: DayViewProps) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  useLiveNight(date, pending);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ id: string; open: boolean } | null>(null);
  const [move, setMove] = useState<{ id: string; open: boolean; checkIn?: boolean } | null>(null);
  const [absentSheet, setAbsentSheet] = useState<{ id: string; open: boolean; change?: boolean } | null>(null);
  const [closeSheet, setCloseSheet] = useState<{ open: boolean; n: number }>({ open: false, n: 0 });
  const [aisleSheet, setAisleSheet] = useState<{ open: boolean; n: number }>({ open: false, n: 0 });
  const madridHour = useSyncExternalStore(subscribeNever, currentMadridHour, () => null);
  const [noteSheet, setNoteSheet] = useState<{ open: boolean; employeeId: string | null; type?: NoteType }>({ open: false, employeeId: null });
  const [flat, setFlat] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(FLAT_KEY) === "1") setFlat(true);
    } catch {
      /* almacenamiento no disponible */
    }
  }, []);
  const toggleFlat = () => {
    const next = !flat;
    setFlat(next);
    try {
      localStorage.setItem(FLAT_KEY, next ? "1" : "0");
    } catch {
      /* ignorar */
    }
  };

  const [optEntries, applyOptimistic] = useOptimistic(entries, (cur: DayEntryLite[], a: OptimisticAction) => {
    const employee = employees.find((e) => e.id === a.employeeId);
    if (!employee) return cur;
    const existing = cur.find((e) => e.employeeId === a.employeeId && e.date === date);
    const next = applyEntryPatch(existing, employee, date, statusTypes, a.patch, shift.shiftStart);
    return existing ? cur.map((e) => (e === existing ? next : e)) : [...cur, next];
  });

  // «Grupo»: departamentos sin nadie que hacen entre los compañeros (con respuesta inmediata al tocar).
  const [groupIds, applyGroup] = useOptimistic(groupDepartmentIds, (cur: string[], a: { id: string; on: boolean }) =>
    a.on ? [...cur.filter((x) => x !== a.id), a.id] : cur.filter((x) => x !== a.id),
  );
  const setGroup = (departmentId: string, on: boolean) =>
    startTransition(async () => {
      applyGroup({ id: departmentId, on });
      const r = await setGroupCover({ date, departmentId, on });
      if (!r.ok) setError(r.error);
    });

  const roster = useMemo(
    () =>
      getDayRoster({
        date,
        employees,
        entries: optEntries,
        departments,
        statusTypes,
        groupCovers: groupIds.map((departmentId) => ({ date, departmentId })),
        loggedAbsences,
      }),
    [date, employees, optEntries, departments, statusTypes, groupIds, loggedAbsences],
  );
  // Control de pasillos: TODOS los departamentos de la noche, con su gente. Una persona puede hacer varios pasillos:
  // `personDepts` = sus departamentos de la noche (el principal primero, luego los que además cubre).
  const personDepts = new Map<string, string[]>();
  for (const d of roster.departments) for (const m of d.present) personDepts.set(m.employee.id, [d.department.id, ...(personDepts.get(m.employee.id) ?? [])]);
  for (const d of roster.departments) for (const m of d.covering) personDepts.set(m.employee.id, [...(personDepts.get(m.employee.id) ?? []), d.department.id]);
  // Un departamento sale como una fila; si tiene pasillos separados (secciones marcadas en Ajustes → Secciones: Leche,
  // Café…), salen ellos en su lugar, cada uno con su gente, horas, palés y nota.
  const aisleGroups: AisleGroup[] = roster.departments.flatMap((d): AisleGroup[] => {
    const subs = sections.filter((s) => s.aisle && s.departmentId === d.department.id);
    if (subs.length > 0) {
      return subs.map((s) => ({
        key: aisleKey(d.department.id, s.id),
        departmentId: d.department.id,
        sectionId: s.id,
        name: s.name,
        parent: d.department.name,
        color: d.department.color,
        mode: "list",
        people: [],
        byGroup: false,
        hidden: aisleLogs[aisleKey(d.department.id, s.id)]?.hidden === true,
      }));
    }
    return [
      {
        key: d.department.id,
        departmentId: d.department.id,
        sectionId: null,
        name: d.department.name,
        parent: null,
        color: d.department.color,
        mode: "department",
        people: [...d.present, ...d.covering].map((m) => {
          const mine = personDepts.get(m.employee.id) ?? [];
          const habitual = [m.employee.defaultDepartmentId, ...(m.employee.defaultExtraDepartmentIds ?? [])];
          return { id: m.employee.id, name: m.employee.name, removable: mine.length > 1 || !habitual.includes(d.department.id) };
        }),
        byGroup: d.byGroup,
        hidden: aisleLogs[d.department.id]?.hidden === true,
      },
    ];
  });
  // A quién se puede añadir a un pasillo: SOLO los que están presentes esta noche (trabajan; ni fiesta, ni vacaciones, ni
  // baja, ni faltas), y solo el nombre.
  const aisleCandidates: AisleCandidate[] = [
    ...roster.departments.flatMap((d) => d.present.map((m) => m.employee)),
    ...roster.unassigned.map((m) => m.employee),
  ]
    .map((e) => ({ id: e.id, name: e.name }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const sectionNames = useMemo(() => new Map(sections.map((s) => [s.id, s.name])), [sections]);
  const activeSections = useMemo(() => sections, [sections]);
  const activeDepartments = useMemo(() => departments.filter((d) => d.active !== false), [departments]);
  const noteOptions = useMemo(
    () => ({
      employees: employees
        .filter((e) => e.active && hasStarted(e, date))
        .map((e) => ({ id: e.id, name: e.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "es")),
      departments: activeDepartments.map((d) => ({ id: d.id, name: d.name })),
      sections: sections.map((s) => ({ id: s.id, name: s.name })),
    }),
    [employees, date, activeDepartments, sections],
  );
  const notesBy = useMemo(() => {
    const m = new Map<string, NoteView[]>();
    for (const n of notes) for (const id of n.employeeIds) m.set(id, [...(m.get(id) ?? []), n]);
    return m;
  }, [notes]);
  const openNote = (employeeId: string | null, type?: NoteType) => setNoteSheet({ open: true, employeeId, type });

  const allMembers = useMemo(() => {
    const m = new Map<string, RosterMember>();
    for (const d of roster.departments) for (const x of [...d.present, ...d.absent]) m.set(x.employee.id, x);
    for (const x of roster.unassigned) m.set(x.employee.id, x);
    for (const g of roster.absentByStatus) for (const x of g.members) m.set(x.employee.id, x);
    return m;
  }, [roster]);

  const commit = (employeeId: string, patch: EntryPatch, call: () => Promise<ActionResult>) => {
    startTransition(async () => {
      applyOptimistic({ employeeId, patch });
      const r = await call();
      setError(r.ok ? null : r.error);
    });
  };

  const opsFor = (employeeId: string): SheetOps => {
    const base = { employeeId, date };
    return {
      setStatus: (statusTypeId, reason, present) =>
        commit(employeeId, { kind: "status", statusTypeId, reason, present }, () =>
          setStatusAction({ ...base, statusTypeId, reason, present }),
        ),
      setReason: (reason) =>
        commit(employeeId, { kind: "reason", reason }, () => setReasonAction({ ...base, reason: reason.trim() || null })),
      setDepartment: (departmentId, extraDepartmentIds = []) =>
        commit(employeeId, { kind: "department", departmentId, extraDepartmentIds }, () =>
          setDepartmentAction({ ...base, departmentId, extraDepartmentIds }),
        ),
      setTimes: (t) => {
        const arrivedAt = t.arrivedAt || null;
        const leftAt = t.leftAt || null;
        const timeReason = t.timeReason.trim() || null;
        commit(employeeId, { kind: "times", arrivedAt, leftAt, timeReason }, () =>
          setTimesAction({ ...base, arrivedAt, leftAt, timeReason }),
        );
      },
      addSegment: (s) =>
        commit(
          employeeId,
          { kind: "segmentAdd", segment: { ...s, id: `tmp-${Date.now()}`, note: null, sortOrder: 0 } },
          () => addSegmentAction({ ...base, ...s }),
        ),
      updateSegment: (id, s) =>
        commit(employeeId, { kind: "segmentUpdate", segment: { ...s, id, note: null, sortOrder: 0 } }, () =>
          updateSegmentAction({ ...base, segmentId: id, ...s }),
        ),
      deleteSegment: (id) =>
        commit(employeeId, { kind: "segmentDelete", id }, () => deleteSegmentAction({ ...base, segmentId: id })),
    };
  };

  const openSheet = (id: string) => {
    setError(null);
    setSheet({ id, open: true });
  };
  const openMove = (id: string) => setMove({ id, open: true });
  const setPresent = (employeeId: string, present: boolean) =>
    commit(employeeId, { kind: "attendance", present }, () => setAttendanceAction({ employeeId, date, present }));

  /** `groupId` = burbuja de departamento en la que se pinta (no repetir ese nombre en la fila). */
  const MismatchTag = readOnly ? "div" : "button";
  const row = (m: RosterMember, groupId: string | null) => (
    <EmployeeRow
      key={m.employee.id}
      member={m}
      readOnly={readOnly}
      groupId={groupId}
      sectionNames={sectionNames}
      departments={deptMap}
      shift={shift}
      showStatus={!m.day.isWorking}
      notes={notesBy.get(m.employee.id)?.length ?? 0}
      onOpen={() => openSheet(m.employee.id)}
      attendance={
        !readOnly && m.day.isWorking
          ? {
              // Por la noche solo se valida: el puesto se organiza antes con ⇄.
              onPresent: () => setPresent(m.employee.id, true),
              onMove: activeDepartments.length > 0 ? () => openMove(m.employee.id) : undefined,
              onUndo: () => setPresent(m.employee.id, false),
              onAbsent: () => setAbsentSheet({ id: m.employee.id, open: true }),
            }
          : undefined
      }
      absence={
        readOnly || m.day.isWorking
          ? undefined
          : {
              onConfirm: () => setPresent(m.employee.id, true),
              onUndo: () => setPresent(m.employee.id, false),
              onChange: () => setAbsentSheet({ id: m.employee.id, open: true, change: true }),
            }
      }
    />
  );

  const sheetMember = sheet ? allMembers.get(sheet.id) : undefined;
  const moveMember = move ? allMembers.get(move.id) : undefined;
  const absentMember = absentSheet ? allMembers.get(absentSheet.id) : undefined;
  const closeGroups = useMemo<OvertimeGroup[]>(() => {
    const groups: OvertimeGroup[] = roster.departments
      .filter((d) => d.present.length > 0)
      .map((d) => ({ id: d.department.id, name: d.department.name, color: d.department.color, members: d.present }));
    if (roster.unassigned.length > 0) {
      groups.push({ id: "none", name: "Sin departamento", color: null, members: roster.unassigned });
    }
    return groups;
  }, [roster]);
  const nightExtra = useMemo(
    () => totalOvertime(closeGroups.flatMap((g) => g.members.map((m) => m.day))),
    [closeGroups],
  );
  const closeHighlight = isToday && madridHour !== null && madridHour >= 5 && madridHour < 12;
  // Orden fijo (departamento habitual y orden de Ajustes) para que la fila no salte al asignar sitio.
  const deptOrder = new Map(departments.map((d) => [d.id, d.sortOrder]));
  const habitualOrder = (m: RosterMember) =>
    m.employee.defaultDepartmentId ? (deptOrder.get(m.employee.defaultDepartmentId) ?? 9999) : 9999;
  const byOrder = (a: RosterMember, b: RosterMember) =>
    habitualOrder(a) - habitualOrder(b) ||
    a.employee.sortOrder - b.employee.sortOrder ||
    a.employee.name.localeCompare(b.employee.name, "es");
  const expected = [...roster.departments.flatMap((d) => d.present), ...roster.unassigned];
  // Una burbuja por departamento (donde trabaja hoy) + "Sin departamento".
  const groups = [
    ...roster.departments
      .filter((d) => d.present.length > 0 || d.covering.length > 0 || d.isEmpty || d.byGroup)
      // Los que se han quedado sin nadie, arriba (son los que hay que resolver).
      .sort((a, b) => Number(b.isEmpty) - Number(a.isEmpty))
      .map((d) => ({
        id: d.department.id,
        name: d.department.name,
        color: d.department.color as string | null,
        // Los que vienen de otro departamento a cubrir éste, al final.
        members: [...[...d.present].sort(byOrder), ...[...d.covering].sort(byOrder)],
        staffed: d.staffed,
        target: d.targetStaff,
        isEmpty: d.isEmpty,
        isUnder: d.isUnderStaffed,
        byGroup: d.byGroup,
      })),
    ...(roster.unassigned.length > 0
      ? [{ id: "none", name: "Sin departamento", color: null, members: [...roster.unassigned].sort(byOrder), staffed: roster.unassigned.length, target: 0, isEmpty: false, isUnder: false, byGroup: false }]
      : []),
  ];
  const confirmed = expected.filter((m) => m.day.present).length;
  const everyone = [...expected, ...roster.absentByStatus.flatMap((g) => g.members)];
  const validated = everyone.filter((m) => m.day.present).length;
  const mismatches = [...expected, ...roster.absentByStatus.flatMap((g) => g.members)]
    .filter((m) => m.day.planned)
    .sort(byOrder);
  const absentGroups = roster.absentByStatus.filter((g) => g.members.length > 0);

  const absentMembers = absentGroups.flatMap((g) => g.members);
  // Orden del Excel (Semana → Ver sin departamentos); sin orden, al final por el orden habitual.
  const flatMembers = [...expected, ...absentMembers].sort(
    (a, b) => (a.employee.rotaOrder ?? 1e9) - (b.employee.rotaOrder ?? 1e9) || byOrder(a, b),
  );
  const allValidated = everyone.length > 0 && validated === everyone.length;

  return (
    <GuestModeContext.Provider value={guest}>
    <div className="flex flex-col gap-2 pb-6">
      <div className="flex items-center gap-1">
        {/* Contadores en una sola línea (si no caben, se deslizan de lado). */}
        <p className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto whitespace-nowrap" aria-label="Resumen del día">
          {roster.countsByStatus.map(({ status, count }) => (
            <span
              key={status.id}
              title={status.label}
              aria-label={`${count} ${status.label.toLowerCase()}`}
              className="inline-flex h-7 shrink-0 items-center gap-[3px] rounded-full px-1.5 text-[12px] font-semibold tabular-nums"
              style={{ backgroundColor: tint(status.color, 18) }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: status.color }} aria-hidden />
              {count}
              <span className="font-medium text-muted">{statusAbbr(status)}</span>
            </span>
          ))}
          {everyone.length > 0 && (
            <span
              aria-label={`Pasar lista: ${validated} de ${everyone.length} validados; ${confirmed} de ${expected.length} han venido`}
              className={cn(
                "inline-flex h-7 shrink-0 items-center rounded-full px-1.5 text-[12px] font-semibold tabular-nums",
                allValidated ? "bg-success/20 text-success" : "text-muted",
              )}
            >
              ✓ {validated}/{everyone.length}
            </span>
          )}
        </p>
        <ActionMenu
          label="Opciones del día"
          badge={!readOnly && (closeHighlight || nightExtra !== 0)}
          items={[
            ...(!readOnly ? [{ icon: "note" as const, label: "Añadir nota o foto", onSelect: () => openNote(null) },
            { icon: "signature" as const, label: "Notificación a un empleado", onSelect: () => openNote(null, "NOTIFICATION") }] : []),
            {
              icon: flat ? "group" : "list",
              label: flat ? "Agrupar por departamentos" : "Ver sin departamentos",
              onSelect: toggleFlat,
            },
            ...(!readOnly && aislesEnabled ? [{
              icon: "route" as const,
              label: "Control de pasillos",
              onSelect: () => setAisleSheet((s) => ({ open: true, n: s.n + 1 })),
            }] : []),
            ...(!readOnly ? [{
              icon: "clockMoon" as const,
              label: "Cierre de turno",
              hint: nightExtra !== 0 ? formatOvertime(nightExtra, true) : undefined,
              highlight: closeHighlight,
              onSelect: () => setCloseSheet((s) => ({ open: true, n: s.n + 1 })),
            }] : []),
          ]}
        />
      </div>

      {mismatches.length > 0 && (
        <section aria-label="No cuadra con el planning" className="rounded-card bg-warning/12 px-3.5 py-1.5">
          <h2 className="flex min-h-8 items-center gap-1.5 text-[14px] font-semibold">
            <span aria-hidden>⚠️</span> No cuadra con el planning · {mismatches.length}
          </h2>
          <ul className="divide-y divide-warning/25">
            {mismatches.map((m) => (
              <li key={m.employee.id} className="flex items-center gap-2">
                <MismatchTag
                  onClick={readOnly ? undefined : () => openSheet(m.employee.id)}
                  className="flex min-h-11 min-w-0 flex-1 flex-col justify-center text-left"
                >
                  <span className="truncate text-[15px] leading-tight">{m.employee.name}</span>
                  <span className="flex flex-wrap items-center gap-1 text-[12px] leading-tight">
                    <span className="text-muted">{m.day.planned!.label}</span>
                    <span aria-hidden>→</span>
                    <span className="font-semibold" style={{ color: m.day.status.color }}>
                      {m.day.status.code === "WORK" ? "Ha venido" : m.day.status.label}
                    </span>
                  </span>
                </MismatchTag>
                {!readOnly && <button
                  type="button"
                  onClick={() => opsFor(m.employee.id).setStatus(m.day.planned!.id)}
                  aria-label={`Dejar a ${m.employee.name} como el planning`}
                  className="min-h-11 shrink-0 px-2 text-[13px] font-semibold text-accent"
                >
                  Como el planning
                </button>}
              </li>
            ))}
          </ul>
          <p className="pb-1 text-[12px] leading-snug text-muted">Si el planning está mal, corrígelo en Semana.</p>
        </section>
      )}

      {!guest && guestChanges.length > 0 && (
        <Card flush aria-label="Cambios del compañero">
          <details>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-[13px] font-semibold text-accent [&::-webkit-details-marker]:hidden">
              <Icon name="users" className="h-4 w-4" strokeWidth={2.2} />
              <span className="flex-1">Cambios del compañero · {guestChanges.length}</span>
              <span aria-hidden className="text-muted">›</span>
            </summary>
            <ul className="divide-y divide-line px-3 pb-2">
              {guestChanges.map((c, i) => (
                <li key={i} className="flex gap-2 py-1.5 text-[13px] leading-snug">
                  <span className="shrink-0 tabular-nums text-muted">{c.time}</span>
                  <span className="min-w-0 break-words">{c.text}</span>
                </li>
              ))}
            </ul>
          </details>
        </Card>
      )}

      {notes.length > 0 && (
        <Card flush aria-label="Notas de la noche">
          <h2 className="flex min-h-7 items-center px-3 text-[12px] font-semibold uppercase tracking-wide text-muted">
            Notas de la noche · {notes.length}
          </h2>
          <div className="px-3 pb-1">
            <NoteList notes={notes} options={noteOptions} defaults={{ date }} compact readOnly={readOnly} />
          </div>
        </Card>
      )}

      {flat ? (
        flatMembers.length > 0 && (
          <Card flush aria-label="Todos (orden del Excel)">
            <div className="divide-y divide-line">{flatMembers.map((m) => row(m, null))}</div>
          </Card>
        )
      ) : (
        <>
          {groups.map((g) => {
            const came = g.members.filter((m) => m.day.present).length;
            return (
              <GroupCard
                key={g.id}
                name={g.name}
                color={g.color}
                danger={g.isEmpty}
                badges={
                  <>
                    {g.members.length > 0 && (
                      <span className={cn(came === g.members.length && "text-success")}>
                        ✓ {came}/{g.members.length}
                      </span>
                    )}
                    {g.byGroup ? (
                      <span className="text-success">Grupo</span>
                    ) : (
                      g.target > 0 && (
                        <span className={cn(g.isEmpty ? "text-danger" : g.isUnder && "text-warning")}>
                          {g.staffed}/{g.target} plazas
                        </span>
                      )
                    )}
                  </>
                }
              >
                {g.isEmpty ? (
                  <div className="flex items-center gap-2 px-3.5 py-1">
                    <p className="flex-1 text-[14px] font-semibold text-danger">Sin personal</p>
                    {!readOnly && <button
                      type="button"
                      onClick={() => setGroup(g.id, true)}
                      className="press flex min-h-11 items-center gap-1.5 rounded-control bg-accent/15 px-3 text-[14px] font-semibold text-accent"
                    >
                      <Icon name="users" className="h-4 w-4" strokeWidth={2.2} />
                      Lo hace el grupo
                    </button>}
                  </div>
                ) : g.byGroup ? (
                  <div className="flex items-center gap-2 px-3.5 py-1">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success text-white">
                      <Icon name="users" className="h-3.5 w-3.5" strokeWidth={2.4} />
                    </span>
                    <p className="min-w-0 flex-1 text-[14px]">
                      <b>Grupo</b> <span className="text-muted">· lo hacen los compañeros</span>
                    </p>
                    {!readOnly && <button
                      type="button"
                      onClick={() => setGroup(g.id, false)}
                      aria-label={`Quitar «Grupo» de ${g.name}`}
                      className="min-h-11 px-2 text-[13px] font-medium text-muted"
                    >
                      Quitar
                    </button>}
                  </div>
                ) : (
                  g.members.map((m) => row(m, g.id))
                )}
              </GroupCard>
            );
          })}
          {absentGroups.map((g) => {
            const ok = g.members.filter((m) => m.day.present).length;
            return (
              <GroupCard
                key={g.status.id}
                name={g.status.label}
                color={g.status.color}
                badges={<span className={cn(ok === g.members.length && "text-success")}>✓ {ok}/{g.members.length}</span>}
              >
                {g.members.map((m) => row(m, null))}
              </GroupCard>
            );
          })}
        </>
      )}

      {sheet && sheetMember && (
        <EmployeeSheet
          key={sheet.id}
          open={sheet.open}
          onClose={() => setSheet((s) => (s ? { ...s, open: false } : s))}
          member={sheetMember}
          departments={departments}
          sections={activeSections}
          shift={shift}
          busy={pending}
          error={error}
          ops={opsFor(sheet.id)}
          notes={notesBy.get(sheet.id) ?? []}
          noteOptions={noteOptions}
          onAddNote={() => {
            setSheet((s) => (s ? { ...s, open: false } : s));
            openNote(sheet.id);
          }}
          statusTypes={statusTypes}
          onNotice={(notified, statusTypeId) => void setAbsenceNotice({ employeeId: sheet.id, date, notified, statusTypeId })}
          onOvertime={() => {
            setSheet((s) => (s ? { ...s, open: false } : s));
            setCloseSheet((c) => ({ open: true, n: c.n + 1 }));
          }}
        />
      )}

      {aislesEnabled && aisleSheet.n > 0 && (
        <AislesSheet
          key={aisleSheet.n}
          open={aisleSheet.open}
          onClose={() => setAisleSheet((s) => ({ ...s, open: false }))}
          groups={aisleGroups}
          candidates={aisleCandidates}
          names={Object.fromEntries(employees.map((e) => [e.id, e.name]))}
          logs={aisleLogs}
          onAssign={(id, departmentId) => {
            const mine = personDepts.get(id) ?? [];
            if (mine.includes(departmentId)) return;
            // Se suma a lo que ya hace; si no tenía departamento, éste pasa a ser el principal.
            opsFor(id).setDepartment(mine[0] ?? departmentId, mine.length > 0 ? [...mine.slice(1), departmentId] : []);
          }}
          onRemove={(id, departmentId) => {
            const rest = (personDepts.get(id) ?? []).filter((x) => x !== departmentId);
            // Sin ninguno más, vuelve a su departamento habitual.
            opsFor(id).setDepartment(rest[0] ?? null, rest.slice(1));
          }}
          onAddNote={() => openNote(null)}
          onToggleHidden={(departmentId, sectionId, hidden) =>
            startTransition(async () => {
              const r = await setAisleHidden({ date, departmentId, sectionId, hidden });
              if (r.ok) router.refresh();
              else setError(r.error);
            })
          }
          onSave={async (items) => {
            const r = await setAisleStarts({ date, items });
            if (!r.ok) setError(r.error);
            return r;
          }}
        />
      )}

      {closeSheet.n > 0 && (
        <OvertimeSheet
          key={closeSheet.n}
          open={closeSheet.open}
          onClose={() => setCloseSheet((s) => ({ ...s, open: false }))}
          groups={closeGroups}
          shift={shift}
          pendingDelays={pendingDelays}
          onSave={async (items) => {
            const r = await setOvertimeBulkAction({ date, items });
            if (!r.ok) setError(r.error);
            return r;
          }}
        />
      )}

      {absentSheet && absentMember && (
        <AbsentSheet
          key={absentSheet.id}
          open={absentSheet.open}
          onClose={() => setAbsentSheet((s) => (s ? { ...s, open: false } : s))}
          title={absentSheet.change ? `${absentMember.employee.name} · no cuadra` : `${absentMember.employee.name} no ha venido`}
          note={
            <>
              Planning: <b>{(absentMember.day.planned ?? absentMember.day.status).label}</b>. La Semana no cambia: si no
              cuadra, queda como aviso.
            </>
          }
          current={absentSheet.change ? absentMember.day.status.id : null}
          statusTypes={statusTypes}
          askNotice={(absentMember.day.planned ?? absentMember.day.status).isWorking}
          onConfirm={(statusTypeId, reason, notified) => {
            opsFor(absentSheet.id).setStatus(statusTypeId, reason);
            // Registro de faltas: si avisó o no (queda en su historial aunque luego se cambie el día).
            if (notified !== null && (absentMember.day.planned ?? absentMember.day.status).isWorking) {
              void setAbsenceNotice({ employeeId: absentSheet.id, date, notified, statusTypeId });
            }
          }}
          onCame={
            absentSheet.change
              ? () => {
                  const work = statusTypes.find((s) => s.code === "WORK");
                  if (!work) return;
                  opsFor(absentSheet.id).setStatus(work.id, null);
                  if (activeDepartments.length > 0) setMove({ id: absentSheet.id, open: true, checkIn: true });
                }
              : undefined
          }
        />
      )}

      {move && moveMember && (
        <MoveSheet
          open={move.open}
          onClose={() => setMove((m) => (m ? { ...m, open: false } : m))}
          name={moveMember.employee.name}
          title={move.checkIn ? `${moveMember.employee.name} ha venido · ¿Dónde trabaja hoy?` : undefined}
          departments={activeDepartments}
          currentId={moveMember.day.departmentId}
          extraIds={moveMember.day.extraDepartmentIds}
          habitualId={moveMember.employee.defaultDepartmentId}
          onPick={(id, extras) =>
            opsFor(move.id).setDepartment(id === moveMember.employee.defaultDepartmentId ? null : id, extras)
          }
        />
      )}

      <NoteSheet
        open={noteSheet.open}
        onClose={() => setNoteSheet((n) => ({ ...n, open: false }))}
        defaults={{ date, employeeId: noteSheet.employeeId, type: noteSheet.type }}
        options={noteOptions}
      />
    </div>
    </GuestModeContext.Provider>
  );
}

/** Burbuja de departamento o de estado: cabecera pastel baja con barra de color. */
function GroupCard({
  name,
  color,
  badges,
  danger,
  children,
}: {
  name: string;
  color: string | null;
  badges: ReactNode;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <Card flush tone={danger ? "danger" : "default"} aria-label={name}>
      <div
        className="flex min-h-7 items-center justify-between gap-2 border-l-4 px-3"
        style={{ backgroundColor: tint(color, 16), borderLeftColor: color ?? "#64748b" }}
      >
        <h2 className="min-w-0 truncate text-[13px] font-semibold">{name}</h2>
        <span className="flex shrink-0 items-center gap-2.5 text-[12px] font-semibold tabular-nums text-muted">{badges}</span>
      </div>
      <div className="divide-y divide-line">{children}</div>
    </Card>
  );
}
