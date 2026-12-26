// Added for Mistwarden on 2026-12-26.
/**
 * Administration › Library › Tables and rules: what an administrator brings beside the books, each from a JSON file. The
 * encounter budget (one table for the server, stored and removed whole), the roll tables of one book (checked by a dry run
 * first, as a book is, because a table left out of the file is deleted) and the rules of features of their own books. Those the
 * server takes one at a time: each is sent after the other, what it refuses or warns of is listed, and the rest is stored.
 */

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleX, Dices, FileJson, FileQuestion, Library, ScrollText, Swords, Trash2, TriangleAlert } from 'lucide-react';
import { ListGroup, ListScroll, PictureGroup, RingSymbol, Value } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import Modal, { ModalLead, OVER_FOOTER } from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import type { FeatureMappingInput, LibraryTablesReport } from '@/types/libraryData';
import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { cn } from '@/utils/cn';
import { downloadTextFile } from '@/utils/download';
import { apiErrorMessage } from '@/utils/errors';
import { importedDay } from './adminLibrary';
import { MORE_SLOT } from './adminShared';

/** Both are read again with the tab's lists (AdminLibraryTab LIBRARY_QUERIES). */
const ENCOUNTER = ['admin-encounter-table'] as const;
const MAPPINGS = ['admin-feature-mappings'] as const;
/** The most warnings and refusals a window shows; the rest are counted. */
const MAX_SHOWN = 300;
const DM = CAMPAIGN_ROLE_SHORT[CampaignRole.GM];

type Kind = 'encounter' | 'tables' | 'mappings';

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** A file's JSON, or a sentence that says why not. */
async function readJson(file: File): Promise<{ value: unknown } | { problem: string }> {
  try {
    return { value: JSON.parse(await file.text()) };
  } catch {
    return { problem: `${file.name} is not a JSON file.` };
  }
}

/** The rules of a file: the list itself, or the download's `mappings`. What only the server's list has is left out: it takes none of it back. */
function mappingsOf(value: unknown): FeatureMappingInput[] | null {
  const list = isObject(value) ? value.mappings : value;
  if (!Array.isArray(list) || list.length === 0 || !list.every(isObject)) return null;
  return list.map(({ updatedAt: _at, source, ...rest }) => ({ ...rest, ...(source !== null && source !== undefined && { source }) }));
}
const nameOf = (m: FeatureMappingInput, at: number) => (typeof m.name === 'string' && m.name.trim() ? m.name : `Entry ${at + 1}`);
const ownerOf = (m: FeatureMappingInput) => [m.kind, m.owner].filter((p) => typeof p === 'string' && p !== '*').join(', ');

const problemOf = (err: unknown, fallback: string) => apiErrorMessage(err) ?? fallback;
const response = (err: unknown) => (err as { response?: { status?: number; headers?: Record<string, unknown> } } | null)?.response;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** One rule, sent again once the server's limit on requests a minute has passed: a long file runs into it. */
async function putMapping(mapping: FeatureMappingInput, waiting: (on: boolean) => void): Promise<{ warnings?: string[] }> {
  for (let tries = 0; ; tries++) {
    try {
      return await api.putFeatureMapping(mapping);
    } catch (err) {
      const answer = response(err);
      if (answer?.status !== 429 || tries >= 3) throw err;
      const seconds = Number(answer.headers?.['retry-after']);
      waiting(true);
      await wait((seconds > 0 && seconds <= 120 ? seconds : 60) * 1000);
      waiting(false);
    }
  }
}

/** The field every import has: one JSON file. */
function FileField({ id, file, disabled, onPick }: { id: string; file: File | null; disabled: boolean; onPick: (file: File | null) => void }) {
  return (
    <Block>
      <FieldLabel htmlFor={id}>File</FieldLabel>
      <span className="relative grid min-h-11 grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-3 rounded-ui border border-ink-muted/30 bg-canvas px-3 text-sm text-ink focus-within:ring-2 focus-within:ring-brand">
        <span className="col-start-2 truncate">{file?.name ?? 'No file chosen'}</span>
        <span className="justify-self-end text-brand-ink">Choose</span>
        <input id={id} type="file" accept=".json,application/json" disabled={disabled} onChange={(e) => onPick(e.target.files?.[0] ?? null)} className="absolute inset-0 cursor-pointer opacity-0" />
      </span>
    </Block>
  );
}

const warningRows = (warnings: readonly string[]) => warnings.slice(0, MAX_SHOWN).map((text, i) => ({ id: String(i), lead: <RingSymbol><TriangleAlert /></RingSymbol>, title: <span className="break-words">{text}</span> }));

/** The encounter budget: the server checks the whole table and stores it, or says what is wrong. */
function EncounterDialog({ stored, onClose, onDone }: { stored: boolean; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    const read = await readJson(file!);
    try {
      if ('problem' in read) setError(read.problem);
      else {
        await api.putEncounterTable(read.value);
        onDone();
        onClose();
      }
    } catch (err) {
      setError(problemOf(err, 'The encounter budget could not be stored.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      mid
      icon={Swords}
      open
      onClose={onClose}
      title="Import encounter budget"
      size="lg"
      closeDisabled={busy}
      phoneSheet
      fitContent
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void run()} disabled={!file || busy} loading={busy}>Import</Button></>}
    >
      <ListScroll>
        <ModalLead>A JSON file with the XP thresholds by level and the factors by number of creatures.{stored && ' It takes the place of the one stored.'}</ModalLead>
        <BlockStack><FileField id="import-encounter-file" file={file} disabled={busy} onPick={(f) => { setFile(f); setError(null); }} /></BlockStack>
      </ListScroll>
      {error && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm break-words text-danger-ink')}>{error}</p>}
    </Modal>
  );
}

const TABLE_COUNTS = [['imported', 'New'], ['updated', 'Changed'], ['unchanged', 'Unchanged'], ['deleted', 'Deleted, not in the file']] as const;

/** The roll tables of one book: checked first, then stored in place of the book's own. */
function TablesDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<{ body: Record<string, unknown>; report: LibraryTablesReport } | null>(null);
  const [asking, setAsking] = useState(false);

  const send = async (dryRun: boolean) => {
    setBusy(true);
    setError(null);
    try {
      let body = check?.body;
      if (!body) {
        const read = await readJson(file!);
        if ('problem' in read) { setError(read.problem); return; }
        if (!isObject(read.value)) { setError(`${file!.name} holds no roll tables.`); return; }
        body = read.value;
      }
      const report = await api.putLibraryTables({ ...body, dryRun });
      if (dryRun) setCheck({ body, report });
      else {
        onDone();
        onClose();
      }
    } catch (err) {
      setError(problemOf(err, dryRun ? 'The roll tables could not be checked.' : 'The roll tables could not be stored.'));
    } finally {
      setAsking(false);
      setBusy(false);
    }
  };

  const counts = check?.report.counts;
  // An empty list is a book without tables: it takes all of them away.
  const empties = !!check && !!counts && counts.deleted > 0 && Array.isArray(check.body.tables) && check.body.tables.length === 0;
  return (
    <>
    <Modal
      mid
      icon={Dices}
      open
      onClose={onClose}
      title="Import roll tables"
      size="lg"
      closeDisabled={busy}
      phoneSheet
      fitContent
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => (empties ? setAsking(true) : void send(!check))} disabled={!file || busy} loading={busy && !asking}>{check ? 'Import' : 'Check import'}</Button>
        </>
      )}
    >
      <ListScroll>
        <ModalLead>A JSON file with every roll table of one book. A table of that book that is not in the file is deleted.</ModalLead>
        <BlockStack>
          <FileField id="import-tables-file" file={file} disabled={busy} onPick={(f) => { setFile(f); setCheck(null); setError(null); }} />
          {check && counts && (
            // The groups bring their own air above their heads, as in Import book.
            <div role="status" className="-mt-6 min-w-0">
              <ListGroup
                name={check.report.source}
                rows={TABLE_COUNTS.filter(([k]) => counts[k] > 0).map(([k, title]) => ({ id: k, symbol: k === 'deleted' ? <Trash2 aria-hidden="true" /> : <Dices aria-hidden="true" />, title, trailing: <Value>{counts[k]}</Value> }))}
              />
              {TABLE_COUNTS.every(([k]) => counts[k] === 0) && <p className="mt-6 text-sm text-ink">This file holds no roll tables.</p>}
              <PictureGroup
                name="Not on this server"
                count={check.report.missing.length}
                note="Tables these ones roll on. Until they are imported, such a roll says so."
                rows={check.report.missing.slice(0, MAX_SHOWN).map((m) => ({ id: `${m.source}/${m.key}`, lead: <RingSymbol><FileQuestion /></RingSymbol>, title: m.key, line: m.source }))}
                more={check.report.missing.length - MAX_SHOWN}
              />
              <PictureGroup name="Warnings" count={check.report.warnings.length} rows={warningRows(check.report.warnings)} more={check.report.warnings.length - MAX_SHOWN} />
            </div>
          )}
        </BlockStack>
      </ListScroll>
      {error && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm break-words text-danger-ink')}>{error}</p>}
    </Modal>
    <ConfirmDialog
      isOpen={asking}
      title="Delete all roll tables of this book?"
      subtitle={check?.report.source}
      icon={Trash2}
      message={`The file holds no tables, so every roll table of ${check?.report.source ?? 'the book'} is deleted: ${counts?.deleted ?? 0}. This cannot be undone.`}
      confirmLabel="Delete"
      isLoading={busy}
      onConfirm={() => void send(false)}
      onCancel={() => setAsking(false)}
    />
    </>
  );
}

interface Told { id: string; name: string; owner: string; text: string }
interface MappingResult { stored: number; deleted: number; refused: Told[]; warnings: Told[] }

/** The rules of features: the file is read as it is chosen and says how many go, then one request each, then what became of them. */
function MappingsDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<{ done: number; of: number; waiting: boolean } | null>(null);
  const [result, setResult] = useState<MappingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<FeatureMappingInput[] | null>(null);
  const running = useRef(false);
  const picked = useRef<File | null>(null);

  const pick = async (next: File | null) => {
    picked.current = next;
    setFile(next);
    setList(null);
    setError(null);
    if (!next) return;
    const read = await readJson(next);
    // Another file was chosen while this one was read.
    if (picked.current !== next) return;
    const found = 'value' in read ? mappingsOf(read.value) : null;
    setList(found);
    if (!found) setError('problem' in read ? read.problem : `${next.name} holds no feature rules.`);
  };
  const removed = list?.filter((m) => m.mapping === null).length ?? 0;

  const run = async () => {
    if (running.current || !list) return;
    running.current = true;
    setError(null);
    const next: MappingResult = { stored: 0, deleted: 0, refused: [], warnings: [] };
    for (const [i, mapping] of list.entries()) {
      setProgress({ done: i, of: list.length, waiting: false });
      const told = (text: string, n = 0): Told => ({ id: `${i}-${n}`, name: nameOf(mapping, i), owner: ownerOf(mapping), text });
      try {
        const { warnings = [] } = await putMapping(mapping, (waiting) => setProgress({ done: i, of: list.length, waiting }));
        next[mapping.mapping === null ? 'deleted' : 'stored'] += 1;
        next.warnings.push(...warnings.map(told));
      } catch (err) {
        next.refused.push(told(problemOf(err, 'The server could not be reached.')));
        // Without an answer, or signed out, the rest would only fail the same way.
        if ([undefined, 401, 403].includes(response(err)?.status)) {
          setError(`Stopped after ${i} of ${list.length}. What was stored stays. Import the file again for the rest.`);
          break;
        }
      }
    }
    running.current = false;
    setProgress(null);
    setResult(next);
    onDone();
  };

  const rows = (list: readonly Told[], Icon: typeof CircleX) => list.slice(0, MAX_SHOWN).map((t) => ({
    id: t.id, lead: <RingSymbol><Icon /></RingSymbol>, title: t.name, line: <span className="break-words">{[t.owner, t.text].filter(Boolean).join(': ')}</span>,
  }));
  return (
    <Modal
      mid
      icon={ScrollText}
      open
      onClose={onClose}
      title="Import feature rules"
      size="lg"
      closeDisabled={progress !== null}
      phoneSheet
      fitContent
      footer={result
        ? <Button onClick={onClose}>Done</Button>
        : <><Button variant="secondary" onClick={onClose} disabled={progress !== null}>Cancel</Button><Button onClick={() => void run()} disabled={!list || progress !== null} loading={progress !== null}>Import</Button></>}
    >
      <ListScroll>
        <ModalLead>A JSON file with what features of your own books do, as Download writes it. A rule with the same name is replaced. An entry whose mapping is null removes its rule. Rules not in the file stay.</ModalLead>
        <BlockStack>
          {!result && <FileField id="import-mappings-file" file={file} disabled={progress !== null} onPick={(f) => void pick(f)} />}
          {list && !progress && !result && (
            <Hint role="status">{`${list.length} ${list.length === 1 ? 'entry' : 'entries'} in this file. ${removed === 0 ? 'No rule' : removed === 1 ? '1 rule' : `${removed} rules`} will be removed.`}</Hint>
          )}
          {progress && (
            <Hint role="status">{progress.waiting ? `${progress.done} of ${progress.of} sent. The server takes a limited number a minute, the rest follows by itself.` : `${progress.done} of ${progress.of} sent.`}</Hint>
          )}
          {result && (
            <div role="status" className="-mt-6 min-w-0">
              <ListGroup
                name="Result"
                rows={([['stored', 'Stored', ScrollText], ['deleted', 'Deleted', Trash2]] as const).filter(([k]) => k === 'stored' || result[k] > 0)
                  .map(([k, title, Icon]) => ({ id: k, symbol: <Icon aria-hidden="true" />, title, trailing: <Value>{result[k]}</Value> }))}
              />
              <PictureGroup name="Refused" count={result.refused.length} rows={rows(result.refused, CircleX)} more={result.refused.length - MAX_SHOWN} />
              <PictureGroup name="Warnings" count={result.warnings.length} rows={rows(result.warnings, TriangleAlert)} more={result.warnings.length - MAX_SHOWN} />
            </div>
          )}
        </BlockStack>
      </ListScroll>
      {error && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm break-words text-danger-ink')}>{error}</p>}
    </Modal>
  );
}

/** The group. `tables`: how many roll tables the books hold, once known; `onTables`: the books' counts changed. */
export default function LibraryData({ tables, onTables }: { tables?: number; onTables: () => void }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const encounter = useQuery({ queryKey: ENCOUNTER, queryFn: () => api.getEncounterTable() });
  const mappings = useQuery({ queryKey: MAPPINGS, queryFn: () => api.listAdminFeatureMappings() });
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  const [open, setOpen] = useState<Kind | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);

  const has = !!encounter.data?.table;
  const refresh = (keys: ReadonlyArray<readonly string[]>) => keys.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));
  const state = (query: { isPending: boolean; isError: boolean; error: unknown }, said: string) => (query.isError
    ? <span role="alert" className="text-danger-ink">{problemOf(query.error, 'This could not be loaded.')}</span>
    : query.isPending ? 'Loading.' : said);

  const remove = async () => {
    setRemoveBusy(true);
    try {
      await api.deleteEncounterTable();
      showToast('Removed the encounter budget.', 'success');
    } catch (err) {
      showToast(problemOf(err, 'The encounter budget could not be removed.'), 'error');
    } finally {
      setRemoveBusy(false);
      setRemoving(false);
      refresh([ENCOUNTER]);
    }
  };
  const download = () => downloadTextFile('feature-rules.json', JSON.stringify({ mappings: mappings.data }, null, 2), 'application/json');
  const count = mappings.data?.length ?? 0;
  const row = (kind: Kind, name: string, line: React.ReactNode, Icon: typeof Dices, more?: boolean) => (
    <Row
      data-menu={more ? kind : undefined}
      lead={<RingSymbol><Icon /></RingSymbol>}
      title={name}
      line={line}
      trailing={(
        <>
          <Button variant="soft" className="h-11" aria-label={`Import ${name.toLowerCase()}`} onClick={() => setOpen(kind)}>Import</Button>
          {/* The slot stays where there is nothing more, so the buttons stand in one column. */}
          <span className={MORE_SLOT}>{more && <RowMore name={name.toLowerCase()} menuKey={kind} open={menu?.key === kind} onPress={toggleMenu} />}</span>
        </>
      )}
    />
  );

  return (
    <RowGroup title="Tables and rules" icon={Library} headAs="h2" note={`JSON files with what your own books bring beside their entries: the numbers a ${DM} rates encounters by, tables to roll on and what features do on a sheet.`} {...handlers}>
      {row('encounter', 'Encounter budget', state(encounter, has ? `Stored ${importedDay(encounter.data!.updatedAt!)}` : 'None stored'), Swords, has)}
      {row('tables', 'Roll tables', tables === undefined ? 'By book' : `${tables} stored`, Dices)}
      {row('mappings', 'Feature rules', state(mappings, `${count} stored`), FileJson, count > 0)}

      {menu && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={menu.key === 'encounter' ? 'More for encounter budget' : 'More for feature rules'}
          sheetTitle={menu.key === 'encounter' ? 'Encounter budget' : 'Feature rules'}
          asPanel
          items={menu.key === 'encounter'
            ? [{ kind: 'command', id: 'remove', label: 'Remove', tone: 'danger', run: () => setRemoving(true) }]
            : [{ kind: 'command', id: 'download', label: 'Download', run: download }]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}
      {open === 'encounter' && <EncounterDialog stored={has} onClose={() => setOpen(null)} onDone={() => { showToast('Stored the encounter budget.', 'success'); refresh([ENCOUNTER]); }} />}
      {open === 'tables' && <TablesDialog onClose={() => setOpen(null)} onDone={() => { showToast('Stored the roll tables.', 'success'); onTables(); }} />}
      {/* The sheets' own list of the rules is read again too (hooks/useFeatureMappings.ts). */}
      {open === 'mappings' && <MappingsDialog onClose={() => setOpen(null)} onDone={() => refresh([MAPPINGS, ['feature-mappings']])} />}
      <ConfirmDialog
        isOpen={removing}
        title="Remove the encounter budget?"
        icon={Trash2}
        message={`Until another is imported, no ${DM} on this server can rate an encounter. This cannot be undone.`}
        confirmLabel="Remove"
        isLoading={removeBusy}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(false)}
      />
    </RowGroup>
  );
}
