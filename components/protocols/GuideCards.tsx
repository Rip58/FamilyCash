"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { notify } from "@/components/ui/toast";
import type { Guide } from "@/lib/guides";
import { sharePdf } from "@/lib/share-file";

function GuideCard({ guide }: { guide: Guide }) {
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(guide.file, { signal: controller.signal })
      .then((response) => {
        if (!response.ok || response.redirected || !response.headers.get("content-type")?.includes("application/pdf")) {
          throw new Error("PDF no disponible");
        }
        return response.blob();
      })
      .then((blob) => setPdf(blob))
      .catch(() => {
        if (controller.signal.aborted) return;
        setFailed(true);
        notify("No se pudo preparar la guía en PDF.", "error");
      });
    return () => controller.abort();
  }, [guide.file, attempt]);

  return (
    <article className="rounded-card bg-surface p-4">
      <div className="flex items-start gap-3">
        <Icon name="note" className="mt-0.5 h-6 w-6 shrink-0 text-accent" />
        <div>
          <h3 className="text-[17px] font-semibold">{guide.title}</h3>
          <p className="mt-1 text-[14px] text-muted">{guide.description}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!pdf && !failed}
          onClick={() => {
            if (pdf) {
              void sharePdf(pdf, guide.fileName);
            } else {
              setFailed(false);
              setAttempt((value) => value + 1);
            }
          }}
          className="min-h-11 rounded-control bg-accent px-4 text-[15px] font-semibold text-accent-fg disabled:opacity-50"
        >
          {pdf ? "Compartir" : failed ? "Reintentar" : "Preparando…"}
        </button>
        <a
          href={guide.file}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center rounded-control bg-surface-2 px-4 text-[15px] font-semibold"
        >
          Ver
        </a>
        {guide.a4File && (
          <a
            href={guide.a4File}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center px-2 text-[14px] font-medium text-accent"
          >
            Versión A4
          </a>
        )}
      </div>
    </article>
  );
}

export function GuideCards({ guides }: { guides: Guide[] }) {
  if (guides.length === 0) return null;
  return (
    <section className="mt-4" aria-label="Guías para el personal">
      <h2 className="px-1 pb-1.5 text-[13px] font-semibold uppercase tracking-wide text-muted">
        Guías para el personal
      </h2>
      <div className="space-y-3">
        {guides.map((guide) => (
          <GuideCard key={guide.id} guide={guide} />
        ))}
      </div>
    </section>
  );
}
