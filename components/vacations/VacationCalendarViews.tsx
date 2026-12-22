"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { MONTH_SHORT, WEEKDAY_LETTERS, formatDayLong, madridToday, weekdayIndex, weekStart } from "@/lib/dates";
import { VACATION_LOAD_COLORS, VACATION_STATUS_LABEL, loadLevel, monthDays, type vacationGrid, type vacationYearSummary } from "@/lib/vacations";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { STATUS_STYLE } from "./statusStyle";
import { appScroller } from "@/lib/viewport-fix";

type Grid = ReturnType<typeof vacationGrid>;
type Summary = ReturnType<typeof vacationYearSummary>;
type Unread = { messages: Record<string, number>; submits: Record<string, number> };

export function MonthGrid({
  grid,
  blockedWeeks,
  unread,
  onPerson,
}: {
  grid: Grid;
  blockedWeeks: string[];
  unread: Unread;
  onPerson: (id: string, name: string) => void;
}) {
  const cols = { gridTemplateColumns: `minmax(84px, 96px) repeat(${grid.days.length}, minmax(0, 1fr))` };
  return (
    <div className="-mx-2 min-w-0">
      <div style={cols} className="sticky top-[env(safe-area-inset-top)] z-10 grid h-8 items-end border-b border-line bg-bg pb-1">
        <span className="pl-2 text-[11px] text-muted">Persona</span>
        {grid.days.map((d) => (
          <span key={d} className="relative h-6">
            {weekdayIndex(d) === 0 && (
              <Link
                href={`/semana/vacaciones?semana=${d}`}
                className="absolute left-0 top-0 z-[1] flex h-6 min-w-6 items-center text-[11px] font-semibold text-accent"
                aria-label={`Ver semana del ${d}`}
              >
                {Number(d.slice(8))}
              </Link>
            )}
          </span>
        ))}
      </div>
      <div className="space-y-3 pt-2">
        {grid.groups.map((g) => {
          const limits = g.maxByDay.filter((n): n is number => n !== null);
          const min = Math.min(...limits);
          const max = Math.max(...limits);
          return (
            <section key={g.id} className="overflow-hidden rounded-card bg-surface" aria-label={g.name}>
              <h3
                className="flex min-h-9 items-center justify-between px-3 text-[15px] font-bold text-white"
                style={{ backgroundColor: g.color ?? "#64748b" }}
              >
                <span className="truncate">{g.name}</span>
                <span className="shrink-0 text-[12px]">
                  {!limits.length ? "no cuenta" : `máx. ${min}${min !== max ? `–${max}` : ""}`}
                </span>
              </h3>
              {g.rows.map((r) => (
                <button
                  key={r.employeeId}
                  type="button"
                  onClick={() => onPerson(r.employeeId, r.name)}
                  style={cols}
                  className="grid min-h-11 w-full items-center border-b border-line text-left"
                  aria-label={`${r.name}: ver sus vacaciones${unread.messages[r.employeeId] ? ", te ha escrito" : ""}${unread.submits[r.employeeId] ? ", ha enviado vacaciones" : ""}`}
                >
                  <span className="flex min-w-0 items-center gap-1 pl-2 text-[12px]">
                    <span className="truncate">{r.alias ?? r.name}</span>
                    {!!unread.submits[r.employeeId] && <span className="h-2 w-2 shrink-0 rounded-full bg-warning" />}
                    {!!unread.messages[r.employeeId] && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" />}
                  </span>
                  {grid.days.map((d, i) => {
                    const c = r.cells[i];
                    const id = r.periodIds[i];
                    const status = r.statuses[i];
                    const first = id !== r.periodIds[i - 1];
                    const last = id !== r.periodIds[i + 1];
                    return (
                      <span
                        key={d}
                        className={cn(
                          "flex h-full items-center",
                          weekdayIndex(d) >= 5 && "bg-surface-2",
                          blockedWeeks.includes(weekStart(d)) && "vac-blocked",
                        )}
                      >
                        {c && (
                          <span
                            className={cn(
                              "h-[22px] w-full",
                              first && "rounded-l-md",
                              last && "rounded-r-md",
                              status === "CANCEL" && "border-y border-dashed border-red-600",
                              status === "CANCEL" && first && "border-l",
                              status === "CANCEL" && last && "border-r",
                            )}
                            style={{
                              backgroundColor: status === "CANCEL" ? "transparent" : c === "work" ? "#3b82f6" : "#bfdbfe",
                              backgroundImage: status === "SENT" || status === "REVIEW"
                                ? "repeating-linear-gradient(135deg, transparent 0 3px, rgba(255,255,255,.8) 3px 5px)"
                                : undefined,
                            }}
                          />
                        )}
                      </span>
                    );
                  })}
                </button>
              ))}
              <div style={cols} className="grid items-center">
                <span className="py-1 pl-2 text-[10px] text-muted">De vacaciones</span>
                {g.counts.map((count, i) => (
                  <span
                    key={grid.days[i]}
                    className={cn("h-1.5", g.over[i] ? "bg-red-600" : count > 0 && count === g.maxByDay[i] ? "bg-amber-400" : "")}
                    aria-label={`${grid.days[i]}: ${count} de vacaciones${g.over[i] ? ", pasa del máximo" : ""}`}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <p className="px-2 pt-3 text-[12px] text-muted">
        Azul = descuenta · azul claro = su fiesta · rayas = pendiente · contorno rojo = quiere quitar · tramado =
        bloqueada · rojo = pasa del máximo. Punto azul = te ha escrito · naranja = ha enviado vacaciones.
      </p>
    </div>
  );
}

export function YearTable({ summary, year }: { summary: Summary; year: number }) {
  const current = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = current.current;
    if (!el) return;
    const scroller = appScroller();
    scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }, []);
  const today = madridToday();
  const currentMonth = Number(today.slice(0, 4)) === year ? Number(today.slice(5, 7)) - 1 : -1;
  const cols = `minmax(112px, 1fr) repeat(${summary.departments.length}, 40px) 40px`;
  return (
    <div className="max-w-full overflow-x-auto overscroll-x-contain rounded-card bg-surface">
      <div style={{ minWidth: `${112 + summary.departments.length * 40 + 40}px` }}>
        <div
          style={{ gridTemplateColumns: cols }}
          className="grid items-center border-b border-line text-center text-[11px] font-semibold text-muted"
        >
          <span className="sticky left-0 z-10 bg-surface p-2 text-left">Semana</span>
          {summary.departments.map((d) => (
            <span key={d.id} title={d.name} className="flex min-w-0 flex-col items-center overflow-hidden py-1">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: d.color ?? "#64748b" }} />
              <span className="max-w-full overflow-hidden text-[10px] leading-3">{d.short}</span>
            </span>
          ))}
          <span>Pers.</span>
        </div>
        {MONTH_SHORT.map((month, i) => (
          <div key={month} ref={i === currentMonth ? current : undefined}>
            <div className="sticky top-[env(safe-area-inset-top)] z-20 bg-surface-2 px-3 py-1 text-[13px] font-semibold capitalize">
              {month}
            </div>
            {summary.rows.filter((r) => r.monthIndex === i).map((r) => (
              <Link
                key={r.monday}
                href={`/semana/vacaciones?semana=${r.monday}`}
                prefetch={false}
                style={{ gridTemplateColumns: cols }}
                className={cn("grid min-h-11 items-center border-b border-line text-center", r.blocked && "vac-blocked")}
              >
                <span className={cn("sticky left-0 z-10 bg-surface px-2 py-1 text-left text-[12px]", r.blocked && "vac-blocked")}>
                  <span className="block text-[11px] leading-3 text-muted">S{r.week}</span>
                  <span className="whitespace-nowrap">{r.label}</span>
                  {r.blocked && <span className="block text-[10px] text-danger">Bloqueada{r.reason ? ` · ${r.reason}` : ""}</span>}
                </span>
                {r.cells.map((c, j) => (
                  <span
                    key={summary.departments[j]!.id}
                    className={cn(
                      "mx-auto flex h-9 w-8 items-center justify-center rounded text-[12px] font-semibold",
                      c.level === "ok" && "bg-blue-100 text-blue-800",
                      c.level === "full" && "bg-amber-200 text-amber-900",
                      c.level === "over" && "bg-red-600 text-white",
                    )}
                    aria-label={`${summary.departments[j]!.name}: ${c.peak} de ${c.max === null ? "sin máximo" : `máx. ${c.max}`}${c.level === "over" ? ", pasa del máximo" : ""}`}
                  >
                    {c.peak || ""}
                  </span>
                ))}
                <span className="text-[12px] text-muted">{r.people || ""}</span>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export interface CalendarDay {
  date: string;
  people: { employeeId: string; name: string; color: string; kind: "work" | "fiesta"; status: string; periodId: string | null }[];
  over: { id: string; name: string; count: number; max: number }[];
}

export function YearCalendar({ year, month, days, blockedWeeks, onPerson }: {
  year: number;
  month: number;
  days: CalendarDay[];
  blockedWeeks: string[];
  onPerson: (id: string, name: string) => void;
}) {
  const [selected, setSelected] = useState<CalendarDay | null>(null);
  const today = madridToday();
  const byDate = new Map(days.map((day) => [day.date, day]));
  return (
    <>
      {[month, month + 1].map((monthIndex) => {
        const dates = monthDays(year, monthIndex);
        const offset = weekdayIndex(dates[0]!);
        const busy = dates.filter((date) => (byDate.get(date)?.people.length ?? 0) > 0).length;
        const name = new Intl.DateTimeFormat("es", { month: "long", timeZone: "UTC" })
          .format(new Date(Date.UTC(year, monthIndex, 1)));
        return (
          <section key={monthIndex} className="mb-2 rounded-card bg-surface px-2 pb-1.5 pt-2" aria-label={name}>
            <div className="flex items-baseline justify-between px-1 pb-1">
              <h3 className="text-[17px] font-bold capitalize">{name}</h3>
              <span className="text-[12px] text-muted">{busy} días con alguien fuera</span>
            </div>
            <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-muted" aria-hidden="true">
              {WEEKDAY_LETTERS.map((letter, i) => <span key={i} className="pb-0.5">{letter}</span>)}
            </div>
            <div className="grid grid-cols-7">
              {Array.from({ length: offset }, (_, i) => <span key={`empty-${i}`} aria-hidden="true" />)}
              {dates.map((date, index) => {
                const day = byDate.get(date)!;
                const count = day.people.length;
                const weekday = weekdayIndex(date);
                const previous = weekday > 0 && index > 0 && (byDate.get(dates[index - 1]!)?.people.length ?? 0) > 0;
                const next = weekday < 6 && index < dates.length - 1 && (byDate.get(dates[index + 1]!)?.people.length ?? 0) > 0;
                const level = loadLevel(count);
                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => { if (count) setSelected(day); }}
                    aria-label={`${formatDayLong(date)}: ${count} ${count === 1 ? "persona fuera" : "personas fuera"}${blockedWeeks.includes(weekStart(date)) ? ", semana bloqueada" : ""}`}
                    className={cn(
                      "relative flex h-10 flex-col items-center pt-[3px] text-[15px]",
                      weekday >= 5 && "text-muted",
                      blockedWeeks.includes(weekStart(date)) && "vac-blocked rounded-md",
                    )}
                  >
                    <span className={cn("h-[22px] min-w-6 leading-[22px]", date === today && "rounded-full bg-accent font-bold text-accent-fg")}>
                      {Number(date.slice(8))}
                    </span>
                    {count > 1 && <span className="absolute right-[3px] top-0.5 text-[9px] font-bold text-[#7c2d12]">{count}</span>}
                    {level > 0 && (
                      <span
                        className={cn(
                          "absolute bottom-[5px] h-2",
                          previous ? "left-0" : "left-[3px] rounded-l-full",
                          next ? "right-0" : "right-[3px] rounded-r-full",
                        )}
                        style={{ backgroundColor: VACATION_LOAD_COLORS[level - 1] }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      <div className="flex flex-wrap gap-x-3 gap-y-1.5 px-1 pt-0.5 text-[12px] text-muted">
        {VACATION_LOAD_COLORS.map((color, i) => (
          <span key={color}>
            <i className="mr-1 inline-block h-2 w-[18px] rounded-full align-middle" style={{ backgroundColor: color }} />
            {i === 0 ? "1 persona" : i === 1 ? "2" : "3 o más"}
          </span>
        ))}
        <span><i className="vac-blocked mr-1 inline-block h-3 w-[18px] rounded-sm align-middle" />Bloqueada</span>
      </div>
      <BottomSheet
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `${formatDayLong(selected.date)} · ${selected.people.length} fuera` : "Día"}
        className="!inset-auto !bottom-0 !h-[min(65dvh,600px)] rounded-t-card !pt-0"
      >
        {selected?.over.map((group) => (
          <p key={group.id} className="mb-2 rounded-control bg-red-100 px-3 py-2 text-[14px] font-semibold text-red-700">
            {group.name} pasa del máximo ({group.count} de máx. {group.max})
          </p>
        ))}
        <ul>
          {selected?.people.map((person) => (
            <li key={person.employeeId} className="border-b border-line">
              <button
                type="button"
                onClick={() => { setSelected(null); onPerson(person.employeeId, person.name); }}
                className="flex min-h-12 w-full items-center gap-2.5 text-left"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: person.color }} />
                <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">{person.name}</span>
                {person.kind === "fiesta" && <span className="text-[13px] text-muted">su fiesta</span>}
                <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-[12px] font-semibold", STATUS_STYLE[person.status])}>
                  {VACATION_STATUS_LABEL[person.status] ?? person.status}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <Link
            href={`/semana/vacaciones?semana=${weekStart(selected.date)}`}
            className="mt-4 flex min-h-11 items-center justify-center rounded-control bg-accent text-[15px] font-semibold text-accent-fg"
          >
            Ver esta semana
          </Link>
        )}
      </BottomSheet>
    </>
  );
}
