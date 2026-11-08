"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Icon } from "@/components/ui/icons";
import { cn } from "@/components/ui/cn";
import type { DateStr } from "@/lib/dates";
import { weekHref, weekPickerMonths } from "@/lib/week";
import type { WeekViewMode } from "./types";

/** Cuánto espacio se deja por encima de la semana que se ve al abrir la lista (para ver también las anteriores). */
const SCROLL_MARGIN_PX = 72;

/**
 * Lista de semanas (agrupadas por mes) para saltar de golpe a la que interesa en vez de ir con las flechas. Al
 * abrir, la lista ya está colocada en la semana que se ve; tocar otra navega a ella (la hoja se cierra sola al
 * cambiar de ruta) y tocar la misma solo la cierra.
 */
export function WeekPicker({
  open,
  onClose,
  weekStart,
  today,
  view,
}: {
  open: boolean;
  onClose: () => void;
  weekStart: DateStr;
  today: DateStr;
  view: WeekViewMode;
}) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Ir a una semana">
      <WeekList weekStart={weekStart} today={today} view={view} onPick={onClose} />
    </BottomSheet>
  );
}

function WeekList({
  weekStart,
  today,
  view,
  onPick,
}: {
  weekStart: DateStr;
  today: DateStr;
  view: WeekViewMode;
  onPick: () => void;
}) {
  const months = useMemo(() => weekPickerMonths(weekStart, today), [weekStart, today]);
  const selectedRef = useRef<HTMLAnchorElement>(null);

  // Se monta cuando se abre la hoja: colocar la lista en la semana que se ve (sin animar, antes de pintar).
  useLayoutEffect(() => {
    const row = selectedRef.current;
    const scroller = row?.closest<HTMLElement>(".overflow-y-auto");
    if (!row || !scroller) return;
    const top = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTop = Math.max(0, top - SCROLL_MARGIN_PX);
  }, []);

  return (
    <div className="flex flex-col gap-4 pb-2">
      {months.map((month) => (
        <section key={month.key} aria-label={month.label}>
          <h3 className="px-1 pb-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{month.label}</h3>
          <ul className="overflow-hidden rounded-card bg-surface-2">
            {month.weeks.map((w) => (
              <li key={w.start} className="border-t border-line first:border-t-0">
                <Link
                  ref={w.selected ? selectedRef : undefined}
                  href={weekHref(w.start, view)}
                  prefetch={false}
                  onClick={onPick}
                  aria-current={w.selected ? "true" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-2 px-3 text-[16px] [touch-action:manipulation]",
                    w.selected ? "bg-accent/10 font-semibold text-accent" : "active:bg-line/40",
                  )}
                >
                  <span className="w-[5.75rem] shrink-0 whitespace-nowrap tabular-nums">Semana {w.number}</span>
                  <span className={cn("min-w-0 flex-1 truncate", !w.selected && "text-muted")}>{w.range}</span>
                  {w.current && (
                    <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[12px] font-semibold text-white">
                      Hoy
                    </span>
                  )}
                  {w.selected && <Icon name="check" className="h-5 w-5 shrink-0" />}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
