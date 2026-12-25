import { describe, expect, it } from "vitest";
import { authorizeAgent, agentToken, agentWriteEnabled, tokensMatch } from "@/lib/agent/auth";
import {
  buildAbsenceReport,
  confirmationCode,
  countByStatus,
  findEmployee,
  findStatus,
  groupConsecutive,
  peakDay,
  planMoveDayOff,
  resolveRange,
} from "@/lib/agent/logic";
import { type AgentTool, type McpContext, handleRpcBody } from "@/lib/agent/mcp";
import { z } from "zod";
import { getEffectiveDay, type EmployeeLite, type StatusTypeLite } from "@/lib/schedule";

const TOKEN = "a".repeat(40);
const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });

describe("auth del asistente", () => {
  it("sin token (o corto) está apagado", () => {
    expect(agentToken({})).toBeNull();
    expect(agentToken({ AGENT_TOKEN: "corto" })).toBeNull();
    expect(authorizeAgent(headers({}), null, {})).toBe("disabled");
    expect(authorizeAgent(headers({ authorization: "Bearer corto" }), null, { AGENT_TOKEN: "corto" })).toBe("disabled");
  });
  it("acepta Bearer, x-api-key y el trozo de la URL; rechaza lo demás", () => {
    const env = { AGENT_TOKEN: TOKEN };
    expect(authorizeAgent(headers({ authorization: `Bearer ${TOKEN}` }), null, env)).toBe("ok");
    expect(authorizeAgent(headers({ authorization: `bearer  ${TOKEN}` }), null, env)).toBe("ok");
    expect(authorizeAgent(headers({ "x-api-key": TOKEN }), null, env)).toBe("ok");
    expect(authorizeAgent(headers({}), TOKEN, env)).toBe("ok");
    expect(authorizeAgent(headers({}), null, env)).toBe("denied");
    expect(authorizeAgent(headers({ authorization: `Bearer ${TOKEN}x` }), null, env)).toBe("denied");
    expect(authorizeAgent(headers({ authorization: TOKEN }), null, env)).toBe("denied");
    expect(authorizeAgent(headers({}), "otro", env)).toBe("denied");
  });
  it("tokensMatch compara bien", () => {
    expect(tokensMatch(TOKEN, TOKEN)).toBe(true);
    expect(tokensMatch(TOKEN, "")).toBe(false);
    expect(tokensMatch(TOKEN, null)).toBe(false);
  });
  it("la escritura solo se activa con AGENT_WRITE=1", () => {
    expect(agentWriteEnabled({})).toBe(false);
    expect(agentWriteEnabled({ AGENT_WRITE: "true" })).toBe(false);
    expect(agentWriteEnabled({ AGENT_WRITE: "1" })).toBe(true);
  });
});

const emp = (id: string, name: string, extra: Partial<EmployeeLite> = {}): EmployeeLite =>
  ({ id, name, alias: null, active: true, defaultDepartmentId: null, defaultExtraDepartmentIds: [], fixedDaysOff: [5, 6], startDate: null, ...extra }) as unknown as EmployeeLite;

describe("búsqueda de empleados", () => {
  const list = [emp("1", "Cintya Sanchez"), emp("2", "Fabian"), emp("3", "Alejandro Erwin"), emp("4", "Alejandro Gomez"), emp("5", "José Ramón", { active: false })];
  it("sin acentos ni mayúsculas, por nombre o apellido", () => {
    expect(findEmployee("cintya", list)).toMatchObject({ kind: "found", employee: { id: "1" } });
    expect(findEmployee("FABIÁN", list)).toMatchObject({ kind: "found", employee: { id: "2" } });
    expect(findEmployee("sanchez", list)).toMatchObject({ kind: "found", employee: { id: "1" } });
    expect(findEmployee("jose", list)).toMatchObject({ kind: "found", employee: { id: "5" } });
  });
  it("avisa si es ambiguo o no existe", () => {
    const r = findEmployee("alejandro", list);
    expect(r.kind).toBe("ambiguous");
    expect(findEmployee("alejandro gomez", list)).toMatchObject({ kind: "found", employee: { id: "4" } });
    expect(findEmployee("pepe", list).kind).toBe("none");
    expect(findEmployee("  ", list).kind).toBe("none");
  });
  it("si hay varios y solo uno activo, ése", () => {
    const l = [emp("a", "Ana Ruiz", { active: false }), emp("b", "Ana Pérez")];
    expect(findEmployee("ana", l)).toMatchObject({ kind: "found", employee: { id: "b" } });
  });
});

const st = (code: string, label: string, isWorking: boolean): StatusTypeLite =>
  ({ id: `s-${code}`, code, label, color: "#000", isWorking, sortOrder: 0, active: true }) as unknown as StatusTypeLite;
const STATUSES = [st("WORK", "Trabaja", true), st("OFF", "Fiesta", false), st("PAID_OFF", "Fiesta retribuida", false), st("SICK", "Baja laboral", false), st("VACATION", "Vacaciones", false), st("ABSENT", "Falta", false)];

describe("estados", () => {
  it("por etiqueta, código o sinónimo", () => {
    expect(findStatus("trabaja", STATUSES)?.code).toBe("WORK");
    expect(findStatus("Fiesta", STATUSES)?.code).toBe("OFF");
    expect(findStatus("libra", STATUSES)?.code).toBe("OFF");
    expect(findStatus("fiesta retribuida", STATUSES)?.code).toBe("PAID_OFF");
    expect(findStatus("vacaciones", STATUSES)?.code).toBe("VACATION");
    expect(findStatus("nada", STATUSES)).toBeNull();
  });
});

describe("rangos de fechas", () => {
  it("un mes entero", () => {
    expect(resolveRange({ month: "2026-11" })).toEqual({ ok: true, from: "2026-11-01", to: "2026-11-30" });
    expect(resolveRange({ month: "2028-02" })).toEqual({ ok: true, from: "2028-02-01", to: "2028-02-29" });
  });
  it("from/to, con to por defecto", () => {
    expect(resolveRange({ from: "2026-11-03" })).toEqual({ ok: true, from: "2026-11-03", to: "2026-11-03" });
    expect(resolveRange({ from: "2026-11-03", to: "2026-11-09" })).toEqual({ ok: true, from: "2026-11-03", to: "2026-11-09" });
  });
  it("rechaza lo raro", () => {
    expect(resolveRange({}).ok).toBe(false);
    expect(resolveRange({ month: "noviembre" }).ok).toBe(false);
    expect(resolveRange({ month: "2026-13" }).ok).toBe(false);
    expect(resolveRange({ from: "2026-02-30" }).ok).toBe(false);
    expect(resolveRange({ from: "2026-11-09", to: "2026-11-03" }).ok).toBe(false);
    expect(resolveRange({ from: "2026-01-01", to: "2026-12-31" }, 31).ok).toBe(false);
  });
});

describe("informe de faltas", () => {
  const e = emp("1", "Cintya Sanchez", { fixedDaysOff: [5, 6] });
  const day = (date: string, entry?: { statusTypeId: string; reason?: string }) =>
    getEffectiveDay(e, date, entry ? ({ employeeId: "1", date, statusTypeId: entry.statusTypeId, reason: entry.reason ?? null, departmentId: null, segments: [] } as never) : undefined, STATUSES);
  it("cuenta faltas marcadas y noches que tocaba trabajar y no vino", () => {
    // 2026-11-02 lunes: falta con motivo; 2026-11-03: baja (no era falta); 2026-11-07 sábado: fiesta fija.
    const days = [day("2026-11-02", { statusTypeId: "s-ABSENT", reason: "enferma" }), day("2026-11-03", { statusTypeId: "s-SICK" }), day("2026-11-04"), day("2026-11-07")];
    const r = buildAbsenceReport({ days, logged: [], today: "2026-11-30" });
    expect(r.total).toBe(1);
    expect(r.filas[0]).toMatchObject({ fecha: "2026-11-02", estado: "Falta", motivo: "enferma", aviso: "sin indicar" });
    expect(countByStatus(days)).toMatchObject({ Falta: 1, "Baja laboral": 1, Trabaja: 1, Fiesta: 1 });
  });
  it("el registro de faltas manda y cuenta aunque el día se cambiara a fiesta", () => {
    const days = [day("2026-11-02"), day("2026-11-03")];
    const r = buildAbsenceReport({
      days,
      logged: [{ date: "2026-11-03", statusLabel: "Falta", reason: "dentista", notified: false, resolution: "SWAP", resolutionNote: "cambiada por el 6 nov" }],
      today: "2026-11-30",
    });
    expect(r.total).toBe(1);
    expect(r.filas[0]).toMatchObject({ fecha: "2026-11-03", aviso: "no", motivo: "dentista", despues: "cambiada por el 6 nov" });
  });
  it("marca como prevista la falta que aún no ha llegado", () => {
    const r = buildAbsenceReport({ days: [day("2026-11-10", { statusTypeId: "s-ABSENT" })], logged: [], today: "2026-11-05" });
    expect(r.filas[0]!.prevista).toBe(true);
  });
});

describe("vacaciones", () => {
  it("junta días seguidos por persona", () => {
    const days = [
      { date: "2027-07-05", names: ["Ana", "Luis"] },
      { date: "2027-07-06", names: ["Ana", "Luis"] },
      { date: "2027-07-07", names: ["Ana"] },
      { date: "2027-07-12", names: ["Luis"] },
      { date: "2027-07-13", names: ["Luis"] },
    ];
    expect(groupConsecutive(days)).toEqual([
      { nombre: "Ana", desde: "2027-07-05", hasta: "2027-07-07", dias: 3 },
      { nombre: "Luis", desde: "2027-07-05", hasta: "2027-07-06", dias: 2 },
      { nombre: "Luis", desde: "2027-07-12", hasta: "2027-07-13", dias: 2 },
    ]);
    expect(peakDay(days)).toEqual({ fecha: "2027-07-05", personas: 2 });
    expect(peakDay([{ date: "2027-07-05", names: [] }])).toBeNull();
  });
});

describe("mover la fiesta", () => {
  const plan = (m: Record<string, string>) => (d: string) => m[d] ?? "WORK";
  it("intercambia la fiesta con un día de trabajo", () => {
    const r = planMoveDayOff({ from: "2026-11-16", to: "2026-11-17", planCode: plan({ "2026-11-16": "OFF" }) });
    expect(r).toEqual({ ok: true, offCode: "OFF", changes: [{ date: "2026-11-16", from: "OFF", to: "WORK" }, { date: "2026-11-17", from: "WORK", to: "OFF" }] });
  });
  it("conserva la fiesta retribuida", () => {
    const r = planMoveDayOff({ from: "2026-11-16", to: "2026-11-17", planCode: plan({ "2026-11-16": "PAID_OFF" }) });
    expect(r.ok && r.changes[1]!.to).toBe("PAID_OFF");
  });
  it("rechaza si el origen no es fiesta, el destino no trabaja o son el mismo día", () => {
    expect(planMoveDayOff({ from: "2026-11-16", to: "2026-11-17", planCode: plan({}) }).ok).toBe(false);
    expect(planMoveDayOff({ from: "2026-11-16", to: "2026-11-17", planCode: plan({ "2026-11-16": "OFF", "2026-11-17": "VACATION" }) }).ok).toBe(false);
    expect(planMoveDayOff({ from: "2026-11-16", to: "2026-11-16", planCode: plan({ "2026-11-16": "OFF" }) }).ok).toBe(false);
  });
  it("el código de confirmación cambia con cualquier detalle", () => {
    const c = [{ date: "2026-11-16", from: "OFF", to: "WORK" }];
    const a = confirmationCode(TOKEN, "e1", c);
    expect(a).toBe(confirmationCode(TOKEN, "e1", c));
    expect(a).not.toBe(confirmationCode(TOKEN, "e2", c));
    expect(a).not.toBe(confirmationCode("b".repeat(40), "e1", c));
    expect(a).not.toBe(confirmationCode(TOKEN, "e1", [{ date: "2026-11-17", from: "OFF", to: "WORK" }]));
    expect(a).not.toBe(confirmationCode(TOKEN, "e1", [{ date: "2026-11-16", from: "WORK", to: "WORK" }]));
  });
});

describe("MCP", () => {
  const tools: AgentTool[] = [
    { name: "eco", description: "Devuelve lo que le des", schema: z.object({ texto: z.string() }), run: async (a: never) => ({ eco: (a as { texto: string }).texto }) },
    { name: "falla", description: "x", schema: z.object({}), run: async () => { throw new Error("secreto interno"); } },
    { name: "escribe", description: "cambia", schema: z.object({}), write: true, run: async () => "hecho" },
  ];
  const ctx = (writeEnabled: boolean): McpContext => ({ tools, writeEnabled, serverName: "t", version: "1", instructions: "hola" });
  const call = (payload: unknown, w = false) => handleRpcBody(payload, ctx(w));

  it("initialize negocia la versión", async () => {
    const r = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: 1, result: { protocolVersion: "2025-03-26", serverInfo: { name: "t" }, instructions: "hola" } });
    const r2 = await call({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } });
    expect(r2.body).toMatchObject({ result: { protocolVersion: "2025-06-18" } });
  });
  it("las notificaciones no tienen respuesta (202)", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toEqual({ status: 202, body: null });
  });
  it("tools/list oculta las de escritura si no están activadas y da el esquema", async () => {
    const off = (await call({ jsonrpc: "2.0", id: 1, method: "tools/list" })).body as { result: { tools: { name: string; inputSchema: Record<string, unknown> }[] } };
    expect(off.result.tools.map((t) => t.name)).toEqual(["eco", "falla"]);
    expect(off.result.tools[0]!.inputSchema).toMatchObject({ type: "object", required: ["texto"] });
    expect(off.result.tools[0]!.inputSchema.$schema).toBeUndefined();
    const on = (await call({ jsonrpc: "2.0", id: 1, method: "tools/list" }, true)).body as { result: { tools: { name: string }[] } };
    expect(on.result.tools.map((t) => t.name)).toContain("escribe");
  });
  it("tools/call valida argumentos y oculta errores internos", async () => {
    const good = (await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "eco", arguments: { texto: "hola" } } })).body as { result: { content: { text: string }[]; isError?: boolean } };
    expect(JSON.parse(good.result.content[0]!.text)).toEqual({ eco: "hola" });
    expect(good.result.isError).toBeUndefined();
    const bad = (await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "eco", arguments: {} } })).body as { result: { isError: boolean; content: { text: string }[] } };
    expect(bad.result.isError).toBe(true);
    expect(bad.result.content[0]!.text).toMatch(/texto/);
    const boom = (await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "falla" } })).body as { result: { isError: boolean; content: { text: string }[] } };
    expect(boom.result.isError).toBe(true);
    expect(boom.result.content[0]!.text).not.toMatch(/secreto interno/);
  });
  it("una herramienta de escritura desactivada no se puede llamar", async () => {
    const r = (await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "escribe" } })).body as { result: { isError: boolean; content: { text: string }[] } };
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0]!.text).toMatch(/AGENT_WRITE/);
    const ok = (await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "escribe" } }, true)).body as { result: { content: { text: string }[] } };
    expect(ok.result.content[0]!.text).toBe("hecho");
  });
  it("métodos desconocidos, lotes y basura", async () => {
    expect((await call({ jsonrpc: "2.0", id: 5, method: "nope" })).body).toMatchObject({ error: { code: -32601 } });
    expect((await call("hola")).body).toMatchObject({ error: { code: -32600 } });
    const batch = await call([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }]);
    expect(batch.body).toEqual([{ jsonrpc: "2.0", id: 1, result: {} }]);
    expect((await call([])).status).toBe(400);
  });
});
