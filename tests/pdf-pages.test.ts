import { describe, expect, it } from "vitest";
import { choosePageRanges, planPages, chooseFirstPageScale, splitAfterFirstPage, photoGrid, photoPageRanges } from "@/lib/pdf-pages";

describe("reparto del informe en hojas", () => {
  it("cabe en una hoja", () => {
    expect(choosePageRanges(1200, { major: [0, 300, 700], minor: [] }, 1400, 1400)).toEqual([[0, 1200]]);
  });
  it("corta entre tarjetas (la que no cabe pasa entera a la hoja siguiente)", () => {
    // Hoja 1000: tarjetas en 0, 400, 900 (la última mide 600 y no cabe en lo que queda) → corta en 900.
    expect(choosePageRanges(1500, { major: [0, 400, 900], minor: [] }, 1000, 1000)).toEqual([
      [0, 900],
      [900, 1500],
    ]);
  });
  it("una tarjeta más alta que una hoja se parte entre filas", () => {
    const r = choosePageRanges(3000, { major: [0, 200], minor: [300, 600, 900, 1200, 1500, 1800, 2100, 2400] }, 1000, 1000);
    expect(r[0]).toEqual([0, 900]);
    expect(r.every(([a, b]) => b > a)).toBe(true);
    expect(r.at(-1)![1]).toBe(3000);
  });
  it("sin puntos de corte, corta por el alto de la hoja", () => {
    expect(choosePageRanges(2500, { major: [], minor: [] }, 1000, 1000)).toEqual([
      [0, 1000],
      [1000, 2000],
      [2000, 2500],
    ]);
  });
  it("ajusta una tarjeta final pequeña sin invadir el pie", () => {
    const breaks = { major: [0, 980], minor: [] };
    expect(choosePageRanges(1050, breaks, 1000, 1000)).toEqual([[0, 980], [980, 1050]]);
    const plan = planPages(1050, breaks, 1000, 1000);
    expect(plan.scale).toBeLessThan(1);
    expect(plan.ranges).toEqual([[0, 1050]]);
  });
  it("mide el fragmento actual en una tarjeta de tres hojas", () => {
    const ranges = choosePageRanges(2800, { major: [0], minor: [900, 1000, 1100, 1800, 1950, 2650] }, 1000, 1000);
    expect(ranges.slice(0, 2)).toEqual([[0, 1000], [1000, 1950]]);
    expect(ranges.every(([a, b]) => b - a <= 1000)).toBe(true);
  });
  it("evita dejar una fila pequeña al final de la tarjeta", () => {
    expect(choosePageRanges(1100, { major: [0], minor: [700, 950] }, 1000, 1000)[0]).toEqual([0, 700]);
  });
});

describe("primera hoja y fotos", () => {
  it("elige la escala según las prioridades y detecta desbordamiento", () => {
    expect(chooseFirstPageScale((k) => 500 * k, 200, 1000)).toEqual({ scale: 1.3, overflow: false });
    expect(chooseFirstPageScale((k) => 800 * k, 184, 1000).scale).toBe(1);
    expect(chooseFirstPageScale((k) => 800 * k, 200, 1000).scale).toBe(1.25);
    expect(chooseFirstPageScale(() => 1001, 0, 1000)).toEqual({ scale: 0.5, overflow: true });
  });
  it("solo coloca tarjetas enteras y conserva rangos continuos", () => {
    const breaks = { major: [0, 400, 900], minor: [300, 600, 1200] };
    expect(splitAfterFirstPage(1200, breaks, 1200, 1000).onFirst).toEqual([0, 1200]);
    expect(splitAfterFirstPage(1200, breaks, 200, 1000).onFirst).toBeNull();
    expect(splitAfterFirstPage(1200, breaks, 500, 1000).onFirst).toEqual([0, 400]);
    expect(splitAfterFirstPage(1200, breaks, 0, 1000).onFirst).toBeNull();
    const big = splitAfterFirstPage(2500, { major: [0], minor: [800, 1600] }, 500, 1000);
    expect(big.onFirst).toBeNull();
    expect(big.ranges.every(([a, b], i) => b > a && (i === 0 || a === big.ranges[i - 1]![1]))).toBe(true);
    expect(big.ranges.at(-1)?.[1]).toBe(2500);
  });
  it("elige la cuadrícula y cuenta páginas incluso con fotos no disponibles", () => {
    expect(photoGrid([{ width: 3, height: 4 }], 900, 1000).cols).toBe(1);
    expect(photoGrid([{ width: 4, height: 3 }, { width: 4, height: 3 }], 900, 1000).cols).toBe(1);
    expect(photoGrid([{ width: 3, height: 4 }, { width: 3, height: 4 }], 900, 1000).cols).toBe(2);
    expect(photoGrid([{ width: 4, height: 3 }, { width: 3, height: 4 }, { width: 4, height: 3 }, { width: 3, height: 4 }], 900, 1000).cols).toBe(2);
    for (const [n, pages] of [[1, 1], [6, 1], [7, 2], [12, 2], [13, 3], [15, 3]]) {
      const photos = Array(n).fill(null);
      expect(photoPageRanges(photos.length)).toHaveLength(pages!);
      expect(photoPageRanges(photos.length).at(-1)?.[1]).toBe(n);
    }
  });
});
