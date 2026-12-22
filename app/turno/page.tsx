import Link from "next/link";
import { DayView } from "@/components/day/DayView";
import { ShareButton } from "@/components/report/ShareButton";
import { GuestPinForm } from "@/components/day/GuestPinForm";
import { getLoggedAbsences } from "@/lib/absence-log";
import { addDays, formatDayLong } from "@/lib/dates";
import { db } from "@/lib/db";
import { GUEST_UNTIL, guestCanView, guestNight, guestNightParam } from "@/lib/guest";
import { guestNightNow } from "@/lib/guest-server";
import { getAisleLogs } from "@/lib/aisle-logs";
import { getGroupCovers } from "@/lib/group-covers";
import { getNotes } from "@/lib/note-queries";
import { getPendingDelays } from "@/lib/overtime-queries";
import { buildDayReport } from "@/lib/report";
import { dayShareProps } from "@/lib/report-share-props";
import { getDayRoster } from "@/lib/schedule";
import { getDepartments, getEmployees, getEntriesBetween, getSections, getSettings, getStatusTypes } from "@/lib/queries";
import { isOwner } from "@/lib/session";

export const metadata = { title: "Turno de esta noche", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Turno del compañero: siete noches a cada lado, con las anteriores en solo lectura.
 */
const navBtn = "flex min-h-11 min-w-11 items-center justify-center rounded-full text-[28px] leading-none text-accent active:bg-surface-2";

export default async function Page({ searchParams }: { searchParams: Promise<{ noche?: string }> }) {
  const night = (await guestNightNow()) ?? ((await isOwner()) ? guestNight(new Date()) : null);
  if (!night) return <GuestPinForm />;

  const date = guestNightParam(night, (await searchParams).noche);
  const readOnly = date < night;
  const settings = await getSettings();
  const [employees, departments, statusTypes, sections, entries, notes, pendingDelays, groupCovers, loggedAbsences, aisleLogs] =
    await Promise.all([
      getEmployees(),
      getDepartments(),
      getStatusTypes(),
      getSections(),
      getEntriesBetween(addDays(date, -7), addDays(date, 7)),
      getNotes(date, date),
      readOnly ? Promise.resolve({}) : getPendingDelays(date),
      getGroupCovers(date, date),
      getLoggedAbsences(db, date, date),
      settings.aislesEnabled ? getAisleLogs(date) : Promise.resolve({}),
    ]);

  // El mismo informe que comparte el dueño desde Informe (solo de esta noche).
  const roster = getDayRoster({ date, employees, entries, departments, statusTypes, groupCovers, loggedAbsences });
  const report = buildDayReport({ roster, shift: settings, sections, departments, notes, aisleLogs });

  return (
    <div className="pt-2">
      <header className="mb-2 flex items-center gap-1">
        {guestCanView(night, addDays(date, -1)) ? (
          <Link href={`/turno?noche=${addDays(date, -1)}`} aria-label="Día anterior" className={navBtn}>‹</Link>
        ) : <span aria-disabled="true" aria-label="Día anterior" className={`${navBtn} opacity-30`}>‹</span>}
        <div className="min-w-0 flex-1 text-center">
          {date === night ? (
            <>
              <h1 className="truncate text-[17px] font-semibold">{formatDayLong(date)}</h1>
              <p className="truncate text-[12px] text-muted">
                Puedes apuntar hasta las {GUEST_UNTIL}
              </p>
            </>
          ) : (
            <Link href="/turno" aria-label={`${formatDayLong(date)}. Volver a hoy`} className="flex min-h-11 min-w-0 flex-col items-center justify-center">
              <span className="block w-full truncate text-[17px] font-semibold">{formatDayLong(date)}</span>
              <span className="block w-full truncate text-[12px]">
                <span className="text-muted">{readOnly ? "Solo mirar" : "Puedes apuntar"} · </span>
                <span className="font-medium text-accent">Volver a hoy</span>
              </span>
            </Link>
          )}
        </div>
        {!report.isEmpty && <ShareButton {...dayShareProps(report, date)} />}
        {guestCanView(night, addDays(date, 1)) ? (
          <Link href={`/turno?noche=${addDays(date, 1)}`} aria-label="Día siguiente" className={navBtn}>›</Link>
        ) : <span aria-disabled="true" aria-label="Día siguiente" className={`${navBtn} opacity-30`}>›</span>}
      </header>
      <DayView
        aislesEnabled={settings.aislesEnabled}
        key={date}
        guest
        isToday={date === night}
        readOnly={readOnly}
        date={date}
        shift={{ shiftStart: settings.shiftStart, shiftEnd: settings.shiftEnd }}
        employees={employees.map((e) => ({
          id: e.id,
          name: e.name,
          startDate: e.startDate,
          defaultDepartmentId: e.defaultDepartmentId,
          defaultExtraDepartmentIds: e.defaultExtraDepartmentIds,
          sortOrder: e.sortOrder,
          rotaOrder: e.rotaOrder,
          fixedDaysOff: e.fixedDaysOff,
          active: e.active,
          // Las observaciones de la ficha son privadas: no se envían al compañero.
          notes: null,
        }))}
        departments={departments}
        statusTypes={statusTypes}
        sections={sections.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, departmentId: s.departmentId, aisle: s.aisle }))}
        // De los días de alrededor (para las fiestas pegadas a vacaciones) solo hace falta el estado.
        entries={entries.map((e) =>
          e.date === date
            ? e
            : { ...e, reason: null, arrivedAt: null, leftAt: null, timeReason: null, extraMinutes: null, extraNote: null, segments: [] },
        )}
        notes={notes}
        pendingDelays={pendingDelays}
        groupDepartmentIds={groupCovers.map((g) => g.departmentId)}
        aisleLogs={aisleLogs}
        loggedAbsences={loggedAbsences}
      />
    </div>
  );
}
