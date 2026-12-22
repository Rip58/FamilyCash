import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { VacationOverview } from "@/components/vacations/VacationOverview";
import { fromDbDate, isDateStr, madridToday, weekStart } from "@/lib/dates";
import { db } from "@/lib/db";
import { getDepartments, getEmployees } from "@/lib/queries";
import { ensureVacationPins, getVacationCampaign, getVacationExtraDaysMap, getVacationWeeks } from "@/lib/vacation-queries";
import {
  VACATION_PAGE_READY,
  calendarStartMonth,
  groupWeekRules,
  monthDays,
  needsSignature,
  parseSignedRanges,
  vacationConflicts,
  vacationDayLoad,
  vacationGrid,
  vacationInvite,
  vacationRequestRows,
  vacationWeekGrid,
  vacationYearSummary,
  yearWeeks,
} from "@/lib/vacations";
import { compactNames } from "@/lib/week";

export const metadata = { title: "Vacaciones" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ semana?: string; persona?: string; vista?: string; mes?: string; desde?: string }> }) {
  const { semana, persona, vista, mes, desde } = await searchParams;
  const campaign = await getVacationCampaign();
  if (!campaign) notFound();
  const weeks = yearWeeks(campaign.year);
  const view = vista === "quien" ? "quien" : vista === "calendario" ? "calendario" : vista === "anio" ? "anio" : vista === "mes" ? "mes" : semana ? "semana" : "mes";
  const today = madridToday();
  const fallbackMonth = Number(today.slice(0, 4)) < campaign.year ? 0 : Number(today.slice(0, 4)) > campaign.year ? 11 : Number(today.slice(5, 7)) - 1;
  const month = mes && new RegExp(`^${campaign.year}-(0[1-9]|1[0-2])$`).test(mes) ? Number(mes.slice(5)) - 1 : fallbackMonth;
  const calendarMonth = calendarStartMonth(campaign.year, today, desde);
  const wanted = weekStart(semana && isDateStr(semana) ? semana : madridToday());
  // Fuera del año de la campaña: su primera (o última) semana.
  const monday = wanted < weeks[0]! ? weeks[0]! : wanted > weeks.at(-1)! ? weeks.at(-1)! : wanted;

  const [employees, departments, rules, periods, signed] = await Promise.all([
    getEmployees(),
    getDepartments(),
    getVacationWeeks(campaign.year),
    db.vacationPeriod.findMany({ where: { year: campaign.year } }),
    db.vacationSubmission.findMany({ where: { year: campaign.year }, distinct: ["employeeId"], select: { employeeId: true } }),
  ]);
  const lastSigned = await db.vacationSubmission.findMany({
    where: { year: campaign.year },
    orderBy: { signedAt: "desc" },
    distinct: ["employeeId"],
    select: { employeeId: true, periods: true },
  });
  const unreadRows = await db.vacationMessage.groupBy({
    by: ["employeeId", "kind"],
    where: { year: campaign.year, fromOwner: false, seen: false },
    _count: { _all: true },
  });
  const submitters = await db.vacationMessage.findMany({
    where: { year: campaign.year, kind: { in: ["SUBMIT", "PENDING"] } },
    distinct: ["employeeId"],
    select: { employeeId: true },
  });
  const active = employees.filter((e) => e.active);
  const short = compactNames(active);
  const rule = rules.find((w) => w.weekStart === monday) ?? null;
  // La regla puede ser de varias semanas seguidas: el ⋯ las cambia todas juntas.
  const ruleRange = groupWeekRules(rules).find((r) => r.from <= monday && monday <= r.to) ?? null;
  const gridEmployeesWithNames = active.map((e, i) => ({ id: e.id, name: e.name, alias: short[i], departmentId: e.defaultDepartmentId }));
  const viewDepartments = departments.filter((d) => d.active !== false)
    .map((d) => ({ id: d.id, name: d.name, color: d.color ?? null, secondary: !!d.secondary }));
  const viewPeriods = periods.map((p) => ({ id: p.id, employeeId: p.employeeId, start: fromDbDate(p.start), end: fromDbDate(p.end), status: p.status }));
  const args = { employees: gridEmployeesWithNames, departments: viewDepartments, periods: viewPeriods, campaign };
  const grid = view === "semana" ? vacationWeekGrid({ ...args, monday, week: rule }) : null;
  const monthGrid = view === "mes" ? vacationGrid({ ...args, days: monthDays(campaign.year, month), weekRule: (m) => rules.find((r) => r.weekStart === m) ?? null }) : null;
  const calendarDays = view === "calendario"
    ? [...monthDays(campaign.year, calendarMonth), ...monthDays(campaign.year, calendarMonth + 1)] : [];
  const calendarLoad = vacationDayLoad({ days: calendarDays, employees: gridEmployeesWithNames, periods: viewPeriods });
  const calendarData = calendarLoad.map(({ date, people }) => {
    const dayGrid = vacationGrid({ ...args, days: [date], weekRule: (m) => rules.find((r) => r.weekStart === m) ?? null });
    return {
      date,
      people: people.map((person) => {
        const employee = gridEmployeesWithNames.find((e) => e.id === person.employeeId)!;
        const department = viewDepartments.find((d) => d.id === employee.departmentId);
        return { ...person, name: employee.name, color: department?.color ?? "#64748b" };
      }),
      over: dayGrid.groups.filter((group) => group.over[0]).map((group) => ({
        id: group.id, name: group.name, count: group.counts[0]!, max: group.maxByDay[0]!,
      })),
    };
  });
  let requestRows: (ReturnType<typeof vacationRequestRows>[number] & { invite: string | null })[] = [];
  if (view === "quien") {
    const ids = active.map((e) => e.id);
    const [pins, extraDays, h] = await Promise.all([
      ensureVacationPins(ids),
      getVacationExtraDaysMap(ids, campaign.year),
      headers(),
    ]);
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    const url = `${proto}://${host}/vacaciones`;
    requestRows = vacationRequestRows({
      employees: gridEmployeesWithNames,
      departments: viewDepartments,
      periods: viewPeriods,
      submissions: lastSigned.map((s) => ({ employeeId: s.employeeId, periods: parseSignedRanges(s.periods) })),
      workDays: Object.fromEntries(ids.map((id) => [id, campaign.workDays + (extraDays.get(id) ?? 0)])),
    }).map((row) => {
      const pin = pins.get(row.employeeId);
      return { ...row, invite: row.state === "Sin pedir" && VACATION_PAGE_READY && pin ? vacationInvite(row.name, url, pin, campaign) : null };
    }).sort((a, b) => a.name.localeCompare(b.name, "es"));
  }
  const yearSummary = view === "anio" ? vacationYearSummary({ ...args, year: campaign.year, weeks: rules }) : null;
  const activeIds = new Set(active.map((e) => e.id));
  const gridEmployees = active.map((e) => ({ id: e.id, name: e.name, departmentId: e.defaultDepartmentId }));
  const gridDepartments = departments
    .filter((d) => d.active !== false)
    .map((d) => ({ id: d.id, name: d.name, color: d.color ?? null, secondary: !!d.secondary }));
  const allPeriods = periods.map((p) => ({ id: p.id, employeeId: p.employeeId, start: fromDbDate(p.start), end: fromDbDate(p.end), status: p.status }));
  const conflicts = vacationConflicts({ year: campaign.year, employees: gridEmployees, departments: gridDepartments, periods: allPeriods, campaign, weeks: rules });
  const inConflict = new Set(conflicts.flatMap((c) => c.periodIds));
  const names = Object.fromEntries(active.map((e, i) => [e.id, short[i]!]));
  return (
    <VacationOverview
      key={`${view}:${view === "mes" ? month : view === "calendario" ? calendarMonth : monday}:${persona ?? ""}`}
      view={view}
      month={view === "calendario" ? calendarMonth : month}
      calendarData={calendarData}
      requestRows={requestRows}
      deadline={campaign.deadline}
      monthGrid={monthGrid}
      yearSummary={yearSummary}
      blockedWeeks={rules.filter((r) => r.blocked).map((r) => r.weekStart)}
      initialPerson={active.find((e) => e.id === persona) ?? null}
      year={campaign.year}
      monday={monday}
      prev={weeks[weeks.indexOf(monday) - 1] ?? null}
      next={weeks[weeks.indexOf(monday) + 1] ?? null}
      grid={grid}
      rule={rule}
      ruleRange={ruleRange}
      sent={new Set([...signed, ...submitters, ...periods].filter((s) => activeIds.has(s.employeeId)).map((s) => s.employeeId)).size}
      total={active.length}
      conflicts={conflicts.map((c) => ({ ...c, names: c.employeeIds.map((id) => names[id] ?? "—") }))}
      conflictPeriodIds={[...inConflict]}
      unread={{
        messages: Object.fromEntries(unreadRows.filter((r) => r.kind === "TEXT").map((r) => [r.employeeId, r._count._all])),
        submits: unreadRows
          .filter((r) => r.kind !== "TEXT")
          .reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.employeeId]: (acc[r.employeeId] ?? 0) + r._count._all }), {}),
      }}
      cleanSentIds={allPeriods.filter((p) => p.status === "SENT" && activeIds.has(p.employeeId) && !inConflict.has(p.id)).map((p) => p.id)}
      okCount={allPeriods.filter((p) => p.status === "OK" && activeIds.has(p.employeeId)).length}
      toSign={active.filter((e) => {
        const last = lastSigned.find((x) => x.employeeId === e.id);
        return needsSignature(allPeriods.filter((p) => p.employeeId === e.id), last ? parseSignedRanges(last.periods) : null);
      }).length}
      cancelRequests={allPeriods.filter((p) => p.status === "CANCEL" && activeIds.has(p.employeeId)).length}
    />
  );
}
