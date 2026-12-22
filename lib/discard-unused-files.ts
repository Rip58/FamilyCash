import "server-only";
import { db } from "@/lib/db";
import { deleteStoredFiles } from "@/lib/storage";
import { isSafePathname } from "@/lib/upload-rules";

/** Borra únicamente archivos que no pertenecen a ningún registro. El llamante debe autorizar primero. */
export async function discardUnusedFiles(input: unknown): Promise<void> {
  const names = Array.isArray(input) ? input.filter((n): n is string => typeof n === "string" && isSafePathname(n)) : [];
  if (!names.length) return;
  const [notes, planograms, steps] = await Promise.all([
    db.nightNotePhoto.findMany({ where: { pathname: { in: names } }, select: { pathname: true } }),
    db.planogramPhoto.findMany({ where: { pathname: { in: names } }, select: { pathname: true } }),
    db.protocolStep.findMany({ where: { photoPathname: { in: names } }, select: { photoPathname: true } }),
  ]);
  const used = new Set([...notes.map((n) => n.pathname), ...planograms.map((n) => n.pathname), ...steps.map((n) => n.photoPathname)]);
  await deleteStoredFiles(names.filter((n) => !used.has(n)));
}
