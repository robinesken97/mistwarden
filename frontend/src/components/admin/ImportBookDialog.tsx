// Added for Mistwarden on 2026-12-11.
/**
 * Import book: a book's Markdown files under one tag, name and edition.
 * "Check import" sends each file to every Markdown import as a dry run and
 * shows what each kind would bring; "Import" then sends each file only to
 * the imports that found something in it, one after another, as the server
 * takes them under a lock. The feat reader takes any run of headings, so a
 * file in which another kind is found brings no feats, unless it marks them
 * itself ("**Feat: Lantern Keeper**"); each kind found can
 * also be switched off before the import. Classes come as JSON (POST /api/classes/import),
 * so no file here holds them.
 *
 * Added for Mistwarden on 2026-12-18: the check lists every warning the
 * readers give (a text that stops mid-sentence or is empty, a word that looks
 * split, stray characters, a field read from an entry's text or missing), and
 * entries the tag already holds are kept as stored unless "Replace entries
 * this tag already holds" is on, since they may have been corrected by hand.
 */

import { useCallback, useState } from 'react';
import Modal, { ModalLead, OVER_FOOTER } from '@/components/ui/Modal';
import { cn } from '@/utils/cn';
import { IMPORTED_SPELL_PREFIX } from '@/utils/spells';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import type { BookImportBody, BookImportReport, LibraryEdition, LibrarySource } from '@/types/librarySources';
import { KIND_ICONS, KIND_LABELS, countOf, type LibraryKind } from './adminLibrary';
import { ListGroup, ListScroll, PictureGroup, RingSymbol, Value } from '@/components/common/ChangeList';
import { OnOff, FieldLabel } from '@/components/ui/SettingsBlocks';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import { BookUp, FileX, TriangleAlert } from 'lucide-react';
import { useUnsaved } from '@/components/common/useUnsaved';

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
/** The most refused entries, and the most warnings, the check shows with their reason; the rest are counted. */
const MAX_SHOWN = 300;

interface Check {
  /** Per file, the kinds it holds. */
  files: Array<{ file: File; kinds: FileKind[] }>;
  /** Per kind, what all files bring and refuse, and how many entries the tag holds already are kept as stored. */
  totals: Array<{ kind: FileKind; found: number; refused: number; kept: number; described: number; descriptionLength: number; lairActions: number; regionalEffects: number }>;
  /** The readers that failed on a file. */
  errors: Array<{ file: string; kind: FileKind; message: string }>;
  /** Every warning of the rows read: the entry, and where in which file it stands. */
  warnings: Array<{ name: string; where: string; text: string }>;
  /** Every entry refused, with its reasons. */
  refused: Array<{ name: string; where: string; text: string }>;
}

/** Fields the rules write in their own way; any other is its key in words ("hitPoints": "hit points"). */
const FIELD_WORDS: Record<string, string> = { ac: 'Armor Class', armorClass: 'Armor Class', hp: 'hit points', cr: 'challenge rating', str: 'STR score', dex: 'DEX score', con: 'CON score', int: 'INT score', wis: 'WIS score', cha: 'CHA score' };
const TYPE_WORDS: Record<string, string> = { string: 'text', int: 'a whole number', array: 'a list', record: 'a list', boolean: 'yes or no' };

/** A reason as a sentence; a field's path and the validator's words ("hitPoints: Invalid input: expected number, ...") as a reader says them. */
export function reasonSentence(reason: string): string {
  const field = /^([a-z]\w*(?:\.\w+)*): (.+)$/.exec(reason);
  let text = reason;
  if (field) {
    const path = field[1].split('.').filter((part) => !/^\d+$/.test(part));
    const key = path.pop()!;
    const word = FIELD_WORDS[key] ?? key.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`);
    const plural = word.endsWith('s') && !word.endsWith('ss');
    const expected = /^Invalid.*expected (\w+)/.exec(field[2])?.[1];
    text = path.includes('speed') ? 'Speed needs a distance in feet'
      : /received undefined/.test(field[2]) ? `The ${word} ${plural ? 'are' : 'is'} missing`
        : expected ? `The ${word} must be ${TYPE_WORDS[expected] ?? `a ${expected}`}`
          : `The ${word} cannot be read: ${field[2]}`;
  }
  // "No Armor Class": what is missing, said whole.
  text = text.replace(/^No ([\w ]+)$/, 'The $1 is missing');
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** `sources`: the books there are, whose DM only switch the import starts from. */
export default function ImportBookDialog({ open, sources, onClose, onImported }: { open: boolean; sources: LibrarySource[]; onClose: () => void; onImported: (summary: string) => void }) {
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
  /** DM only, as switched here; null while untouched: as the book is. */
  const [dmOnly, setDmOnly] = useState<boolean | null>(null);

  const sourceTag = tag.trim().toLowerCase();
  const isDmOnly = dmOnly ?? sources.some((s) => s.tag === `${IMPORTED_SPELL_PREFIX}${sourceTag}` && s.dmOnly);
  const ready = files.length > 0 && TAG.test(sourceTag) && edition !== '';
  // Any change to what would be sent asks for a new check.
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setCheck(null); setError(null); setOff([]); };

  const close = () => {
    if (busy) return;
    setFiles([]); setName(''); setTag(''); setEdition(''); setCheck(null); setError(null); setOff([]); setReplace(false); setDmOnly(null);
    onClose();
  };

  const unsaved = useUnsaved(open && (name !== '' || tag !== ''), close, { busy: busy !== null });

  const body = async (file: File, dryRun: boolean): Promise<BookImportBody> => ({
    markdown: await file.text(), sourceTag, edition: edition as LibraryEdition, name: name.trim() || undefined, dryRun,
    ...(replace && { replaceExisting: true }),
    ...(!dryRun && dmOnly !== null && { dmOnly }),
  });

  const runCheck = async () => {
    setBusy('check');
    setError(null);
    const next: Check = { files: [], totals: FILE_KINDS.map((kind) => ({ kind, found: 0, refused: 0, kept: 0, described: 0, descriptionLength: 0, lairActions: 0, regionalEffects: 0 })), errors: [], warnings: [], refused: [] };
    for (const file of files) {
      const reports = new Map<FileKind, BookImportReport>();
      for (const kind of FILE_KINDS) {
        try {
          reports.set(kind, await IMPORTS[kind](await body(file, true)));
        } catch (err) {
          next.errors.push({ file: file.name, kind, message: apiErrorMessage(err) ?? 'could not be read' });
        }
      }
      const other = [...reports].some(([kind, r]) => kind !== 'feats' && found(r) > 0);
      if (other && !reports.get('feats')?.marked) reports.delete('feats');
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
          total.descriptionLength += row.descriptionLength ?? 0;
          total.lairActions += row.lairActionItems ?? 0;
          total.regionalEffects += row.regionalEffectItems ?? 0;
          const where = `${file.name}${row.line ? `, line ${row.line}` : ''}`;
          for (const w of row.warnings ?? []) next.warnings.push({ name: row.name, where, text: w });
          if (row.errors?.length) next.refused.push({ name: row.name, where, text: row.errors.flatMap((e) => e.split('; ')).map(reasonSentence).join(' ') });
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

  // The buttons stand fixed under the list, so a finished check brings itself into view: it is read before "Import".
  const showCheck = useCallback((el: HTMLDivElement | null) => el?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), []);
  const brings = check?.totals.filter((t) => t.found > 0 || t.refused > 0) ?? [];
  const nothing = check !== null && check.files.every((f) => f.kinds.every((k) => off.includes(k)));

  return (
    <Modal mid
      icon={BookUp}
      open={open}
      onClose={unsaved.close}
      title="Import book"
      size="lg"
      closeDisabled={busy !== null}
      phoneSheet
      fitContent
      footer={
        <>
          <Button variant="secondary" onClick={unsaved.close} disabled={busy !== null}>Cancel</Button>
          {check && !nothing
            ? <Button onClick={() => void runImport()} loading={busy === 'import'} disabled={busy !== null}>Import</Button>
            : <Button onClick={() => void runCheck()} loading={busy === 'check'} disabled={!ready || busy !== null}>Check import</Button>}
        </>
      }
    >
      {unsaved.dialog}
      <ListScroll>
        <ModalLead>Markdown files from the book. Creatures, spells, items and options are found in them.</ModalLead>
        {/* Fields 24 px apart, a field's last ink to the next label, labels 14/600 in full ink (rules §1, Robin 16.12.). */}
        <BlockStack>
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
          {/* -my-3 takes back the row's own 12 px of air each side: the BlockStack's 24 between fields counts from the row's ink.
              As the last content it keeps 4 px, so the scroll area does not cut the second line's descenders. */}
          <div className="-my-3 last:-mb-2">
            <Row
              title="Replace entries this tag already holds"
              line="Off: they stay as stored, only a missing description is added."
              lineId="import-book-replace-help"
              trailing={<OnOff label="Replace entries this tag already holds" checked={replace} onChange={changed(setReplace)} describedBy="import-book-replace-help" />}
            />
            <Row
              title="DM only"
              line="Players do not see this book. You can change it later in the Library tab."
              lineId="import-book-dm-only-help"
              trailing={<OnOff label="DM only" checked={isDmOnly} onChange={setDmOnly} disabled={busy !== null} describedBy="import-book-dm-only-help" />}
            />
          </div>
          {check && (
            // The groups bring their own air above their heads, so no gap of the stack stands on them.
            <div ref={showCheck} className="-mt-6 min-w-0">
              <div role="status">
                {/* The warnings are a group of their own further down: said here with the rest of the result. */}
                {check.warnings.length > 0 && <span className="sr-only">{check.warnings.length} {check.warnings.length === 1 ? 'warning' : 'warnings'} to check.</span>}
                {brings.length === 0 && <p className="mt-6 text-sm text-ink">Nothing in these files can be imported.</p>}
                <ListGroup
                  name="Found"
                  rows={brings.map((t) => {
                    const Icon = KIND_ICONS[t.kind];
                    return {
                      id: t.kind,
                      symbol: <Icon aria-hidden="true" />,
                      title: KIND_LABELS[t.kind],
                      parts: [
                        t.described > 0 && `${t.described} with a description`,
                        t.descriptionLength > 0 && `${t.descriptionLength.toLocaleString('en-US')} characters of description`,
                        t.lairActions > 0 && `${t.lairActions} lair ${t.lairActions === 1 ? 'action' : 'actions'}`,
                        t.regionalEffects > 0 && `${t.regionalEffects} regional ${t.regionalEffects === 1 ? 'effect' : 'effects'}`,
                        t.kept > 0 && `${t.kept} kept as stored`,
                      ].filter(Boolean),
                      trailing: (
                        <span className="flex items-center gap-3">
                          <Value>{t.found}</Value>
                          <span className="flex w-11 justify-end">
                            {t.found > 0 && (
                              <OnOff
                                label={`Import ${KIND_LABELS[t.kind].toLowerCase()}`}
                                checked={!off.includes(t.kind)}
                                onChange={(on) => setOff((o) => (on ? o.filter((k) => k !== t.kind) : [...o, t.kind]))}
                              />
                            )}
                          </span>
                        </span>
                      ),
                    };
                  })}
                />
                <PictureGroup
                  name="Refused"
                  count={check.refused.length}
                  more={check.refused.length - MAX_SHOWN}
                  rows={check.refused.slice(0, MAX_SHOWN).map((r, i) => ({
                    id: String(i), lead: <RingSymbol><FileX /></RingSymbol>, title: r.name, line: <span className="break-words">{r.where}: {r.text}</span>,
                  }))}
                />
                <PictureGroup
                  name="Not read"
                  rows={check.errors.map((e, i) => ({
                    id: String(i), lead: <RingSymbol><FileX /></RingSymbol>, title: e.file, line: `${KIND_LABELS[e.kind]}: ${e.message}`,
                  }))}
                />
              </div>
              {/* A row stands before it: its 12 px of air are part of the head's 28. */}
              <div className="[--sub-air:var(--row-air)]">
                <PictureGroup
                  name="Warnings"
                  count={check.warnings.length}
                  more={check.warnings.length - MAX_SHOWN}
                  rows={check.warnings.slice(0, MAX_SHOWN).map((w, i) => ({
                    id: String(i), lead: <RingSymbol><TriangleAlert /></RingSymbol>, title: w.name, line: <span className="break-words">{w.where}: {w.text}</span>,
                  }))}
                />
              </div>
            </div>
          )}
        </BlockStack>
      </ListScroll>
      {error && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{error}</p>}
    </Modal>
  );
}
