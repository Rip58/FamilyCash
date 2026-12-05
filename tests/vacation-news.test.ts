import { describe, expect, it } from "vitest";
import { buildVacationNews, shouldOpenNews, submissionSummary } from "@/lib/vacations";
describe("avisos de vacaciones", () => {
  it("agrupa solo activos, ordena y distingue mensajes de envíos", () => {
    const news = buildVacationNews({ employees: [{ id: "a", name: "Ana", active: true }, { id: "b", name: "Berta", active: true }, { id: "c", name: "C", active: false }], messages: [
      { id: "1", employeeId: "a", kind: "SUBMIT", text: "envío", createdAt: "2027-01-01" },
      { id: "2", employeeId: "a", kind: "TEXT", text: "x".repeat(100), createdAt: "2027-01-02" },
      { id: "3", employeeId: "b", kind: "PENDING", text: "aviso", createdAt: "2027-01-03" },
      { id: "4", employeeId: "c", kind: "TEXT", text: "hola", createdAt: "2027-01-04" },
    ] });
    expect(news.items.map(i => i.employeeId)).toEqual(["b", "a"]);
    expect(news.items[1]).toMatchObject({ submits: 1, messages: 1, lastMessage: "x".repeat(89) + "…" });
    expect(news.ids).not.toContain("4");
  });
  it("solo reabre con ids nuevos", () => {
    expect(shouldOpenNews(["a"], ["a", "b"])).toBe(false);
    expect(shouldOpenNews(["a", "c"], ["a", "b"])).toBe(true);
  });
  it("resume cada clase de cambio", () => {
    const r = { start: "2027-07-05", end: "2027-07-09" };
    expect(submissionSummary({ created: [r], removed: [r], cancel: [r], restore: [r] })).toMatch(/Ha enviado:.*descuenta 5.*Quita:.*Pide quitar.*Vuelve a poner/);
    expect(submissionSummary({ created: [], removed: [r], cancel: [], restore: [] })).toMatch(/^Quita:/);
  });
});
