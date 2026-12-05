"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getVacationNews } from "@/app/actions/vacations";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Icon } from "@/components/ui/icons";
import { shouldOpenNews } from "@/lib/vacations";
import { claimAutoSheet, releaseAutoSheet } from "@/lib/auto-sheet";
import { isAppScrollLocked } from "@/lib/viewport-fix";

type News = Awaited<ReturnType<typeof getVacationNews>>;
const Context = createContext<{ news: News | null; refresh: () => void }>({ news: null, refresh: () => {} });
export const useVacationNews = () => useContext(Context);

export function VacationNewsProvider({ children }: { children: React.ReactNode }) {
  const [news, setNews] = useState<News | null>(null);
  const request = useRef(0);
  const previous = useRef<string | null>(null);
  const path = usePathname();
  const router = useRouter();
  const refresh = useCallback(() => {
    const id = ++request.current;
    void getVacationNews()
      .then((result) => {
        if (id !== request.current) return;
        const ids = [...result.ids].sort().join(",");
        if (previous.current !== null && previous.current !== ids && path.startsWith("/semana/vacaciones")) router.refresh();
        previous.current = ids;
        setNews(result);
      })
      .catch(() => {});
  }, [path, router]);

  useEffect(() => {
    const counter = request;
    refresh();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(visible, 300000);
    return () => {
      ++counter.current;
      document.removeEventListener("visibilitychange", visible);
      clearInterval(timer);
    };
  }, [refresh]);

  return <Context.Provider value={{ news, refresh }}>{children}</Context.Provider>;
}

const KEY = "vacaciones:avisosCerrados";

export function VacationAlert() {
  const { news } = useVacationNews();
  const path = usePathname();
  const router = useRouter();
  const [closed, setClosed] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- recuperar avisos cerrados del almacenamiento
      if (Array.isArray(saved)) setClosed(saved.filter((x): x is string => typeof x === "string"));
    } catch {
      // Almacenamiento no disponible: se mantiene el estado en memoria.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    const check = () => {
      if (!ready || !news || path.startsWith("/semana/vacaciones") || document.visibilityState !== "visible" || !shouldOpenNews(news.ids, closed)) return;
      if (!isAppScrollLocked() && claimAutoSheet("vacation")) setOpen(true);
    };
    check();
    const timer = window.setInterval(check, 3000);
    return () => clearInterval(timer);
  }, [ready, news, closed, path]);

  useEffect(() => () => releaseAutoSheet("vacation"), []);
  useEffect(() => {
    if (path.startsWith("/semana/vacaciones")) {
      releaseAutoSheet("vacation");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- cerrar la alerta al entrar en vacaciones
      setOpen(false);
      if (news) {
        const ids = news.ids.slice(-2000);
        setClosed(ids);
        try {
          localStorage.setItem(KEY, JSON.stringify(ids));
        } catch {
          // Almacenamiento no disponible: se mantiene el estado en memoria.
        }
      }
    }
  }, [path, news]);

  function dismiss(destination?: string) {
    const ids = (news?.ids ?? []).slice(-2000);
    setClosed(ids);
    try {
      localStorage.setItem(KEY, JSON.stringify(ids));
    } catch {
      // Almacenamiento no disponible: se mantiene el estado en memoria.
    }
    releaseAutoSheet("vacation");
    setOpen(false);
    if (destination) router.push(destination);
  }

  return (
    <BottomSheet open={open && !path.startsWith("/semana/vacaciones")} onClose={() => dismiss()} title="Vacaciones">
      <div className="flex flex-col gap-3">
        {news?.items.map((item) => (
          <button
            key={item.employeeId}
            type="button"
            onClick={() => dismiss(`/semana/vacaciones?persona=${encodeURIComponent(item.employeeId)}`)}
            className="flex min-h-11 items-start gap-3 rounded-control bg-surface-2 p-3 text-left"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning">
              <Icon name="calendar" className="h-[22px] w-[22px]" strokeWidth={2.2} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold">{item.name}</span>
              {item.submits > 0 && <span className="block text-[15px]">Ha enviado sus vacaciones</span>}
              {item.messages > 0 && (
                <span className="block text-[15px] text-muted">
                  Te ha escrito: «{item.lastMessage}»{item.messages > 1 ? ` y ${item.messages - 1} más` : ""}
                </span>
              )}
            </span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => dismiss("/semana/vacaciones")}
          className="min-h-12 rounded-control bg-accent text-[17px] font-semibold text-accent-fg"
        >
          Ver vacaciones
        </button>
        <button type="button" onClick={() => dismiss()} className="min-h-11 rounded-control bg-surface-2">
          Luego
        </button>
      </div>
    </BottomSheet>
  );
}
