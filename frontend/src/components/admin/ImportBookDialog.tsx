// Added for Mistwarden on 2026-12-11.
/**
 * Import book: a book's Markdown files under one tag, name and edition.
 * "Check import" sends each file to every Markdown import as a dry run and
 * shows what each kind would bring; "Import" then sends each file only to
 * the imports that found something in it, one after another, as the server
 * takes them under a lock. The feat reader takes any run of headings, so a
 * file in which another kind is found brings no feats; each kind found can
 * also be switched off before the import. Classes come as JSON (POST /api/classes/import),
 * so no file here holds them.
 *
 * Added for Mistwarden on 2026-12-18: the check lists every warning the
 * readers give (a text that stops mid-sentence or is empty, a word that looks
 * split, stray characters, a field read from an entry's text or missing), and
 * entries the tag already holds are kept as stored unless "Replace entries
 * this tag already holds" is on, since they may have been corrected by hand.
 */

import { useState } from 'react';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import type { BookImportBody, BookImportReport, LibraryEdition } from '@/types/librarySources';
import { KIND_LABELS, countOf, type LibraryKind } from './adminLibrary';
import { OnOff, FieldLabel } from '@/components/ui/SettingsBlocks';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import { BookUp } from 'lucide-react';

type FileKind = Extract<LibraryKind, 'creatures' | 'spells' | 'items' | 'species' | 'backgrounds' | 'feats'>;
const FILE_KINDS: readonly FileKind[] = ['creatures', 'spells', 'items', 'species', 'backgrounds', 'feats'];

const IMPORTS: Record<FileKind, (body: BookImportBody) => Promise<BookImportReport>> = {
  creatures: (body) => api.importCreatureMarkdown(body),
  spells: (body) => api.importSpellMarkdown(body),
  items: (body) => api.importItemMarkdown(body),
  species: (body) => api.importOptionMarkdown('species', body),
  backgrounds: (body) => api.importOptionMarkdown('backgrounds', body),
  feats: (body) => api.importOptionMarkdown('feats', body),
};

const TAG = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** What a report brings: new, changed, unchanged and kept rows; skipped and refused ones are not the book's. */
const found = (r: BookImportReport) => r.counts.imported + r.counts.updated + (r.counts.unchanged ?? 0) + (r.counts.kept ?? 0);
/** The most warnings the check shows; the rest are counted. */
const MAX_WARNINGS_SHOWN = 300;

interface Check {
  /** Per file, the kinds it holds. */
  files: Array<{ file: File; kinds: FileKind[] }>;
  /** Per kind, what all files bring and refuse, and how many entries the tag holds already are kept as stored. */
  totals: Array<{ kind: FileKind; found: number; refused: number; kept: number; described: number }>;
  errors: string[];
  /** Every warning of the rows read, as "file, line, name: warning". */
  warnings: string[];
}

export default function ImportBookDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: (summary: string) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [edition, setEdition] = useState<LibraryEdition | ''>('');
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Kinds found that the admin switched off. */
  const [off, setOff] = useState<FileKind[]>([]);
  /** Overwrite entries the tag already holds; off keeps them as stored. */
  const [replace, setReplace] = useState(false);

  const sourceTag = tag.trim().toLowerCase();
  const ready = files.length > 0 && TAG.test(sourceTag) && edition !== '';
  // Any change to what would be sent asks for a new check.
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setCheck(null); setError(null); setOff([]); };

  const close = () => {
    if (busy) return;
    setFiles([]); setName(''); setTag(''); setEdition(''); setCheck(null); setError(null); setOff([]); setReplace(false);
    onClose();
  };

  const body = async (file: File, dryRun: boolean): Promise<BookImportBody> => ({
    markdown: await file.text(), sourceTag, edition: edition as LibraryEdition, name: name.trim() || undefined, dryRun,
    ...(replace && { replaceExisting: true }),
  });

  const runCheck = async () => {
    setBusy('check');
    setError(null);
    const next: Check = { files: [], totals: FILE_KINDS.map((kind) => ({ kind, found: 0, refused: 0, kept: 0, described: 0 })), errors: [], warnings: [] };
    for (const file of files) {
      const reports = new Map<FileKind, BookImportReport>();
      for (const kind of FILE_KINDS) {
        try {
          reports.set(kind, await IMPORTS[kind](await body(file, true)));
        } catch (err) {
          next.errors.push(`${file.name}, ${kind}: ${apiErrorMessage(err) ?? 'could not be read'}`);
        }
      }
      const other = [...reports].some(([kind, r]) => kind !== 'feats' && found(r) > 0);
      if (other) reports.delete('feats');
      const kinds: FileKind[] = [];
      for (const [kind, report] of reports) {
        const total = next.totals.find((t) => t.kind === kind)!;
        total.found += found(report);
        total.refused += report.counts.errors;
        total.kept += report.counts.kept ?? 0;
        total.described += report.counts.descriptions ?? 0;
        if (found(report) > 0) kinds.push(kind);
        if (found(report) === 0 && report.counts.errors === 0) continue;
        for (const row of report.rows ?? []) {
          for (const w of row.warnings ?? []) next.warnings.push(`${file.name}${row.line ? `, line ${row.line}` : ''}, ${row.name}: ${w}`);
        }
      }
      next.files.push({ file, kinds });
    }
    setCheck(next);
    setBusy(null);
  };

  const runImport = async () => {
    if (!check) return;
    setBusy('import');
    setError(null);
    const stored = new Map<FileKind, number>();
    try {
      for (const { file, kinds } of check.files) {
        for (const kind of kinds.filter((k) => !off.includes(k))) {
          const report = await IMPORTS[kind](await body(file, false));
          stored.set(kind, (stored.get(kind) ?? 0) + found(report));
        }
      }
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The import stopped part way. Check the book and import again: what was stored is kept, or replaced if Replace is on.');
      setBusy(null);
      onImported('');
      return;
    }
    setBusy(null);
    onImported([...stored].map(([kind, n]) => countOf(kind, n)).join(', '));
    close();
  };

  const brings = check?.totals.filter((t) => t.found > 0 || t.refused > 0) ?? [];
  const nothing = check !== null && check.files.every((f) => f.kinds.every((k) => off.includes(k)));

  return (
    <Modal
      icon={BookUp}
      open={open}
      onClose={close}
      title="Import book"
      size="lg"
      closeDisabled={busy !== null}
      phoneSheet
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy !== null}>Cancel</Button>
          {check && !nothing
            ? <Button onClick={() => void runImport()} loading={busy === 'import'} disabled={busy !== null}>Import</Button>
            : <Button onClick={() => void runCheck()} loading={busy === 'check'} disabled={!ready || busy !== null}>Check import</Button>}
        </>
      }
    >
      <ModalLead>Markdown files from the book. Creatures, spells, items and options are found in them.</ModalLead>
      {/* Fields 24 px apart, a field's last ink to the next label, labels 14/600 in full ink (rules §1, Robin 16.12.). */}
      <BlockStack className="pb-2">
        <Block>
          <FieldLabel htmlFor="import-book-files">Files</FieldLabel>
          <span className="relative flex min-h-11 items-center justify-between gap-3 rounded-ui border border-ink-muted/30 bg-canvas px-3 text-sm text-ink focus-within:ring-2 focus-within:ring-brand">
            <span className="truncate">{files.length === 0 ? 'No files chosen' : files.length === 1 ? files[0].name : `${files.length} files chosen`}</span>
            <span className="shrink-0 text-brand-ink">Choose</span>
            <input
              id="import-book-files"
              type="file"
              accept=".md,.markdown,text/markdown,text/plain"
              multiple
              onChange={(e) => changed(setFiles)(Array.from(e.target.files ?? []))}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </span>
        </Block>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <Block>
            <FieldLabel htmlFor="import-book-name">Book name</FieldLabel>
            <input id="import-book-name" value={name} onChange={(e) => changed(setName)(e.target.value)} maxLength={100} className="input-field min-h-11" />
          </Block>
          <Block>
            <FieldLabel htmlFor="import-book-tag">Tag</FieldLabel>
            <input
              id="import-book-tag"
              value={tag}
              onChange={(e) => changed(setTag)(e.target.value)}
              maxLength={32}
              aria-invalid={tag !== '' && !TAG.test(sourceTag)}
              aria-describedby="import-book-tag-help"
              className="input-field min-h-11"
            />
            {tag !== '' && !TAG.test(sourceTag) && <Hint id="import-book-tag-help" className="text-danger-ink!">Letters, digits and dashes, up to 32.</Hint>}
          </Block>
        </div>
        <Block>
          <FieldLabel as="div"><span aria-hidden="true">Edition</span></FieldLabel>
          <ChoiceSegments
            label="Edition"
            hideLabel
            value={edition}
            onChange={(v) => changed(setEdition)(v as LibraryEdition)}
            options={[['2014', '2014'], ['2024', '2024']]}
            describedBy="import-book-edition-help"
          />
          <Hint id="import-book-edition-help">Decides which campaigns allow it by default. Required.</Hint>
        </Block>
        {/* -my-3 takes back the row's own 12 px of air each side: the BlockStack's 24 between fields counts from the row's ink. */}
        <div className="-my-3">
          <Row
            title="Replace entries this tag already holds"
            line="Off: they stay as stored, only a missing description is added."
            lineId="import-book-replace-help"
            trailing={<OnOff label="Replace entries this tag already holds" checked={replace} onChange={changed(setReplace)} describedBy="import-book-replace-help" />}
          />
        </div>
        {check && (
          <div role="status" className="text-sm text-ink">
            {brings.length === 0 ? (
              <p>Nothing in these files can be imported.</p>
            ) : (
              <ul>
                {brings.map((t) => (
                  <li key={t.kind} className="flex min-h-11 items-center justify-between gap-3 border-t border-hairline first:border-t-0">
                    <span>
                      <span className="font-semibold tabular-nums">{countOf(t.kind, t.found)}</span>
                      {t.described > 0 && <span className="text-ink-muted">, {t.described} with a description</span>}
                      {t.kept > 0 && <span className="text-ink-muted">, {t.kept} kept as stored</span>}
                      {t.refused > 0 && <span className="text-danger-ink">, {t.refused} refused</span>}
                    </span>
                    {t.found > 0 && (
                      <OnOff
                        label={`Import ${KIND_LABELS[t.kind].toLowerCase()}`}
                        checked={!off.includes(t.kind)}
                        onChange={(on) => setOff((o) => (on ? o.filter((k) => k !== t.kind) : [...o, t.kind]))}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {check.errors.map((e) => <p key={e} className="mt-1 text-danger-ink">{e}</p>)}
            {check.warnings.length > 0 && (
              <details className="mt-2 border-t border-hairline">
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
                  {check.warnings.length === 1 ? '1 warning to check' : `${check.warnings.length} warnings to check`}
                </summary>
                <ul className="max-h-64 overflow-y-auto text-[13px] text-ink-muted">
                  {check.warnings.slice(0, MAX_WARNINGS_SHOWN).map((w, i) => <li key={i} className="py-1 break-words">{w}</li>)}
                </ul>
                {check.warnings.length > MAX_WARNINGS_SHOWN && (
                  <p className="mt-1 text-[13px] text-ink-muted">And {check.warnings.length - MAX_WARNINGS_SHOWN} more.</p>
                )}
              </details>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      </BlockStack>
    </Modal>
  );
}
