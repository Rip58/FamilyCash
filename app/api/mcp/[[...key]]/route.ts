import { mcpNotAllowed, mcpPost } from "@/lib/agent/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ key?: string[] }> };
const keyOf = async (ctx: Ctx) => (await ctx.params).key?.[0] ?? null;

/**
 * Servidor MCP del asistente (Claude). El proxy lo deja pasar sin sesión: aquí se exige `AGENT_TOKEN`, en
 * `Authorization: Bearer …`, en `x-api-key` o como último trozo de la dirección (`/api/mcp/<token>`, para conectores
 * que no dejan poner cabeceras). Sin `AGENT_TOKEN` configurado, responde 404.
 */
export async function POST(req: Request, ctx: Ctx) {
  return mcpPost(req, await keyOf(ctx));
}
export async function GET(req: Request, ctx: Ctx) {
  return mcpNotAllowed(req, await keyOf(ctx));
}
export async function DELETE(req: Request, ctx: Ctx) {
  return mcpNotAllowed(req, await keyOf(ctx));
}
