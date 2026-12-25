/**
 * Entrada HTTP común del asistente (rutas /api/mcp y /api/agent): autentica con el token del asistente y ejecuta.
 * Sin `AGENT_TOKEN` la ruta responde 404, como si no existiera. Solo servidor.
 */
import "server-only";
import { NextResponse } from "next/server";
import { agentWriteEnabled, authorizeAgent } from "./auth";
import { type McpContext, handleRpcBody, runTool } from "./mcp";
import { AGENT_INSTRUCTIONS, AGENT_TOOLS } from "./tools";

const MAX_BODY = 100_000;
const NO_STORE = { "Cache-Control": "no-store" };

export function agentContext(): McpContext {
  return {
    tools: AGENT_TOOLS,
    writeEnabled: agentWriteEnabled(),
    serverName: "familycash",
    version: "1.0.0",
    instructions: AGENT_INSTRUCTIONS,
  };
}

/** `null` = autorizado; si no, la respuesta de rechazo. */
function reject(req: Request, pathKey?: string | null): NextResponse | null {
  const auth = authorizeAgent(req.headers, pathKey);
  if (auth === "ok") return null;
  if (auth === "disabled") return new NextResponse("No encontrado", { status: 404, headers: NO_STORE });
  console.warn("[agent] petición rechazada: token no válido");
  return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: { ...NO_STORE, "WWW-Authenticate": 'Bearer realm="familycash"' } });
}

async function readJson(req: Request): Promise<{ ok: true; value: unknown } | { ok: false; res: NextResponse }> {
  const text = await req.text();
  if (text.length > MAX_BODY) return { ok: false, res: NextResponse.json({ error: "Petición demasiado grande" }, { status: 413, headers: NO_STORE }) };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return {
      ok: false,
      res: NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON no válido" } }, { status: 400, headers: NO_STORE }),
    };
  }
}

/** POST de MCP (JSON-RPC). */
export async function mcpPost(req: Request, pathKey?: string | null): Promise<NextResponse> {
  const denied = reject(req, pathKey);
  if (denied) return denied;
  const body = await readJson(req);
  if (!body.ok) return body.res;
  const { status, body: out } = await handleRpcBody(body.value, agentContext());
  return out === null ? new NextResponse(null, { status, headers: NO_STORE }) : NextResponse.json(out, { status, headers: NO_STORE });
}

/** GET/DELETE de MCP: no hay flujo de servidor ni sesiones. */
export function mcpNotAllowed(req: Request, pathKey?: string | null): NextResponse {
  const denied = reject(req, pathKey);
  if (denied) return denied;
  return new NextResponse("Usa POST", { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}

/** POST `{ tool, args }` → texto del resultado (para probar con curl o desde un script). */
export async function agentPost(req: Request): Promise<NextResponse> {
  const denied = reject(req);
  if (denied) return denied;
  const body = await readJson(req);
  if (!body.ok) return body.res;
  const v = body.value as { tool?: unknown; args?: unknown } | null;
  if (!v || typeof v.tool !== "string") return NextResponse.json({ error: "Falta `tool`" }, { status: 400, headers: NO_STORE });
  const result = await runTool(agentContext(), v.tool, v.args);
  return NextResponse.json(result, { status: result.isError ? 422 : 200, headers: NO_STORE });
}
