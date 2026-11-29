// Imagen PNG del informe (canvas, solo cliente). Mismo contenido y orden que el texto: trabajan por pasillos → fiesta → vacaciones → bajas → faltan (en rojo) → … → tabla de pasillos.
import { AGREEMENT_LABEL } from "./notes";
import { type PageBreaks, chooseFirstPageScale, splitAfterFirstPage } from "./pdf-pages";
import type { ShareModel } from "./report-share";

export const W = 1080;
export const PAD = 48;
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
export const C = {
  bg: "#f2f2f7",
  card: "#ffffff",
  fg: "#1c1c1e",
  muted: "#6e6e73",
  line: "#e5e5ea",
  green: "#248a3d",
  greenBg: "#e3f5e7",
  blue: "#0a84ff",
  blueBg: "#e5f1ff",
  red: "#d70015",
  redBg: "#ffe5e7",
  teal: "#0b7a83",
  tealBg: "#dcf3f4",
  purple: "#8944ab",
  purpleBg: "#f4e8fa",
  amber: "#b25000",
  amberBg: "#fff1dc",
  violet: "#9333ea",
  violetBg: "#f3e8ff",
};

// Firmas de las notificaciones ya decodificadas (el pintado es síncrono): se cargan con `preloadSignatures`.
const signatureImages = new Map<string, HTMLImageElement>();

/** Decodifica las firmas del informe antes de pintarlo. */
export async function preloadSignatures(m: ShareModel): Promise<void> {
  await Promise.all(
    m.notifications.flatMap((n) =>
      n.signature && !signatureImages.has(n.signature)
        ? [
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                signatureImages.set(n.signature!, img);
                resolve();
              };
              img.onerror = () => resolve();
              img.src = n.signature!;
            }),
          ]
        : [],
    ),
  );
}

export type Ctx = CanvasRenderingContext2D;

export function font(ctx: Ctx, size: number, weight = 400) {
  ctx.font = `${weight} ${size}px ${FONT}`;
}

/** Parte un texto en líneas que caben en `max` px. */
export function wrap(ctx: Ctx, text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= max || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Dibuja el informe. Con `draw` = false solo mide (devuelve la altura total).
 * Se llama dos veces: una para medir y otra sobre el canvas del tamaño justo.
 */
function paint(ctx: Ctx, m: ShareModel, draw: boolean, breaks?: PageBreaks, noHeader = false): number {
  let y = noHeader ? 0 : PAD;
  const inner = W - PAD * 2;

  const text = (s: string, x: number, size: number, weight: number, color: string, maxW = inner) => {
    font(ctx, size, weight);
    const lines = wrap(ctx, s, maxW);
    for (const l of lines) {
      if (draw) {
        ctx.fillStyle = color;
        ctx.fillText(l, x, y + size);
      }
      y += Math.round(size * 1.3);
    }
  };

  /**
   * Línea compacta: [cuadrado de color] + **etiqueta** y a continuación el texto (nombres separados por comas),
   * que sigue en las líneas de abajo si no cabe.
   */
  const inline = (label: string, rest: string, swatch: string | null, color = C.fg) => {
    const size = 28;
    const lh = Math.round(size * 1.35);
    let x0 = PAD + 28;
    if (swatch) {
      if (draw) {
        ctx.fillStyle = swatch;
        roundRect(ctx, x0, y + 6, 26, 26, 7);
        ctx.fill();
      }
      x0 += 40;
    }
    const maxX = W - PAD - 28;
    font(ctx, size, 700);
    if (draw) {
      ctx.fillStyle = C.fg;
      ctx.fillText(label, x0, y + size);
    }
    let x = x0 + ctx.measureText(label).width + 12;
    font(ctx, size, 400);
    const space = ctx.measureText(" ").width;
    for (const word of rest.split(/ +/).filter(Boolean)) {
      const w = ctx.measureText(word).width;
      if (x + w > maxX && x > x0) {
        x = x0;
        y += lh;
      }
      if (draw) {
        ctx.fillStyle = color;
        ctx.fillText(word, x, y + size);
      }
      x += w + space;
    }
    y += lh + 8;
  };

  /** Tarjeta con cabecera de color; `body` dibuja dentro y avanza `y`. */
  const card = (title: string, color: string, bg: string, body: () => void) => {
    const top = y;
    breaks?.major.push(top);
    // Primero se mide el contenido, luego se pinta el fondo y se vuelve a pintar encima.
    const run = (d: boolean) => {
      const saved = draw;
      draw = d;
      y = top;
      // cabecera
      if (draw) {
        ctx.fillStyle = bg;
        roundRect(ctx, PAD, y, inner, 72, 24);
        ctx.fill();
        ctx.fillRect(PAD, y + 40, inner, 32);
      }
      y += 18;
      const x0 = PAD + 28;
      if (draw) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x0 + 10, y + 18, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      font(ctx, 30, 700);
      if (draw) {
        ctx.fillStyle = color;
        ctx.fillText(title, x0 + 32, y + 29);
      }
      y += 54 + 16;
      body();
      y += 12;
      draw = saved;
      return y;
    };
    const bottom = run(false);
    if (draw) {
      ctx.fillStyle = C.card;
      roundRect(ctx, PAD, top, inner, bottom - top, 24);
      ctx.fill();
      run(true);
    }
    y = bottom + 24;
  };

  /** Viñeta en (x, y) con ancho `w`; devuelve el alto sin mover `y`. */
  const bulletAt = (x: number, w: number, s: string, color: string, dot: string): number => {
    const top = y;
    if (draw) {
      ctx.fillStyle = dot;
      ctx.beginPath();
      ctx.arc(x + 6, y + 19, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    text(s, x + 26, 28, 400, color, w - 26);
    const h = y - top + 6;
    y = top;
    return h;
  };
  const bullet = (s: string, color = C.fg, dot = C.muted) => {
    breaks?.minor.push(y);
    y += bulletAt(PAD + 32, inner - 64, s, color, dot);
  };

  if (!noHeader) {
    text("🌙 Informe de noche", PAD, 52, 800, C.fg);
    y += 4;
    text(`${m.title} · ${m.shift}`, PAD, 30, 500, C.muted);
    y += 20;
    const chips = [
      ["working", m.counts.working, "trabajan", C.green, C.greenBg],
      ["off", m.counts.off, "fiesta", C.blue, C.blueBg],
      ["away", m.counts.vacation, "vacaciones", C.teal, C.tealBg],
      ["away", m.counts.sick, "bajas", C.purple, C.purpleBg],
      ["missing", m.counts.missing, "faltan", C.red, C.redBg],
    ] as const;
    const shown = chips.filter(([k, n]) => !m.hidden.includes(k) && (k === "working" || n > 0));
    const cw = (inner - 16 * Math.max(0, shown.length - 1)) / Math.max(1, shown.length);
    shown.forEach(([, n, label, color, bg], i) => {
      const x = PAD + i * (cw + 16);
      if (draw) {
        ctx.fillStyle = bg; roundRect(ctx, x, y, cw, 88, 22); ctx.fill();
        ctx.fillStyle = color; font(ctx, 32, 800); ctx.fillText(String(n), x + (cw - ctx.measureText(String(n)).width) / 2, y + 37);
        font(ctx, 20, 600); ctx.fillText(label, x + (cw - ctx.measureText(label).width) / 2, y + 67);
      }
    });
    if (shown.length) y += 116;
  }

  if (m.working.length) {
    card(`Trabajan (${m.counts.working})`, C.green, C.greenBg, () => {
      for (const g of m.working) {
        breaks?.minor.push(y);
        const x0 = PAD + 68, max = W - PAD - 28, lh = 38;
        if (draw) { ctx.fillStyle = g.color; roundRect(ctx, PAD + 28, y + 6, 26, 26, 7); ctx.fill(); }
        let x = x0;
        const tokens = [{ text: `${g.name}${g.group && !g.people.length ? ":" : ` (${g.people.length}):`}`, color: C.fg, weight: 700 }, ...(g.group && !g.people.length ? [{ text: "Lo hace el grupo", color: C.muted, weight: 400 }] : g.people.map((p, i) => ({ text: p.name + (p.covering ? " (cubre)" : "") + (i < g.people.length - 1 ? "," : ""), color: p.covering ? C.blue : C.fg, weight: 400 })))];
        for (const token of tokens) {
          font(ctx, 28, token.weight);
          const pieces = ctx.measureText(token.text).width > max - x0 ? wrap(ctx, token.text, max - x0) : [token.text];
          for (const piece of pieces) {
            const width = ctx.measureText(piece).width;
            if (x + width > max && x > x0) { x = x0; y += lh; }
            if (draw) { ctx.fillStyle = token.color; ctx.fillText(piece, x, y + 28); }
            x += width + 8;
          }
        }
        y += lh + 8;
      }
    });
  }
  if (m.off.length) card(`Fiesta (${m.off.length})`, C.blue, C.blueBg, () => text(m.off.join(", "), PAD + 28, 28, 400, C.fg, inner - 56));
  for (const [groups, title, count, color, bg] of [[m.vacation, "Vacaciones", m.counts.vacation, C.teal, C.tealBg], [m.sick, "Bajas", m.counts.sick, C.purple, C.purpleBg]] as const) {
    if (groups.length) card(`${title} (${count})`, color, bg, () => {
      const labels = new Set(groups.map((g) => g.label));
      for (const g of groups) inline(labels.size > 1 ? `${g.label}:` : "", g.members.map((p) => p.reason ? `${p.name} (${p.reason})` : p.name).join(", "), null);
    });
  }

  if (m.missing.length > 0) {
    card(`Faltan (${m.missing.length})`, C.red, C.redBg, () => {
      text(m.missing.map((p) => p.name).join(", "), PAD + 28, 28, 600, C.red, inner - 56);
      y += 6;
    });
  }

  if (m.times.length > 0) {
    card("Horarios", C.amber, C.amberBg, () => m.times.forEach((t) => bullet(t, C.fg, C.amber)));
  }
  if (m.overtime) {
    const o = m.overtime;
    card(`Horas extra · ${o.total}`, C.amber, C.amberBg, () => o.items.forEach((t) => bullet(t, C.fg, C.amber)));
  }
  if (m.notifications.length > 0) {
    card(`Notificaciones (${m.notifications.length})`, C.violet, C.violetBg, () => {
      const x0 = PAD + 28;
      m.notifications.forEach((n, i) => {
        breaks?.minor.push(y);
        if (i > 0) {
          if (draw) {
            ctx.fillStyle = C.line;
            ctx.fillRect(x0, y, inner - 56, 2);
          }
          y += 14;
        }
        text(n.who, x0, 28, 700, C.fg, inner - 56);
        text(n.text, x0, 28, 400, C.fg, inner - 56);
        y += 8;
        if (n.agreement && n.signedAt) {
          // Debajo del texto: la firma del empleado y su conformidad.
          const img = n.signature ? signatureImages.get(n.signature) : undefined;
          const h = 92;
          const w = img ? Math.min(360, Math.round((img.naturalWidth / img.naturalHeight) * h)) : 0;
          if (draw && img) {
            ctx.fillStyle = "#ffffff";
            roundRect(ctx, x0, y, w, h, 14);
            ctx.fill();
            ctx.strokeStyle = C.line;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.drawImage(img, x0, y, w, h);
          }
          const tx = x0 + (w ? w + 26 : 0);
          const good = n.agreement === "AGREE";
          if (draw) {
            font(ctx, 32, 800);
            ctx.fillStyle = good ? C.green : C.red;
            ctx.fillText(`${good ? "✓" : "✗"} ${AGREEMENT_LABEL[n.agreement]}`, tx, y + 38);
            font(ctx, 22, 400);
            ctx.fillStyle = C.muted;
            ctx.fillText(`${n.signedBy ? `${n.signedBy} · ` : ""}${n.signedAt}`, tx, y + 74);
          }
          y += h + 10;
        } else {
          text("⏳ Pendiente de firma", x0, 26, 600, C.amber);
        }
        y += 8;
      });
    });
  }
  if (m.notes.length > 0) {
    card("Notas de la noche", C.fg, C.line, () =>
      m.notes.forEach((g) => {
        // Incidencias en rojo; el resto de notas en negro.
        const color = (i: number) => (g.incident[i] ? C.red : C.fg);
        const dot = (i: number) => (g.incident[i] ? C.red : C.muted);
        if (!g.who) g.items.forEach((t, i) => bullet(t, color(i), dot(i)));
        else if (g.items.length === 1) bullet(`${g.who}: ${g.items[0]}`, color(0), dot(0));
        else {
          // Persona con varias notas: su nombre una vez y las notas debajo, sangradas.
          bullet(g.who);
          g.items.forEach((t, i) => { breaks?.minor.push(y); y += bulletAt(PAD + 64, inner - 96, t, color(i), dot(i)); });
        }
      }),
    );
  }

  if (m.aisles.length > 0) {
    card(`Pasillos${m.pallets ? ` · ${m.pallets.done} palés hechos` : ""}`, C.blue, C.blueBg, () => {
      // Tabla: Pasillo | Personas | Subidos | Bajados (sin tocar y sobrante) | Hechos | Hora; la nota, debajo de su fila.
      const x0 = PAD + 28;
      const cols = [250, 270, 92, 120, 92, 104];
      const xs = cols.map((_, i) => x0 + cols.slice(0, i).reduce((a, b) => a + b, 0));
      const tableW = cols.reduce((a, b) => a + b, 0);
      const num = (n: number | null) => (n === null ? "–" : String(n));
      /** Texto envuelto en la columna [x, x+w): devuelve su alto sin mover `y`. `dy` = desplazamiento vertical. */
      const cell = (x: number, w: number, s: string, size: number, weight: number, color: string, center = false, dy = 0): number => {
        font(ctx, size, weight);
        const lh = Math.round(size * 1.3);
        const lines = wrap(ctx, s, w - 12);
        lines.forEach((l, i) => {
          if (draw) {
            ctx.fillStyle = color;
            ctx.fillText(l, center ? x + (w - ctx.measureText(l).width) / 2 : x + 6, y + dy + size + i * lh);
          }
        });
        return lines.length * lh;
      };
      const rule = () => {
        if (draw) {
          ctx.fillStyle = C.line;
          ctx.fillRect(x0, y, tableW, 2);
        }
        y += 2;
      };
      // Cabecera
      const heads = ["Pasillo", "Personas", "Subidos", "Bajados", "Hechos", "Hora"];
      const hh = Math.max(...heads.map((h, i) => cell(xs[i]!, cols[i]!, h, 22, 700, C.muted, i >= 2)));
      y += hh + 8;
      rule();
      for (const a of m.aisles) {
        breaks?.minor.push(y);
        y += 10;
        const top = y;
        if (draw) {
          ctx.fillStyle = a.color;
          roundRect(ctx, xs[0]! + 6, y + 6, 22, 22, 6);
          ctx.fill();
        }
        const heights = [
          0,
          cell(xs[1]!, cols[1]!, a.people.join(", ") || "Grupo", 24, 400, C.fg),
          cell(xs[2]!, cols[2]!, num(a.up), 26, 600, C.fg, true),
          0,
          cell(xs[4]!, cols[4]!, num(a.done), 26, 700, C.green, true),
          0,
        ];
        // Pasillo: el nombre y, si es un pasillo separado, su departamento debajo en pequeño.
        let hn = cell(xs[0]! + 28, cols[0]! - 28, a.name, 26, 700, C.fg);
        if (a.parent) hn += cell(xs[0]! + 28, cols[0]! - 28, a.parent, 20, 500, C.muted, false, hn);
        heights[0] = hn;
        // Hora: la de inicio y, si hay, la de fin debajo en pequeño.
        let hh2 = cell(xs[5]!, cols[5]!, a.startTime ?? "–", 24, 400, C.fg, true);
        if (a.endTime) hh2 += cell(xs[5]!, cols[5]!, `a ${a.endTime}`, 20, 500, C.muted, true, hh2);
        heights[5] = hh2;
        // Bajados: sin tocar arriba y, si hay, el sobrante debajo en pequeño.
        let hb = cell(xs[3]!, cols[3]!, num(a.down), 26, 600, C.fg, true);
        if (a.surplus !== null) hb += cell(xs[3]!, cols[3]!, `+${a.surplus} sobr.`, 20, 500, C.muted, true, hb);
        heights[3] = hb;
        y = top + Math.max(...heights) + 8;
        if (a.note) {
          y += 2;
          y += cell(x0 + 28, tableW - 28, `Nota: ${a.note}`, 22, 400, C.muted) + 4;
        }
        y += 6;
        rule();
      }
      // Totales
      if (m.pallets) {
        breaks?.minor.push(y);
        y += 10;
        const top = y;
        const t = m.pallets;
        const hs = [
          cell(xs[0]!, cols[0]!, "Total", 26, 800, C.fg),
          cell(xs[2]!, cols[2]!, String(t.up), 26, 800, C.fg, true),
          cell(xs[3]!, cols[3]!, String(t.down) + (t.surplus > 0 ? `  +${t.surplus}` : ""), 26, 800, C.fg, true),
          cell(xs[4]!, cols[4]!, String(t.done), 26, 800, C.green, true),
        ];
        y = top + Math.max(...hs) + 6;
      }
      y += 6;
      text("Bajados = sin tocar (+ sobrante, que cuenta como hecho). Hechos = subidos − sin tocar.", x0, 20, 400, C.muted, tableW);
      y += 4;
    });
  }

  return y + (noHeader ? 0 : PAD - 24);
}

/** El informe dibujado en un canvas (ancho 1080 px, alto el justo). */
export function renderReportCanvas(m: ShareModel): HTMLCanvasElement {
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) throw new Error("Canvas no disponible");
  const height = Math.ceil(paint(probe, m, false));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas no disponible");
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, height);
  paint(ctx, m, true);
  return canvas;
}

// ---- Hojas A4 (para el PDF) --------------------------------------------------------------------------------

/** Alto de una hoja A4 vertical con el mismo ancho que la imagen (210 × 297 mm). */
export const PAGE_H = Math.round(W * Math.SQRT2);
/** Margen superior de las hojas que no son la primera y zona del número de página, abajo (px lógicos). */
const PAGE_TOP = 40;
const PAGE_FOOT = 64;

/** Pie de página: «Martes 3 nov · Página 1 de 3». */
export function paintPageFooter(ctx: Ctx, text: string) {
  font(ctx, 22, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(text, (W - ctx.measureText(text).width) / 2, PAGE_H - 26);
}

/** Personal en dos columnas; mide y pinta con la misma geometría. */
function paintStaff(ctx: Ctx, m: ShareModel, k: number, draw: boolean): number {
  const width = W / k, pad = 40, inner = width - pad * 2, col = (inner - 14) / 2;
  let y = pad;
  const write = (str: string, x: number, yy: number, size: number, weight: number, color: string) => {
    font(ctx, size, weight); if (draw) { ctx.fillStyle = color; ctx.fillText(str, x, yy + size); }
  };
  write("🌙 Informe de noche", pad, y, 38, 800, C.fg); y += 50;
  write(`${m.title} · ${m.shift}`, pad, y, 22, 500, C.muted); y += 42;
  const chips = [["working", m.counts.working, "trabajan", C.green, C.greenBg], ["off", m.counts.off, "fiesta", C.blue, C.blueBg], ["away", m.counts.vacation, "vacaciones", C.teal, C.tealBg], ["away", m.counts.sick, "bajas", C.purple, C.purpleBg], ["missing", m.counts.missing, "faltan", C.red, C.redBg]] as const;
  const shown = chips.filter(([key, n]) => !m.hidden.includes(key) && (key === "working" || n > 0));
  const cw = (inner - 12 * Math.max(0, shown.length - 1)) / Math.max(1, shown.length);
  shown.forEach(([, n, label, color, bg], i) => { const x = pad + i * (cw + 12); if (draw) { ctx.fillStyle = bg; roundRect(ctx, x, y, cw, 76, 16); ctx.fill(); } font(ctx, 32, 800); write(String(n), x + (cw - ctx.measureText(String(n)).width) / 2, y + 3, 32, 800, color); font(ctx, 19, 600); write(label, x + (cw - ctx.measureText(label).width) / 2, y + 44, 19, 600, color); });
  if (shown.length) y += 92;
  const card = (x: number, top: number, title: string, color: string, bg: string, rows: { label?: string; parts: { text: string; color?: string }[]; swatch?: string }[]) => {
    let yy = top + 58;
    const body = (paint: boolean) => {
      yy = top + 58;
      rows.forEach((row, i) => {
        if (i && paint) { ctx.fillStyle = C.line; ctx.fillRect(x + 16, yy - 6, col - 32, 1); }
        const left = x + 18 + (row.swatch ? 22 : 0), right = x + col - 18;
        if (row.swatch && paint) { ctx.fillStyle = row.swatch; ctx.fillRect(x + 18, yy + 5, 14, 14); }
        let xx = left;
        const tokens = [...(row.label ? [{ text: row.label, bold: true, color: C.fg }] : []), ...row.parts.map((p) => ({ ...p, bold: false }))];
        for (const token of tokens) {
          font(ctx, 21, token.bold ? 700 : token.color === C.red ? 600 : 400);
          const pieces = ctx.measureText(token.text).width > right - left ? wrap(ctx, token.text, right - left) : [token.text];
          for (const piece of pieces) {
            const w = ctx.measureText(piece).width;
            if (xx + w > right && xx > left) { yy += 29; xx = left; }
            if (paint) { ctx.fillStyle = token.color ?? C.fg; ctx.fillText(piece, xx, yy + 21); }
            xx += w + 6;
          }
        }
        yy += 39;
      });
      return yy + 8;
    };
    const bottom = body(false);
    if (draw) { ctx.fillStyle = C.card; roundRect(ctx, x, top, col, bottom - top, 16); ctx.fill(); ctx.fillStyle = bg; roundRect(ctx, x, top, col, 46, 16); ctx.fill(); ctx.fillRect(x, top + 24, col, 22); write(title, x + 18, top + 8, 22, 700, color); body(true); }
    return bottom + 14;
  };
  let left = y, right = y;
  if (m.working.length) left = card(pad, left, `Trabajan (${m.counts.working}) · por pasillos`, C.green, C.greenBg, m.working.map((g) => ({ label: `${g.name}${g.group && !g.people.length ? ":" : ` (${g.people.length}):`}`, swatch: g.color, parts: g.group && !g.people.length ? [{ text: "Lo hace el grupo", color: C.muted }] : g.people.map((p, i) => ({ text: p.name + (p.covering ? " (cubre)" : "") + (i < g.people.length - 1 ? "," : ""), color: p.covering ? C.blue : C.fg })) })));
  const rx = pad + col + 14;
  const simple = (title: string, color: string, bg: string, texts: string[]) => { if (texts.length) right = card(rx, right, title, color, bg, [{ parts: texts.map((text, i) => ({ text: text + (i < texts.length - 1 ? "," : ""), color: color === C.red ? C.red : C.fg })) }]); };
  simple(`Fiesta (${m.off.length})`, C.blue, C.blueBg, m.off);
  for (const [groups, title, count, color, bg] of [[m.vacation, "Vacaciones", m.counts.vacation, C.teal, C.tealBg], [m.sick, "Bajas", m.counts.sick, C.purple, C.purpleBg]] as const) {
    const labels = new Set(groups.map((g) => g.label));
    if (groups.length) right = card(rx, right, `${title} (${count})`, color, bg, groups.map((g) => ({ label: labels.size > 1 ? `${g.label}:` : undefined, parts: g.members.map((p, i) => ({ text: p.name + (p.reason ? ` (${p.reason})` : "") + (i < g.members.length - 1 ? "," : "") })) })));
  }
  simple(`Faltan (${m.missing.length})`, C.red, C.redBg, m.missing.map((p) => p.name));
  if (m.times.length) right = card(rx, right, "Horarios", C.amber, C.amberBg, m.times.map((text) => ({ parts: [{ text: `• ${text}` }] })));
  if (m.overtime) right = card(rx, right, `Horas extra · ${m.overtime.total}`, C.amber, C.amberBg, m.overtime.items.map((text) => ({ parts: [{ text: `• ${text}` }] })));
  return Math.max(left, right) * k;
}

function planReportPages(m: ShareModel) {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) throw new Error("Canvas no disponible");
  const rest: ShareModel = { ...m, working: [], off: [], vacation: [], sick: [], missing: [], times: [], overtime: null };
  const breaks: PageBreaks = { major: [], minor: [] };
  const total = paint(ctx, rest, false, breaks, true);
  const available = PAGE_H - PAGE_FOOT;
  const chosen = chooseFirstPageScale((k) => paintStaff(ctx, m, k, false), total, available);
  const height = paintStaff(ctx, m, chosen.scale, false);
  const split = splitAfterFirstPage(total, breaks, available - height - 16, PAGE_H - PAGE_TOP - PAGE_FOOT);
  return { rest, height, ...chosen, onFirst: split.onFirst, ranges: split.ranges, scaleRest: split.scale };
}

export function reportPageCount(m: ShareModel): number { return 1 + planReportPages(m).ranges.length; }

export function renderReportA4(m: ShareModel, scale = 2, total?: number): HTMLCanvasElement[] {
  const plan = planReportPages(m), count = 1 + plan.ranges.length, of = total ?? count;
  return Array.from({ length: count }, (_, i) => {
    const canvas = document.createElement("canvas"); canvas.width = W * scale; canvas.height = PAGE_H * scale;
    const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Canvas no disponible");
    ctx.scale(scale, scale); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, PAGE_H);
    if (i === 0) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, PAGE_H - PAGE_FOOT); ctx.clip(); ctx.scale(plan.scale, plan.scale); paintStaff(ctx, m, plan.scale, true); ctx.restore();
    }
    const range = i === 0 ? plan.onFirst : plan.ranges[i - 1];
    if (range) {
      const [start, end] = range, top = i === 0 ? plan.height + 16 : PAGE_TOP, fit = i === 0 ? 1 : plan.scaleRest;
      ctx.save(); ctx.beginPath(); ctx.rect(0, top, W, Math.min((end - start) * fit, PAGE_H - PAGE_FOOT - top)); ctx.clip(); ctx.translate((W - W * fit) / 2, top); ctx.scale(fit, fit); ctx.translate(0, -start); paint(ctx, plan.rest, true, undefined, true); ctx.restore();
    }
    paintPageFooter(ctx, `${m.title} · Página ${i + 1} de ${of}`); return canvas;
  });
}

export function canvasBlob(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo generar la imagen"))), type, quality),
  );
}

/** PNG del informe. */
export async function renderReportImage(m: ShareModel): Promise<Blob> {
  await preloadSignatures(m);
  return canvasBlob(renderReportCanvas(m), "image/png");
}
