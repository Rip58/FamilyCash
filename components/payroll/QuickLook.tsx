"use client";

import { useState } from "react";
import { type MonthStr, formatDayMonth, formatMonth, payPeriodDays } from "@/lib/dates";
import { type PayrollConfig, type PayrollPeriod, configForMonth, formatEuros, formatHours } from "@/lib/payroll";
import { quickPay } from "@/lib/payroll-overview";
import type { PayrollMonth } from "@/lib/payroll-queries";

export function QuickLook({ months, current, config, periods, employeeName }: {
  months: PayrollMonth[]; current: MonthStr; config: PayrollConfig; periods: PayrollPeriod[]; employeeName: string | null;
}) {
  const [month, setMonth] = useState(current);
  const index = months.findIndex((m) => m.month === month);
  const data = months[index];
  if (!employeeName || !data || !data.overview) return null;
  const cfg = configForMonth(config, periods, month);
  const pay = quickPay(cfg, data.auto, data.overview.holidays.length);
  const days = payPeriodDays(month);
  const tail = data.overview.tail;
  return (
    <section aria-label="Orientación de nómina" className="overflow-hidden rounded-card bg-surface">
      <div className="px-4 pb-3 pt-3">
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="Mes anterior" disabled={index >= months.length - 1} onClick={() => setMonth(months[index + 1]!.month)} className="min-h-11 min-w-11 rounded-control text-[24px] text-accent disabled:opacity-30">‹</button>
          <h2 className="text-center text-[17px] font-semibold">{formatMonth(month)}</h2>
          <button type="button" aria-label="Mes siguiente" disabled={index <= 0} onClick={() => setMonth(months[index - 1]!.month)} className="min-h-11 min-w-11 rounded-control text-[24px] text-accent disabled:opacity-30">›</button>
        </div>
        <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Sueldo orientativo</p>
        {cfg.baseMonthlyCents > 0 ? <p className="mt-1 text-right"><span className="block text-[30px] font-bold tabular-nums">{formatEuros(pay.netCents)}</span><span className="text-[12px] text-muted">neto · bruto {formatEuros(pay.grossCents)}</span></p> : <p className="mt-2 text-[14px] text-muted">Pon tu sueldo en Ajustes → Nómina para ver el importe.</p>}
      </div>
      <div className="border-t border-line px-4 py-3 text-[14px]">
        <ul className="space-y-2">
          <li className="flex justify-between gap-2"><span>Sueldo base del mes</span><b className="tabular-nums">{formatEuros(pay.baseCents)}</b></li>
          <li>Fiestas trabajadas: <b>{data.auto.offDaysWorked} × 8 h = {pay.offHours} h</b></li>
          <li>Festivos trabajados: <b>{data.overview.holidays.length} × 8 h = {pay.holidayHours} h</b>
            {data.overview.holidays.length > 0 && <ul className="pl-3 text-[13px] text-muted">{data.overview.holidays.map((h) => <li key={h.date}>{formatDayMonth(h.date)} · {h.name}{h.weeklyOff ? " · también fiesta semanal" : ""}</li>)}</ul>}
          </li>
          <li>Cierre de turno: <b>{formatHours(data.auto.extraMinutes)} h</b></li>
        </ul>
        <p className="mt-3 text-[13px] text-muted">Tarifa media orientativa: {formatEuros(pay.rateCents)}/h.</p>
      </div>
      <div className="border-t border-line px-4 py-3 text-[13px] text-muted">
        <p>Para este cierre cuentan los días del {formatDayMonth(days[0]!)} al domingo {formatDayMonth(days.at(-1)!)}.</p>
        {tail ? <p className="mt-1">Del {formatDayMonth(tail.from)} al {formatDayMonth(tail.to)} quedan {tail.nights} noches y {formatHours(tail.closingMinutes)} h de cierre para {formatMonth(tail.payMonth)}.</p> : <p className="mt-1">No quedan días de este mes para el cierre siguiente.</p>}
        <p className="mt-2 font-semibold text-fg">Es una orientación, no la nómina oficial.</p>
      </div>
    </section>
  );
}
