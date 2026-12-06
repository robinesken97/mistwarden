// Added for Mistwarden on 2026-12-06.
/**
 * Fills a fillable 5E character sheet form (the instance's uploaded PDF) with
 * a character, in the browser. pdf-lib is loaded only when a form is filled
 * or counted, so it stays out of the main bundle.
 *
 * Fields are matched by name with surrounding spaces ignored and runs of
 * spaces read as one (forms often carry a stray space in a name). A field the form lacks is skipped; what
 * did not fit in the form goes on plain pages added at the end.
 */

import type { FifthEditionCharacterData } from '@/types/game-systems';
import { sheetFormFieldNames, sheetFormValues } from './sheetFormFields';

type PdfLib = typeof import('pdf-lib');
type PDFForm = import('pdf-lib').PDFForm;
type PDFField = import('pdf-lib').PDFField;
type PDFFont = import('pdf-lib').PDFFont;

const loadPdfLib = (): Promise<PdfLib> => import('pdf-lib');

/** The form's fields by name, trimmed and with runs of spaces as one. */
function fieldsByName(form: PDFForm): Map<string, PDFField> {
  return new Map(form.getFields().map((field) => [field.getName().trim().replace(/\s+/g, ' '), field]));
}

/** Text the standard font can draw: typographic marks as their plain kin, anything else as "?". */
export function drawable(text: string, font: PDFFont): string {
  const known = new Set(font.getCharacterSet());
  const plain = text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/\r\n?/g, '\n');
  return [...plain].map((c) => (c === '\n' || known.has(c.codePointAt(0)!) ? c : '?')).join('');
}

/** How many of a form's fields this mapping fills, of how many it has. */
export async function countMatchedFields(formBytes: ArrayBuffer | Uint8Array): Promise<{ matched: number; total: number }> {
  const { PDFDocument } = await loadPdfLib();
  const doc = await PDFDocument.load(formBytes, { updateMetadata: false });
  const fields = fieldsByName(doc.getForm());
  const ours = new Set(sheetFormFieldNames());
  return { matched: [...fields.keys()].filter((name) => ours.has(name)).length, total: fields.size };
}

/**
 * Sets a text field's font size on the field and on each widget that has its
 * own font entry (a widget's wins). pdf-lib's own setFontSize needs an entry
 * on the field, which many forms leave to the form's default.
 */
function setFontSize(field: import('pdf-lib').PDFTextField, size: number): void {
  const appearance = `/Helv ${size} Tf 0 g`;
  field.acroField.setDefaultAppearance(appearance);
  for (const widget of field.acroField.getWidgets()) {
    if (widget.getDefaultAppearance()) widget.setDefaultAppearance(appearance);
  }
}

/** Lines a text wraps to at a size, word by word, in a box this wide. */
export function wrappedLines(text: string, font: PDFFont, size: number, width: number): number {
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    let line = '';
    lines += 1;
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        lines += 1;
        line = word;
      } else line = next;
    }
  }
  return lines;
}

/**
 * The size a value is drawn at so it fits its box. A one-line field takes the
 * largest size that fits both its height and its width (pdf-lib's own auto size
 * looks at the height only, so "153" in a coin box lost its last digit). A
 * multi-line box starts at 8 pt and shrinks to 6 before its text runs out of
 * the box; what is longer still was already moved to the added pages.
 */
export function fittingSize(field: import('pdf-lib').PDFTextField, text: string, font: PDFFont): number {
  const rect = field.acroField.getWidgets()[0]?.getRectangle();
  if (!rect) return field.isMultiline() ? 8 : 10;
  const inner = Math.max(1, rect.width - 6);
  if (field.isMultiline()) {
    for (let size = 8; size > 6; size -= 0.5) {
      // Viewers pad a box more than its border: 1.3 leading and 6 pt kept free, checked in macOS Preview.
      if (wrappedLines(text, font, size, inner - 2) * size * 1.3 <= rect.height - 6) return size;
    }
    return 6;
  }
  const byHeight = rect.height * 0.7;
  const unit = text ? font.widthOfTextAtSize(text, 1) : 0;
  const size = unit > 0 ? Math.min(byHeight, inner / unit) : byHeight;
  return Math.max(4, Math.floor(size * 2) / 2);
}

export interface FilledSheetForm {
  bytes: Uint8Array;
  /** Fields given a value. */
  filled: number;
  /** Values with no field of that name in this form. */
  skipped: string[];
  /** Pages added for what did not fit. */
  addedPages: number;
}

export async function fillSheetForm(formBytes: ArrayBuffer | Uint8Array, data: FifthEditionCharacterData): Promise<FilledSheetForm> {
  const { PDFDocument, PDFTextField, PDFCheckBox, StandardFonts, rgb } = await loadPdfLib();
  const doc = await PDFDocument.load(formBytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const fields = fieldsByName(form);
  const values = sheetFormValues(data);
  const skipped: string[] = [];
  let filled = 0;

  for (const [name, value] of Object.entries(values.text)) {
    const field = fields.get(name);
    if (!(field instanceof PDFTextField)) {
      skipped.push(name);
      continue;
    }
    // A box of many lines at 8 pt, as BOX_CHARS assumes; one line sized to fit (0 = auto),
    // whatever the form says: a fixed size cuts a long name off, and many fields inherit
    // the form's auto size, which blows a box of many lines up.
    const max = field.getMaxLength();
    const drawn = drawable(value, font);
    const shown = max !== undefined && drawn.length > max ? drawn.slice(0, max) : drawn;
    if (!field.isCombed()) setFontSize(field, fittingSize(field, shown, font));
    field.setText(shown);
    filled += 1;
  }
  for (const name of values.checks) {
    const field = fields.get(name);
    if (!(field instanceof PDFCheckBox)) {
      skipped.push(name);
      continue;
    }
    field.check();
    filled += 1;
  }
  form.updateFieldAppearances(font);

  const addedPages = values.overflow.length > 0 ? addOverflowPages(doc, values.overflow, font, bold, rgb(0.1, 0.1, 0.1)) : 0;
  const bytes = await doc.save();
  return { bytes, filled, skipped, addedPages };
}

/** Plain pages with what did not fit, in the size of the form's first page. */
function addOverflowPages(
  doc: import('pdf-lib').PDFDocument,
  sections: Array<{ title: string; text: string }>,
  font: PDFFont,
  bold: PDFFont,
  color: ReturnType<PdfLib['rgb']>,
): number {
  const first = doc.getPage(0);
  const { width, height } = first.getSize();
  const margin = 48;
  const size = 10;
  const leading = 13;
  let page = doc.addPage([width, height]);
  let pages = 1;
  let y = height - margin;
  const next = () => {
    page = doc.addPage([width, height]);
    pages += 1;
    y = height - margin;
  };
  const wrap = (text: string, f: PDFFont): string[] => text.split('\n').flatMap((paragraph) => {
    const out: string[] = [];
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (f.widthOfTextAtSize(tryLine, size) <= width - 2 * margin) line = tryLine;
      else {
        if (line) out.push(line);
        line = word;
      }
    }
    out.push(line);
    return out;
  });
  for (const section of sections) {
    if (y - 3 * leading < margin) next();
    page.drawText(drawable(section.title, bold), { x: margin, y, size: 12, font: bold, color });
    y -= leading * 1.5;
    for (const line of wrap(drawable(section.text, font), font)) {
      if (y < margin) next();
      page.drawText(line, { x: margin, y, size, font, color });
      y -= leading;
    }
    y -= leading;
  }
  return pages;
}
