/**
 * Servidor MCP mínimo (JSON-RPC 2.0 sobre HTTP, sin estado) para que Claude use las herramientas del asistente desde
 * la app del móvil o desde Claude Code. Solo hacen falta `initialize`, `tools/list`, `tools/call` y `ping`; sin sesión
 * ni streaming (cada POST se responde con un JSON). Puro: las herramientas se le dan como parámetro.
 */
import { z } from "zod";

/** Error con un mensaje pensado para que Claude (y el usuario) lo lean: se devuelve como resultado, no como fallo. */
export class AgentError extends Error {}

export interface AgentTool {
  name: string;
  description: string;
  schema: z.ZodType;
  /** Cambia datos: solo se ofrece (y se acepta) si `AGENT_WRITE=1`. */
  write?: boolean;
  run(args: never): Promise<unknown>;
}

export interface McpContext {
  tools: AgentTool[];
  writeEnabled: boolean;
  serverName: string;
  version: string;
  instructions: string;
}

export const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

type Id = string | number | null;
interface RpcRequest {
  jsonrpc: "2.0";
  id?: Id;
  method: string;
  params?: Record<string, unknown>;
}
export interface RpcResponse {
  jsonrpc: "2.0";
  id: Id;
  result?: unknown;
  error?: { code: number; message: string };
}

const ok = (id: Id, result: unknown): RpcResponse => ({ jsonrpc: "2.0", id, result });
const err = (id: Id, code: number, message: string): RpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

const visible = (ctx: McpContext): AgentTool[] => ctx.tools.filter((t) => !t.write || ctx.writeEnabled);

export function toolDefinition(t: AgentTool) {
  const { $schema: _omit, ...inputSchema } = z.toJSONSchema(t.schema, { io: "input" }) as Record<string, unknown>;
  void _omit;
  return { name: t.name, description: t.description, inputSchema };
}

function textResult(value: unknown, isError = false) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return { content: [{ type: "text" as const, text }], ...(isError ? { isError: true } : {}) };
}

/** Ejecuta una herramienta: valida los argumentos y convierte los errores en un resultado legible. */
export async function runTool(ctx: McpContext, name: string, rawArgs: unknown) {
  const tool = visible(ctx).find((t) => t.name === name);
  if (!tool) {
    const exists = ctx.tools.some((t) => t.name === name);
    return textResult(
      exists ? "Esa herramienta cambia datos y está desactivada (falta AGENT_WRITE=1 en el servidor)." : `No existe la herramienta «${name}».`,
      true,
    );
  }
  const parsed = tool.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "(argumentos)"}: ${i.message}`).join("; ");
    return textResult(`Argumentos no válidos — ${detail}`, true);
  }
  try {
    return textResult(await tool.run(parsed.data as never));
  } catch (e) {
    if (e instanceof AgentError) return textResult(e.message, true);
    console.error(`[agent] fallo en ${name}`, e);
    return textResult("Ha habido un error interno al consultar los datos. Inténtalo de nuevo.", true);
  }
}

async function handleOne(msg: unknown, ctx: McpContext): Promise<RpcResponse | null> {
  if (!msg || typeof msg !== "object" || (msg as RpcRequest).jsonrpc !== "2.0" || typeof (msg as RpcRequest).method !== "string") {
    return err(null, -32600, "Petición no válida.");
  }
  const req = msg as RpcRequest;
  const isNotification = req.id === undefined;
  const id = req.id ?? null;
  switch (req.method) {
    case "initialize": {
      const asked = typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : "";
      const protocolVersion = (SUPPORTED_PROTOCOLS as readonly string[]).includes(asked) ? asked : SUPPORTED_PROTOCOLS[0];
      return ok(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: ctx.serverName, version: ctx.version },
        instructions: ctx.instructions,
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: visible(ctx).map(toolDefinition) });
    case "tools/call": {
      const name = typeof req.params?.name === "string" ? req.params.name : "";
      return ok(id, await runTool(ctx, name, req.params?.arguments));
    }
    default:
      // Las notificaciones (notifications/initialized, cancelled…) no llevan respuesta.
      if (isNotification || req.method.startsWith("notifications/")) return null;
      return err(id, -32601, `Método no soportado: ${req.method}`);
  }
}

/** Cuerpo de un POST: un mensaje o un lote. `body: null` = sin contenido (202). */
export async function handleRpcBody(
  payload: unknown,
  ctx: McpContext,
): Promise<{ status: number; body: RpcResponse | RpcResponse[] | null }> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) return { status: 400, body: err(null, -32600, "Lote vacío.") };
    const out = (await Promise.all(payload.map((m) => handleOne(m, ctx)))).filter((r): r is RpcResponse => r !== null);
    return out.length > 0 ? { status: 200, body: out } : { status: 202, body: null };
  }
  const res = await handleOne(payload, ctx);
  return res ? { status: 200, body: res } : { status: 202, body: null };
}
