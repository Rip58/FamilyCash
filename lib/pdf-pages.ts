/**
 * Reparto del informe en hojas (puro, sin DOM). El informe se pinta como una columna alta y se corta en hojas A4:
 * siempre entre bloques (`major` = el inicio de cada tarjeta) para que una tarjeta no quede partida, salvo que sea más
 * alta que una hoja (entonces se corta entre filas, `minor`).
 */
export interface PageBreaks {
  /** y donde empieza una tarjeta. */
  major: number[];
  /** y donde empieza una fila dentro de una tarjeta (se usa solo si una tarjeta no cabe en una hoja). */
  minor: number[];
}

/**
 * `total` = alto de todo el contenido; `firstH`/`nextH` = alto útil de la primera hoja y de las siguientes.
 * Devuelve los tramos [desde, hasta) de cada hoja.
 */
export function choosePageRanges(total: number, breaks: PageBreaks, firstH: number, nextH: number): [number, number][] {
  const major = [...breaks.major].sort((a, b) => a - b);
  const minor = [...breaks.minor].sort((a, b) => a - b);
  const last = (xs: number[]) => (xs.length > 0 ? xs[xs.length - 1]! : null);
  const suitableMinor = (from: number, limit: number, start: number) => {
    const candidates = minor.filter((b) => b > from + 1 && b <= limit);
    const balanced = candidates.filter((b) => {
      const cardStart = [...major].reverse().find((m) => m <= b) ?? 0;
      const cardEnd = major.find((m) => m > b) ?? total;
      return b - Math.max(cardStart, start) >= 160 && cardEnd - b >= 160;
    });
    return last(balanced) ?? last(candidates);
  };
  const out: [number, number][] = [];
  let start = 0;
  while (start < total) {
    const limit = start + (start === 0 ? firstH : nextH);
    if (limit >= total) {
      out.push([start, total]);
      break;
    }
    let cut = last(major.filter((b) => b > start + 1 && b <= limit));
    if (cut !== null) {
      // Si la tarjeta que empieza ahí no cabe en una hoja, se empieza en ésta y se corta entre sus filas.
      const next = major.find((b) => b > cut!) ?? total;
      if (next - cut > nextH) cut = suitableMinor(cut, limit, start) ?? cut;
    } else {
      cut = suitableMinor(start, limit, start);
    }
    if (cut === null || cut <= start) cut = limit;
    out.push([start, cut]);
    start = cut;
  }
  return out;
}

/** Ajusta el informe si una cola pequeña puede evitar una hoja. */
export function planPages(total: number, breaks: PageBreaks, firstH: number, nextH: number) {
  const ranges = choosePageRanges(total, breaks, firstH, nextH);
  const tail = ranges.at(-1);
  if (ranges.length > 1 && tail && tail[1] - tail[0] < nextH * 0.3) {
    for (const scale of [0.95, 0.9, 0.85]) {
      const candidate = choosePageRanges(total, breaks, firstH / scale, nextH / scale);
      if (candidate.length < ranges.length) return { scale, ranges: candidate };
    }
  }
  return { scale: 1, ranges };
}

/** Escala máxima del personal, dando preferencia a que quepa todo sin bajar de 1. */
export function chooseFirstPageScale(heightAt: (k: number) => number, restHeight: number, available: number) {
  const candidates = Array.from({ length: 17 }, (_, i) => (130 - i * 5) / 100);
  const all = candidates.find((k) => k >= 1 && heightAt(k) + (restHeight > 0 ? 16 + restHeight : 0) <= available);
  if (all !== undefined) return { scale: all, overflow: false };
  const personal = candidates.find((k) => heightAt(k) <= available);
  return { scale: personal ?? 0.5, overflow: personal === undefined };
}

/** En la primera hoja solo se admiten tarjetas completas. */
export function splitAfterFirstPage(total: number, breaks: PageBreaks, firstRemaining: number, nextH: number) {
  if (total <= 0) return { onFirst: null, ranges: [] as [number, number][], scale: 1 };
  const cut = firstRemaining <= 0 ? 0 : total <= firstRemaining ? total : Math.max(0, ...breaks.major.filter((x) => x > 0 && x <= firstRemaining));
  const remainingBreaks = { major: breaks.major.filter((x) => x > cut).map((x) => x - cut), minor: breaks.minor.filter((x) => x > cut).map((x) => x - cut) };
  const next = cut < total ? planPages(total - cut, remainingBreaks, nextH, nextH) : { ranges: [], scale: 1 };
  return { onFirst: cut > 0 ? [0, cut] as [number, number] : null, ranges: next.ranges.map(([a, b]) => [a + cut, b + cut] as [number, number]), scale: next.scale };
}

/** Distribución que maximiza el área visible y favorece la foto más pequeña. */
export function photoGrid(sizes: { width: number; height: number }[], width: number, height: number, gap = 16) {
  let best = { cols: 1, rows: sizes.length, cellW: width, cellH: height, score: -1 };
  for (let cols = 1; cols <= sizes.length; cols++) {
    const rows = Math.ceil(sizes.length / cols);
    const cellW = (width - gap * (cols - 1)) / cols;
    const cellH = (height - gap * (rows - 1)) / rows;
    const areas = sizes.map((s) => { const k = Math.min(cellW / s.width, cellH / s.height); return s.width * s.height * k * k; });
    const score = areas.reduce((a, b) => a + b, 0) + 0.5 * sizes.length * Math.min(...areas);
    if (score > best.score) best = { cols, rows, cellW, cellH, score };
  }
  return best;
}

export function photoPageRanges(count: number): [number, number][] {
  return Array.from({ length: Math.ceil(count / 6) }, (_, i) => [i * 6, Math.min(count, i * 6 + 6)]);
}
