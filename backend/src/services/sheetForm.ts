// Added for Mistwarden on 2026-12-06.
/**
 * The instance's sheet form PDF: one fillable 5E character sheet form an
 * administrator uploads, which a 5E sheet's "Print / PDF" fills in the
 * browser. It is kept as one file in the uploads folder (so a backup of the
 * uploads carries it), never in the repository.
 *
 * An upload must be a PDF whose AcroForm has fields; pdf-lib reads it, as a
 * byte search would miss a form catalog inside a compressed object stream.
 */

import fs from 'fs/promises';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { getUploadsDirectory } from '../utils/fileUtils';

/** The largest form accepted: a fillable sheet is well under 1 MB. */
export const SHEET_FORM_MAX_BYTES = 10 * 1024 * 1024;

export function sheetFormPath(): string {
  return path.join(getUploadsDirectory(), 'sheet-form', 'form.pdf');
}

export async function sheetFormExists(): Promise<boolean> {
  return fs.access(sheetFormPath()).then(() => true, () => false);
}

export type SheetFormCheck = { ok: true; fieldCount: number } | { ok: false; message: string };

/** Whether these bytes are a fillable PDF form, and how many fields it has. */
export async function checkSheetForm(bytes: Buffer): Promise<SheetFormCheck> {
  if (bytes.length === 0) return { ok: false, message: 'The file is empty.' };
  if (bytes.length > SHEET_FORM_MAX_BYTES) return { ok: false, message: 'The file is larger than 10 MB.' };
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, message: 'The file is not a PDF.' };
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const fieldCount = doc.getForm().getFields().length;
    if (fieldCount === 0) return { ok: false, message: 'The PDF has no form fields to fill.' };
    return { ok: true, fieldCount };
  } catch {
    // An encrypted PDF lands here too: it could not be filled either.
    return { ok: false, message: 'The PDF could not be read as a fillable form.' };
  }
}

/** Stores a checked form, replacing the one there; written beside it first, so a reader never gets half a file. */
export async function storeSheetForm(bytes: Buffer): Promise<void> {
  const target = sheetFormPath();
  await fs.mkdir(path.dirname(target), { recursive: true });
  const partial = `${target}.${process.pid}.${Date.now()}.part`;
  await fs.writeFile(partial, bytes, { mode: 0o640 });
  await fs.rename(partial, target);
}

export async function removeSheetForm(): Promise<void> {
  await fs.rm(sheetFormPath(), { force: true });
}
