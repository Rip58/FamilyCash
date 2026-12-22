"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/components/ui/cn";
import { Icon, type IconName } from "@/components/ui/icons";

export type VacationView = "semana" | "mes" | "anio" | "calendario" | "quien";

const options: { view: VacationView; icon: IconName; title: string; short: string; description: string }[] = [
  { view: "semana", icon: "calendarWeek", title: "Semana", short: "Semana", description: "Una semana, día a día" },
  { view: "mes", icon: "calendarGrid", title: "Mes", short: "Mes", description: "Todo el mes por personas" },
  { view: "anio", icon: "tableRows", title: "Año por semanas", short: "Año", description: "Tabla con los máximos" },
  { view: "calendario", icon: "calendar", title: "Calendario del año", short: "Calendario", description: "Los meses como un calendario" },
  { view: "quien", icon: "users", title: "Quién ha pedido", short: "Quién ha pedido", description: "Para reclamar a quien falta" },
];

export function ViewPicker({ view, monday, year, month }: { view: VacationView; monday: string; year: number; month: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const current = options.find((option) => option.view === view)!;
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const monthParam = `${year}-${String(month + 1).padStart(2, "0")}`;
  const url = (v: string) => v === "semana" ? `/semana/vacaciones?semana=${monday}`
    : v === "mes" ? `/semana/vacaciones?vista=mes&mes=${monthParam}`
      : v === "calendario" ? `/semana/vacaciones?vista=calendario&desde=${monthParam}`
        : `/semana/vacaciones?vista=${v}`;
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label="Elegir vista de vacaciones"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="press flex h-11 items-center gap-2 rounded-full bg-surface px-3.5 text-[16px] font-semibold shadow-sm"
      >
        <Icon name={current.icon} className="h-[18px] w-[18px] text-accent" />
        {current.short}
        <Icon name="chevron" className={cn("h-3.5 w-3.5 text-muted", open ? "-rotate-90" : "rotate-90")} />
      </button>
      {open && (
        <div role="menu" className="menu-pop absolute left-0 top-[calc(100%+6px)] z-40 w-[min(300px,calc(100vw-32px))] origin-top-left rounded-card bg-surface p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.18)] ring-1 ring-line">
          {options.map((option, index) => (
            <div key={option.view}>
              {index === 3 && <div className="mx-2.5 my-1 h-px bg-line" />}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={view === option.view}
                onClick={() => { setOpen(false); router.push(url(option.view)); }}
                className={cn("flex min-h-[52px] w-full items-center gap-3 rounded-control px-2.5 py-2 text-left", view === option.view && "bg-accent/10")}
              >
                <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[9px] bg-accent/12 text-accent">
                  <Icon name={option.icon} className="h-[19px] w-[19px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold">{option.title}</span>
                  <span className="block text-[13px] text-muted">{option.description}</span>
                </span>
                {view === option.view && <Icon name="check" className="h-5 w-5 text-accent" />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
