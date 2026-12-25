/**
 * Acceso del asistente (Claude) a los datos: autenticación con un token propio, distinto de la contraseña de la app.
 * Puro (sin BD ni Next) para poder probarlo. Si `AGENT_TOKEN` no existe (o es corto), el acceso está APAGADO.
 */
import { createHash, timingSafeEqual } from "node:crypto";

/** Un token más corto se considera no configurado: no se acepta nada. */
export const MIN_TOKEN_LENGTH = 32;

type Env = Record<string, string | undefined>;

export function agentToken(env: Env = process.env): string | null {
  const t = env.AGENT_TOKEN?.trim();
  return t && t.length >= MIN_TOKEN_LENGTH ? t : null;
}

/** Con `AGENT_WRITE=1` el asistente puede cambiar el planning (con vista previa y confirmación). Si no, solo lee. */
export function agentWriteEnabled(env: Env = process.env): boolean {
  return env.AGENT_WRITE?.trim() === "1";
}

/** Comparación en tiempo constante (se comparan resúmenes SHA-256, que siempre miden lo mismo). */
export function tokensMatch(expected: string, candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(candidate).digest();
  return timingSafeEqual(a, b);
}

/** Credenciales que puede traer una petición: `Authorization: Bearer …`, `x-api-key`, o el último trozo de la URL. */
export function candidateTokens(headers: { get(name: string): string | null }, pathKey?: string | null): string[] {
  const out: string[] = [];
  const bearer = /^Bearer\s+(.+)$/i.exec((headers.get("authorization") ?? "").trim());
  if (bearer?.[1]) out.push(bearer[1].trim());
  const key = headers.get("x-api-key")?.trim();
  if (key) out.push(key);
  if (pathKey) out.push(pathKey.trim());
  return out;
}

export type AgentAuth = "ok" | "disabled" | "denied";

/** `disabled` = no hay token configurado (la ruta debe responder como si no existiera). */
export function authorizeAgent(
  headers: { get(name: string): string | null },
  pathKey?: string | null,
  env: Env = process.env,
): AgentAuth {
  const expected = agentToken(env);
  if (!expected) return "disabled";
  // `some` corta en el primero que coincide; cada comparación es de tiempo constante.
  return candidateTokens(headers, pathKey).some((c) => tokensMatch(expected, c)) ? "ok" : "denied";
}
