"use client";

import { useState } from "react";
import { addVacationExtraDays, deleteVacationExtraDays } from "@/app/actions/vacations";
import { Card } from "@/components/ui/Card";
import { ConfirmButton, Field, PrimaryButton, Stepper, inputClass, useRun } from "@/components/settings/kit";
import { formatDayMonth, madridToday } from "@/lib/dates";
import type { VacationExtraDaysEntry } from "@/lib/vacation-queries";

/**
 * Ficha → Datos: días extra que dice RRHH, con historial (fecha del cambio + total que dijo ese día). Se suman a
 * los días laborables fijos de la campaña (`workDays`); el total efectivo se usa en toda la app.
 */
export function VacationExtraDaysCard({
  employeeId,
  year,
  workDays,
  history,
}: {
  employeeId: string;
  year: number;
  workDays: number;
  history: VacationExtraDaysEntry[];
}) {
  const { pending, run } = useRun();
  const [date, setDate] = useState(madridToday());
  const [days, setDays] = useState(0);
  const last = history[0] ?? null;

  return (
    <Card title="Días extra (RRHH)" className="mb-4">
      <p className="text-[15px]">
        {last ? (
          <>
            <b className="text-[18px] tabular-nums">
              {workDays} + {last.days} = {workDays + last.days}
            </b>{" "}
            días laborables
          </>
        ) : (
          <b className="text-[18px] tabular-nums">{workDays} días laborables</b>
        )}
      </p>
      {last && <p className="text-[13px] text-muted">Última vez: {formatDayMonth(last.date)}</p>}

      <div className="mt-3 flex flex-col gap-3 rounded-control border border-line p-3">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Añadir cambio</p>
        <Field label="Fecha que dice RRHH">
          <input
            id={`extra-days-date-${employeeId}`}
            aria-label="Fecha del cambio"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Días pendientes en total" hint="No es lo que se suma: es el total que dice RRHH esa vez.">
          <Stepper label="Días pendientes" value={days} min={0} max={60} onChange={setDays} />
        </Field>
        <PrimaryButton
          type="button"
          disabled={pending || !date}
          onClick={() =>
            run(() => addVacationExtraDays({ employeeId, year, days, date }), {
              msg: "Guardado",
              onDone: () => setDays(0),
            })
          }
        >
          Guardar
        </PrimaryButton>
      </div>

      {history.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2 divide-y divide-line" aria-label="Historial de días extra">
          {history.map((h) => (
            <li key={h.id} className="flex flex-col gap-1.5 pt-2">
              <span className="text-[15px]">
                {formatDayMonth(h.date)} <span className="text-muted">· {h.days} días</span>
              </span>
              <ConfirmButton label="Borrar" disabled={pending} onConfirm={() => run(() => deleteVacationExtraDays({ id: h.id }), { msg: "Borrado" })} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
