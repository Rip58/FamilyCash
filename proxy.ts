import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const ok = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);

  // Vaciar caché y volver (Forzar actualización): inofensivo, debe funcionar aunque la sesión haya caducado.
  if (pathname === "/api/refresh") return NextResponse.next();
  // Copia diaria (cron de Vercel): se protege en la propia ruta con CRON_SECRET.
  if (pathname === "/api/cron/backup") return NextResponse.next();
  // Asistente (Claude): /api/mcp y /api/agent no usan la sesión; cada ruta exige AGENT_TOKEN (y sin él responde 404).
  if (pathname === "/api/agent" || pathname === "/api/mcp" || pathname.startsWith("/api/mcp/")) return NextResponse.next();
  // Los conectores buscan /.well-known/* (descubrimiento de OAuth): un 404 claro en vez de redirigir a /login.
  if (pathname.startsWith("/.well-known/")) return new NextResponse("No encontrado", { status: 404 });
  // Compañero: /turno (pide su PIN) y la subida de fotos no piden sesión. Cada una (y cada Server Action) comprueba
  // el acceso del compañero y que sea la noche en curso; todo lo demás sigue pidiendo sesión.
  if (pathname === "/turno" || pathname === "/api/upload/photo") return NextResponse.next();
  // Empleados: /vacaciones pide su PIN personal; la página y sus acciones solo dejan ver y tocar sus vacaciones.
  if (pathname === "/vacaciones") return NextResponse.next();
  if (pathname === "/login") {
    if (ok) return NextResponse.redirect(new URL("/hoy", req.url));
    return NextResponse.next();
  }
  if (ok) return NextResponse.next();

  const url = new URL("/login", req.url);
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // Protege todo salvo assets, manifest e iconos.
  matcher: [
    "/((?!_next/static|_next/image|manifest\\.webmanifest|icon|apple-icon|favicon\\.ico|sw\\.js|offline\\.html|.*\\.(?:png|jpg|jpeg|svg|ico|webp|woff2?)$).*)",
  ],
};
