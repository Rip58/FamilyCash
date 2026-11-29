// PDF A4: informe y páginas de fotos agrupadas por nota.
import { buildImagePdf, type PdfImagePage } from "./pdf";
import { C, PAD, PAGE_H, W, canvasBlob, font, paintPageFooter, preloadSignatures, renderReportA4, reportPageCount, roundRect, wrap } from "./report-image";
import { photoGrid, photoPageRanges } from "./pdf-pages";
import type { ShareModel } from "./report-share";

/** Una nota con sus fotos ya descargadas. */
export interface PdfPhotoNote {
  /** «Ana · Droguería», «General»… */
  who: string;
  /** «Incidencia», «Nota»… */
  label: string;
  /** «Martes 14 oct · 22:15». */
  when: string;
  text: string;
  /** Incidencia: su texto va en rojo. */
  incident?: boolean;
  photos: (Blob | null)[];
}

/** Resolución de las hojas: 2 × (2160 × 3054 px por hoja) para que se pueda ampliar sin perder nitidez. */
const PDF_SCALE = 2;
/** Calidad JPEG de las hojas del PDF. */
const JPEG_QUALITY = 0.9;
/** Alto mínimo que se deja a la foto en su hoja (px lógicos); si la nota es muy larga, se recorta el texto. */
const MIN_PHOTO_H = 380;
/** Zona del pie de página (número de hoja). */
const FOOT = 64;

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la foto"));
    };
    img.src = url;
  });
}

/** Hoja de hasta seis fotos de una misma nota, con el texto encima. */
async function photoPage(n: PdfPhotoNote, start: number, end: number, label: string): Promise<HTMLCanvasElement> {
  const imgs = await Promise.all(n.photos.slice(start, end).map((blob) => blob ? loadImage(blob).catch(() => null) : Promise.resolve(null)));
  const canvas = document.createElement("canvas"); canvas.width = W * PDF_SCALE; canvas.height = PAGE_H * PDF_SCALE;
  const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Canvas no disponible");
  ctx.scale(PDF_SCALE, PDF_SCALE); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, PAGE_H);
  const inner = W - PAD * 2; let y = PAD;
  font(ctx, 40, 700); ctx.fillStyle = C.fg; ctx.fillText(n.who, PAD, y + 40); y += 52;
  font(ctx, 28, 500); ctx.fillStyle = n.incident ? C.red : C.muted;
  const count = start ? `Fotos ${start + 1}–${end} de ${n.photos.length}` : `${n.photos.length} ${n.photos.length === 1 ? "foto" : "fotos"}`;
  ctx.fillText(`${n.label} · ${n.when} · ${count}`, PAD, y + 30); y += 56;
  font(ctx, 34, n.incident ? 600 : 400);
  let lines = n.text.split(/\n/).flatMap((p) => p.trim() ? wrap(ctx, p, inner - 64) : [""]);
  const max = Math.max(1, Math.min(start ? 3 : Infinity, Math.floor((PAGE_H - y - PAD - FOOT - MIN_PHOTO_H - 20 - 48) / 46)));
  if (lines.length > max) { lines = lines.slice(0, max); lines[max - 1] = `${lines[max - 1]}…`; }
  const boxH = 48 + lines.length * 46;
  ctx.fillStyle = n.incident ? C.redBg : C.card; roundRect(ctx, PAD, y, inner, boxH, 24); ctx.fill();
  ctx.fillStyle = n.incident ? C.red : C.fg; lines.forEach((line, i) => ctx.fillText(line, PAD + 32, y + 58 + i * 46)); y += boxH + 16;
  const available = PAGE_H - FOOT - PAD - y;
  const grid = photoGrid(imgs.map((img) => img ? { width: img.naturalWidth, height: img.naturalHeight } : { width: 4, height: 3 }), inner, available);
  imgs.forEach((img, i) => {
    const row = Math.floor(i / grid.cols), col = i % grid.cols, inRow = Math.min(grid.cols, imgs.length - row * grid.cols);
    const rowX = PAD + (inner - (inRow * grid.cellW + (inRow - 1) * 16)) / 2;
    const ratio = img ? img.naturalWidth / img.naturalHeight : 4 / 3;
    const w = Math.min(grid.cellW, grid.cellH * ratio), h = w / ratio;
    const x = rowX + col * (grid.cellW + 16) + (grid.cellW - w) / 2, top = y + row * (grid.cellH + 16);
    ctx.save(); roundRect(ctx, x, top, w, h, 20); ctx.clip();
    if (img) ctx.drawImage(img, x, top, w, h);
    else { ctx.fillStyle = C.line; ctx.fillRect(x, top, w, h); font(ctx, 25, 600); ctx.fillStyle = C.muted; const t = "Foto no disponible"; ctx.fillText(t, x + (w - ctx.measureText(t).width) / 2, top + h / 2); }
    ctx.restore();
  });
  paintPageFooter(ctx, label); return canvas;
}

/** Una página ya pintada (JPEG), para la vista previa y para montar el PDF. */
export interface ReportPage {
  jpeg: Blob;
  width: number;
  height: number;
}

async function toPage(canvas: HTMLCanvasElement): Promise<ReportPage> {
  return { jpeg: await canvasBlob(canvas, "image/jpeg", JPEG_QUALITY), width: canvas.width, height: canvas.height };
}

/**
 * Hojas A4 del PDF: el informe (las que hagan falta) + páginas por nota, con el texto encima de sus fotos (en el
 * orden de las notas). Todas numeradas «Página n de N».
 */
export async function renderReportPages(m: ShareModel, notes: PdfPhotoNote[]): Promise<ReportPage[]> {
  await preloadSignatures(m);
  const photoCount = notes.reduce((n, x) => n + photoPageRanges(x.photos.length).length, 0);
  const total = reportPageCount(m) + photoCount;
  const pages: ReportPage[] = [];
  for (const c of renderReportA4(m, PDF_SCALE, total)) pages.push(await toPage(c));
  let n = pages.length;
  for (const note of notes) {
    for (const [start, end] of photoPageRanges(note.photos.length)) {
      n++;
      pages.push(await toPage(await photoPage(note, start, end, `${m.title} · Página ${n} de ${total}`)));
    }
  }
  return pages;
}

export async function pagesToPdf(pages: ReportPage[], title: string): Promise<Blob> {
  const list: PdfImagePage[] = await Promise.all(
    pages.map(async (p) => ({ jpeg: new Uint8Array(await p.jpeg.arrayBuffer()), width: p.width, height: p.height })),
  );
  return new Blob([buildImagePdf(list, title) as BlobPart], { type: "application/pdf" });
}

/** PDF en hojas A4: informe + páginas por nota, con el texto encima de sus fotos (en el orden de las notas). */
export async function renderReportPdf(m: ShareModel, notes: PdfPhotoNote[], title: string): Promise<Blob> {
  return pagesToPdf(await renderReportPages(m, notes), title);
}
