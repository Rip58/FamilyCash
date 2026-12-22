"use client";

import { useState } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icons";
import { formatDayMonth } from "@/lib/dates";
import type { vacationRequestRows, VacationRequestState } from "@/lib/vacations";

export type RequestRow = ReturnType<typeof vacationRequestRows>[number] & { invite: string | null };
type Filter = "sin" | "pendientes" | "firma" | "todos";
type Unread = { messages: Record<string, number>; submits: Record<string, number> };

const STATE_STYLE: Record<VacationRequestState, string> = {
  "Sin pedir": "bg-surface-2 text-muted",
  "Pendiente": "bg-warning/15 text-[#b45309]",
  "A revisar": "bg-warning/15 text-[#b45309]",
  "Falta firmar": "bg-accent/12 text-accent",
  "Firmada": "bg-success/15 text-[#15803d]",
};

export function RequestsView({ rows, deadline, unread, onPerson }: {
  rows: RequestRow[];
  deadline: string;
  unread: Unread;
  onPerson: (id: string, name: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>(() => rows.some((row) => row.state === "Sin pedir") ? "sin" : "todos");
  const missing = rows.filter((row) => row.state === "Sin pedir").length;
  const pending = rows.filter((row) => row.state === "Pendiente" || row.state === "A revisar").length;
  const unsigned = rows.filter((row) => row.state === "Falta firmar").length;
  const signed = rows.filter((row) => row.state === "Firmada").length;
  const total = rows.length;
  const filters: { value: Filter; label: string; count?: number }[] = [
    { value: "sin", label: "Sin pedir", count: missing },
    { value: "pendientes", label: "Pendientes", count: pending },
    { value: "firma", label: "Sin firmar", count: unsigned },
    { value: "todos", label: "Todos" },
  ];
  const shown = rows.filter((row) => filter === "todos"
    || (filter === "sin" && row.state === "Sin pedir")
    || (filter === "pendientes" && (row.state === "Pendiente" || row.state === "A revisar"))
    || (filter === "firma" && row.state === "Falta firmar"));
  const groups = [
    { title: "Sin pedir", rows: shown.filter((row) => row.state === "Sin pedir") },
    { title: "Han pedido", rows: shown.filter((row) => row.state !== "Sin pedir") },
  ];
  const bars = [
    { label: "firmadas", count: signed, color: "#16a34a" },
    { label: "sin firmar", count: unsigned, color: "var(--accent)" },
    { label: "pendientes", count: pending, color: "#f59e0b" },
    { label: "sin pedir", count: missing, color: "#d1d5db" },
  ];
  return (
    <div className="pt-1">
      <section className="rounded-card bg-surface px-3.5 py-3" aria-label="Resumen de solicitudes">
        <p className="text-[28px] font-extrabold leading-tight tabular-nums">
          {total - missing} <span className="text-[15px] font-medium text-muted">de {total} han pedido</span>
        </p>
        <div className="my-2 flex h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
          {bars.map((bar) => (
            <span key={bar.label} style={{ width: `${total ? bar.count / total * 100 : 0}%`, backgroundColor: bar.color }} />
          ))}
        </div>
        <p className="text-[13px] text-muted">
          {signed} firmadas · {unsigned} aprobadas sin firmar · {pending} pendientes ·{" "}
          <b className="text-danger">{missing} sin pedir</b> · plazo {formatDayMonth(deadline)}
        </p>
      </section>
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 py-2" aria-label="Filtrar solicitudes">
        {filters.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={filter === item.value}
            onClick={() => setFilter(item.value)}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[14px]",
              filter === item.value ? "bg-fg text-bg" : "bg-surface text-fg",
            )}
          >
            {item.label}{item.count !== undefined && <b>{item.count}</b>}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="px-1 py-3 text-[14px] text-muted">No hay personas en este filtro.</p>}
      {groups.filter((group) => group.rows.length > 0).map((group) => (
        <section key={group.title} className="mb-2">
          <h2 className="px-1 pb-1 pt-1.5 text-[13px] font-semibold uppercase tracking-wide text-muted">
            {group.title} · {group.rows.length}
          </h2>
          <ul className="overflow-hidden rounded-card bg-surface">
            {group.rows.map((row) => (
              <li key={row.employeeId} className="flex items-center border-b border-line px-3 last:border-b-0">
                <button
                  type="button"
                  onClick={() => onPerson(row.employeeId, row.name)}
                  className="flex min-h-[52px] min-w-0 flex-1 items-center gap-2.5 py-1.5 text-left"
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1">
                      <span className="truncate text-[15.5px] font-semibold">{row.name}</span>
                      {!!unread.submits[row.employeeId] && <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-label="Ha enviado vacaciones" />}
                      {!!unread.messages[row.employeeId] && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Te ha escrito" />}
                    </span>
                    <span className="block truncate text-[12.5px] text-muted">
                      {row.departmentName}{row.state === "Sin pedir" && ` · ${row.counted} de ${row.workDays}`}
                    </span>
                  </span>
                  {row.state !== "Sin pedir" && (
                    <span className="flex shrink-0 flex-col items-end gap-0.5 text-[14px] tabular-nums">
                      <span className="whitespace-nowrap"><b className="text-[16px]">{row.counted}</b> de {row.workDays}</span>
                      <span className={cn("rounded-md px-2 py-0.5 text-[11.5px] font-bold", STATE_STYLE[row.state])}>
                        {row.state}
                      </span>
                    </span>
                  )}
                </button>
                {row.state === "Sin pedir" && row.invite && (
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(row.invite)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Enviar invitación por WhatsApp a ${row.name}`}
                    className="ml-2 flex h-11 w-11 shrink-0 items-center justify-center"
                  >
                    <span className="flex h-9 w-11 items-center justify-center rounded-control bg-[#e7f8ee] text-[#16a34a]">
                      <Icon name="whatsapp" className="h-5 w-5" />
                    </span>
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
