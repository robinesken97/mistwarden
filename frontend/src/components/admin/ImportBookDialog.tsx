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
 */

import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import CheckChip from '@/components/ui/CheckChip';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import type { BookImportBody, BookImportReport, LibraryEdition } from '@/types/librarySources';
import { KIND_LABELS, countOf, type LibraryKind } from './adminLibrary';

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

/** What a report brings: new, changed and unchanged rows; skipped and refused ones are not the book's. */
const found = (r: BookImportReport) => r.counts.imported + r.counts.updated + (r.counts.unchanged ?? 0);

interface Check {
  /** Per file, the kinds it holds. */
  files: Array<{ file: File; kinds: FileKind[] }>;
  /** Per kind, what all files bring and refuse. */
  totals: Array<{ kind: FileKind; found: number; refused: number }>;
  errors: string[];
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

  const sourceTag = tag.trim().toLowerCase();
  const ready = files.length > 0 && TAG.test(sourceTag) && edition !== '';
  // Any change to what would be sent asks for a new check.
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setCheck(null); setError(null); setOff([]); };

  const close = () => {
    if (busy) return;
    setFiles([]); setName(''); setTag(''); setEdition(''); setCheck(null); setError(null); setOff([]);
    onClose();
  };

  const body = async (file: File, dryRun: boolean): Promise<BookImportBody> => ({
    markdown: await file.text(), sourceTag, edition: edition as LibraryEdition, name: name.trim() || undefined, dryRun,
  });

  const runCheck = async () => {
    setBusy('check');
    setError(null);
    const next: Check = { files: [], totals: FILE_KINDS.map((kind) => ({ kind, found: 0, refused: 0 })), errors: [] };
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
        if (found(report) > 0) kinds.push(kind);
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
      setError(apiErrorMessage(err) ?? 'The import stopped part way. Check the book and import again: what was stored is updated in place.');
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
      <div className="flex flex-col gap-4">
        <p className="-mt-2 text-sm text-ink-muted">Markdown files from the book. Creatures, spells, items and options are found in them.</p>
        <label className="flex flex-col gap-1.5 text-sm text-ink-muted">
          Files
          <span className="relative flex min-h-11 items-center justify-between gap-3 rounded-ui border border-ink-muted/30 bg-canvas px-3.5 text-ink focus-within:ring-2 focus-within:ring-brand">
            <span className="truncate">{files.length === 0 ? 'No files chosen' : files.length === 1 ? files[0].name : `${files.length} files chosen`}</span>
            <span className="shrink-0 text-brand-ink">Choose</span>
            <input
              type="file"
              accept=".md,.markdown,text/markdown,text/plain"
              multiple
              onChange={(e) => changed(setFiles)(Array.from(e.target.files ?? []))}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </span>
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm text-ink-muted">
            Book name
            <input value={name} onChange={(e) => changed(setName)(e.target.value)} maxLength={100} className="input-field min-h-11" />
          </label>
          <label className="flex flex-col gap-1.5 text-sm text-ink-muted">
            Tag
            <input
              value={tag}
              onChange={(e) => changed(setTag)(e.target.value)}
              maxLength={32}
              aria-invalid={tag !== '' && !TAG.test(sourceTag)}
              aria-describedby="import-book-tag-help"
              className="input-field min-h-11 uppercase"
            />
          </label>
        </div>
        {tag !== '' && !TAG.test(sourceTag) && (
          <p id="import-book-tag-help" className="-mt-2 text-sm text-danger-ink">Letters, digits and dashes, up to 32.</p>
        )}
        <div className="flex flex-col gap-1.5 text-sm text-ink-muted">
          <span aria-hidden="true">Edition</span>
          <p id="import-book-edition-help" className="text-[13px]">Decides which campaigns allow it by default. Required.</p>
          <ChoiceSegments
            label="Edition"
            hideLabel
            value={edition}
            onChange={(v) => changed(setEdition)(v as LibraryEdition)}
            options={[['2014', '2014'], ['2024', '2024']]}
            describedBy="import-book-edition-help"
          />
        </div>
        {check && (
          <div role="status" className="rounded-ui border border-ink/10 bg-canvas px-3.5 py-3 text-sm text-ink">
            {brings.length === 0 ? (
              <p>Nothing in these files can be imported.</p>
            ) : (
              <ul>
                {brings.map((t) => (
                  <li key={t.kind} className="flex min-h-11 items-center justify-between gap-3 border-t border-ink/10 first:border-t-0">
                    <span>
                      <span className="font-semibold tabular-nums">{countOf(t.kind, t.found)}</span>
                      {t.refused > 0 && <span className="text-danger-ink">, {t.refused} refused</span>}
                    </span>
                    {t.found > 0 && (
                      <CheckChip
                        checked={!off.includes(t.kind)}
                        onChange={(e) => setOff((o) => (e.target.checked ? o.filter((k) => k !== t.kind) : [...o, t.kind]))}
                        aria-label={`Import ${KIND_LABELS[t.kind].toLowerCase()}`}
                        className="w-20 justify-start!"
                      >
                        <span className="flex-1 text-center">{off.includes(t.kind) ? 'Off' : 'On'}</span>
                      </CheckChip>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {check.errors.map((e) => <p key={e} className="mt-1 text-danger-ink">{e}</p>)}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      </div>
    </Modal>
  );
}
