"use server";

/** Server Actions de LA nota (NightNote): crear/editar con fotos, borrar, tarea hecha y limpieza de fotos antiguas. */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fromDbDate, operationalToday, toDbDate } from "@/lib/dates";
import { authorizeNight, authorizeOwnerOrGuest, logGuest } from "@/lib/guest-server";
import { requireOwner } from "@/lib/session";
import { db } from "@/lib/db";
import { noteTypeToDb } from "@/lib/notes";
import { type SaveNoteInput, saveNoteSchema } from "@/lib/notes-schema";
import { getSettings } from "@/lib/queries";
import { purgeCutoff } from "@/lib/report-format";
import { deleteStoredFiles } from "@/lib/storage";
import { discardUnusedFiles } from "@/lib/discard-unused-files";
import { MAX_PHOTOS_PER_NOTE } from "@/lib/upload-rules";

export type NoteActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const idSchema = z.string().min(1).max(64);

function revalidate() {
  revalidatePath("/hoy", "layout");
  revalidatePath("/turno");
  revalidatePath("/informe", "layout");
  revalidatePath("/semana", "layout");
  revalidatePath("/ajustes", "layout");
}

/** Fotos subidas de una nota que al final no se guarda: fuera del almacenamiento. */
async function discardPhotos(input: unknown) {
  await authorizeOwnerOrGuest();
  const photos = (input as { photos?: { pathname?: unknown }[] } | null)?.photos;
  if (!Array.isArray(photos)) return;
  const names = photos
    .map((x) => x?.pathname)
    .filter((n): n is string => typeof n === "string" && n.startsWith("reports/") && !n.includes(".."));
  if (names.length) await discardUnusedFiles(names);
}

async function checkRefs(d: { employeeIds: string[]; departmentId: string | null; sectionId: string | null }) {
  const [e, dep, s] = await Promise.all([
    d.employeeIds.length ? db.employee.count({ where: { id: { in: d.employeeIds } } }).then((n) => n === d.employeeIds.length) : true,
    d.departmentId ? db.department.findUnique({ where: { id: d.departmentId }, select: { id: true } }) : true,
    d.sectionId ? db.section.findUnique({ where: { id: d.sectionId }, select: { id: true } }) : true,
  ]);
  if (!e) return "Empleado no encontrado.";
  if (!dep) return "Departamento no encontrado.";
  if (!s) return "Sección no encontrada.";
  return null;
}

/** Crea o edita una nota. `photos` son fotos nuevas que se añaden a las que ya tenga. */
export async function saveNote(input: SaveNoteInput): Promise<NoteActionResult<{ id: string }>> {
  const p = saveNoteSchema.safeParse(input);
  if (!p.success) {
    await discardPhotos(input);
    return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  }
  const { id, date, type, photos, sign, employeeIds: ids, employeeId: oneId, ...rest0 } = p.data;
  const employeeIds = [...new Set(ids ?? (oneId ? [oneId] : []))];
  // El compañero (enlace sin contraseña) solo apunta en la noche en curso.
  const who = await authorizeNight(date);
  const refErr = await checkRefs({ ...rest0, employeeIds });
  const rest = { ...rest0, employeeId: employeeIds[0] ?? null, extraEmployeeIds: employeeIds.slice(1) };
  if (refErr) {
    await discardPhotos(p.data);
    return fail(refErr);
  }
  const { kind, category } = noteTypeToDb(type);
  // Firma: solo en notificaciones y de uno de los empleados de la nota.
  if (sign && (type !== "NOTIFICATION" || !employeeIds.includes(sign.signedById))) {
    await discardPhotos(p.data);
    return fail("La firma tiene que ser de un empleado de la notificación.");
  }
  const signFields = sign
    ? { signature: sign.signature, agreement: sign.agreement, signedAt: new Date(), signedById: sign.signedById }
    : null;
  const NO_SIGN = { signature: null, agreement: null, signedAt: null, signedById: null };
  const fields = { date: toDbDate(date), kind, category, ...rest };
  try {
    if (!id) {
      const n = await db.nightNote.create({
        data: { ...fields, ...(signFields ?? {}), byGuest: who === "guest", photos: { create: photos.map((ph, i) => ({ ...ph, sortOrder: i })) } },
        select: { id: true },
      });
      revalidate();
      if (who === "guest") await logGuest(date, `${type === "NOTIFICATION" ? "Notificación" : "Nota"}: ${rest.text.slice(0, 120)}${sign ? " (firmada)" : ""}${photos.length ? ` (📷 ${photos.length})` : ""}`);
      return { ok: true, id: n.id };
    }
    const prev = await db.nightNote.findUnique({ where: { id }, include: { photos: { select: { sortOrder: true } } } });
    if (!prev) {
      await discardPhotos(p.data);
      return fail("La nota ya no existe.");
    }
    // Editar una nota de otra noche: solo el dueño.
    await authorizeNight(fromDbDate(prev.date));
    if (prev.photos.length + photos.length > MAX_PHOTOS_PER_NOTE) {
      await discardPhotos(p.data);
      return fail(`Máximo ${MAX_PHOTOS_PER_NOTE} fotos por nota.`);
    }
    // La firma vale para lo que se firmó: si cambia el texto, las personas o deja de ser notificación, se borra.
    const sameWho = prev.employeeId === (employeeIds[0] ?? null) && prev.extraEmployeeIds.join(",") === employeeIds.slice(1).join(",");
    const keepSignature = type === "NOTIFICATION" && prev.text === rest.text && sameWho;
    const start = prev.photos.reduce((m, x) => Math.max(m, x.sortOrder + 1), 0);
    await db.nightNote.update({
      where: { id },
      data: {
        ...fields,
        // Si deja de ser tarea, ya no tiene «hecha».
        ...(kind === "INFO" ? { doneAt: null } : {}),
        ...(signFields ?? (keepSignature ? {} : NO_SIGN)),
        photos: { create: photos.map((ph, i) => ({ ...ph, sortOrder: start + i })) },
      },
    });
    revalidate();
    if (who === "guest") await logGuest(date, `Nota editada: ${rest.text.slice(0, 120)}`);
    return { ok: true, id };
  } catch (e) {
    console.error(e);
    await discardPhotos(p.data);
    return fail("No se pudo guardar. Inténtalo de nuevo.");
  }
}

/** Borra una nota y sus fotos. */
export async function deleteNote(id: string): Promise<NoteActionResult> {
  const p = idSchema.safeParse(id);
  if (!p.success) return fail("Datos no válidos.");
  const note = await db.nightNote.findUnique({ where: { id: p.data }, include: { photos: { select: { pathname: true } } } });
  if (!note) return { ok: true };
  const who = await authorizeNight(fromDbDate(note.date));
  await db.nightNote.delete({ where: { id: note.id } });
  if (who === "guest") await logGuest(fromDbDate(note.date), `Nota borrada: ${note.text.slice(0, 120)}`);
  await deleteStoredFiles(note.photos.map((x) => x.pathname));
  revalidate();
  return { ok: true };
}

/** Quita una foto ya guardada de una nota. */
export async function deleteNotePhoto(photoId: string): Promise<NoteActionResult> {
  const p = idSchema.safeParse(photoId);
  if (!p.success) return fail("Datos no válidos.");
  const photo = await db.nightNotePhoto.findUnique({ where: { id: p.data }, include: { note: { select: { date: true } } } });
  if (!photo) return fail("La foto ya no existe.");
  await authorizeNight(fromDbDate(photo.note.date));
  await db.nightNotePhoto.delete({ where: { id: photo.id } });
  await deleteStoredFiles([photo.pathname]);
  revalidate();
  return { ok: true };
}

/** Marca una tarea como hecha o pendiente. */
export async function setNoteDone(input: { id: string; done: boolean }): Promise<NoteActionResult> {
  const p = z.object({ id: idSchema, done: z.boolean() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const note = await db.nightNote.findUnique({ where: { id: p.data.id }, select: { date: true, text: true } });
  if (!note) return { ok: true };
  const who = await authorizeNight(fromDbDate(note.date));
  await db.nightNote.updateMany({ where: { id: p.data.id, kind: "TASK" }, data: { doneAt: p.data.done ? new Date() : null } });
  if (who === "guest") await logGuest(fromDbDate(note.date), `Tarea ${p.data.done ? "hecha" : "pendiente"}: ${note.text.slice(0, 120)}`);
  revalidate();
  return { ok: true };
}

/** Borra las FOTOS (no el texto) de las notas de noches anteriores a hace N meses. */
export async function purgeOldNotePhotos(input: { months: number }): Promise<NoteActionResult<{ photos: number }>> {
  await requireOwner();
  const p = z.object({ months: z.number().int().min(1).max(120) }).safeParse(input);
  if (!p.success) return fail("Indica un número de meses válido (1–120).");
  const settings = await getSettings();
  const cutoff = purgeCutoff(operationalToday(new Date(), settings.dayRolloverHour), p.data.months);
  const old = await db.nightNotePhoto.findMany({
    where: { note: { date: { lt: toDbDate(cutoff) } } },
    select: { id: true, pathname: true },
  });
  if (old.length === 0) return { ok: true, photos: 0 };
  await db.nightNotePhoto.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
  await deleteStoredFiles(old.map((x) => x.pathname));
  revalidate();
  return { ok: true, photos: old.length };
}
