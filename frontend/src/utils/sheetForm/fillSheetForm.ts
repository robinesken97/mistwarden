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
import type { DerivedAttack } from '@/utils/rules/effects';
import { sheetFormFieldNames, sheetFormValues, splitText } from './sheetFormFields';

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

const MIN_BOX_SIZE = 6;

/**
 * Whether a text fits a multi-line box at a size. Viewers pad a box more than
 * its border and start the first line about a line down: checked against
 * macOS Preview, whose Helvetica runs about 6 % wider than pdf-lib measures it
 * and which pads 4 pt a side: lines are measured 10 % short, 1.3 leading,
 * half a line on top and 4 pt kept free.
 */
function fitsBox(text: string, font: PDFFont, size: number, rect: { width: number; height: number }): boolean {
  return (wrappedLines(text, font, size, rect.width * 0.9 - 8) * 1.3 + 0.6) * size + 4 <= rect.height;
}

/** The longest head of a text, cut at a space or line break, that fits a box at the smallest size; and the rest. */
export function cutToBox(text: string, font: PDFFont, rect: { width: number; height: number }): [string, string] {
  if (fitsBox(text, font, MIN_BOX_SIZE, rect)) return [text, ''];
  let low = 0;
  let high = text.length;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (fitsBox(splitText(text, mid)[0], font, MIN_BOX_SIZE, rect)) low = mid; else high = mid;
  }
  return splitText(text, low);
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
    for (let size = 8; size > MIN_BOX_SIZE; size -= 0.5) if (fitsBox(text, font, size, rect)) return size;
    return MIN_BOX_SIZE;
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

export async function fillSheetForm(formBytes: ArrayBuffer | Uint8Array, data: FifthEditionCharacterData, derived: readonly DerivedAttack[] = [], featureTexts: ReadonlyArray<string | null | undefined> = []): Promise<FilledSheetForm> {
  const { PDFDocument, PDFTextField, PDFCheckBox, StandardFonts, rgb } = await loadPdfLib();
  const doc = await PDFDocument.load(formBytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const fields = fieldsByName(form);
  const values = sheetFormValues(data, derived, featureTexts);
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
    let shown = max !== undefined && drawn.length > max ? drawn.slice(0, max) : drawn;
    const rect = field.acroField.getWidgets()[0]?.getRectangle();
    if (field.isMultiline() && rect) {
      // What the box cannot hold even at the smallest size goes first on the added pages, so nothing is lost.
      const [fits, rest] = cutToBox(shown, font, rect);
      if (rest) {
        shown = fits;
        const title = `${values.titles[name] ?? name} (continued)`;
        const section = values.overflow.find((o) => o.title === title);
        if (section) section.text = `${rest}\n${section.text}`;
        else values.overflow.unshift({ title, text: rest });
      }
    }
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
