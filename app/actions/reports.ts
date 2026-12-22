"use server";

/** Fotos subidas que no llegaron a guardarse. */
import { discardUnusedFiles } from "@/lib/discard-unused-files";
import { authorizeOwnerOrGuest } from "@/lib/guest-server";

/**
 * Descarta fotos subidas que no llegaron a guardarse (nota, lineal o paso de protocolo): el usuario las quitó o
 * cerró el formulario. Nunca toca archivos que ya pertenecen a un registro.
 */
export async function discardUploadedFiles(input: { pathnames: string[] }): Promise<{ ok: true }> {
  await authorizeOwnerOrGuest();
  await discardUnusedFiles(input?.pathnames);
  return { ok: true };
}
