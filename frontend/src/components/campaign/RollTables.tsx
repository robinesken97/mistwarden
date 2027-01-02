// Added for Mistwarden on 2026-12-25.
/**
 * Library, "Tables" (the approved drawing is /dev/flows?f=tables): the campaign's random tables and the library's, for the DM
 * alone. The server sends nobody else a table or a roll. Rolled for the DM's eyes, or with "Roll and tell" for the table: which
 * one is decided before the roll. A table comes in and goes out as a JSON file { name, die, rows }; the server checks it.
 *
 * A hook, not a component: TablesLibrary draws the header, the search and the filter.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Dices, Download, FileUp, MoreHorizontal, Trash2 } from 'lucide-react';
import api from '@/services/api';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import SheetRow from '@/components/sheet/SheetRow';
import Button from '@/components/ui/Button';
import type { MenuAction, MenuItem } from '@/components/ui/menu';
import { Row, RowGroup } from '@/components/ui/Row';
import { usePending } from '@/hooks/usePending';
import type { CampaignTable, Hindrance, LibraryTableHead, TableRef, TableRoll, TableRow } from '@/types/rollTables';
import type { Token } from '@/types';
import { Hint } from '@/components/ui/Block';
import { withAutomationDefaults } from '@/constants/automation';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { targetRefs } from './EffectTargets';
import { listed } from './combat/CombatCards';
import { cn } from '@/utils/cn';
import { downloadTextFile } from '@/utils/download';
import { apiErrorMessage } from '@/utils/errors';
import { fromSources, itemSourceTitle } from '@/utils/libraryRowContent';
import { ABILITY_LABELS, findSkill } from '@/utils/rules/fifthEdition';
import { LibraryStatus } from './LibraryControls';
import { NONE, useRowMenu } from './panelList';
import { sending } from '@/components/sheet/target/keptIds';
import RollTableResult from './RollTableResult';
import ScenesMenu from './ScenesMenu';

/** One listed table: the campaign's own with its rows, or a library table, whose rows are read when it opens. */
type Entry = { id: string; name: string; die: string; min?: number; max?: number; from: { source: string; campaignId: string | null } } & ({ own: CampaignTable; ref?: never } | { own?: never; ref: TableRef });

const refKey = ({ source, key }: TableRef) => `${source}/${key}`;
const tableQuery = (campaignId: string, ref: TableRef) => ({ queryKey: ['library-table', campaignId, ref.source, ref.key], queryFn: () => api.getLibraryTable(campaignId, ref) });

/** "01–40" on a d100, whose 100 is written 00; the plain numbers on any other die. */
export function rangeWords({ from, to }: Pick<TableRow, 'from' | 'to'>, { min, max }: { min?: number; max?: number }): string {
  const figure = (n: number) => (min === 1 && max === 100 ? String(n % 100).padStart(2, '0') : String(n));
  return from === to ? figure(from) : `${figure(from)}–${figure(to)}`;
}

/** What is in the way in a chase: what gets past it, and the feet a failure costs. */
function hindranceWords({ check, feet }: Hindrance = {}): string[] {
  const test = !check ? '' : check.kind === 'skill' ? findSkill(check.skill)?.label ?? 'Check' : `${ABILITY_LABELS[check.ability]} ${check.kind === 'save' ? 'save' : 'check'}`;
  return [...(check ? [`${test} DC ${check.dc}`] : []), ...(feet ? [`${feet} feet lost`] : [])];
}

/** What a row gives: items, coins, creatures, what happens to a creature, then the rolls on further tables. */
export function givesWords(row: TableRow, nameOf: (table: { tableId?: string; libraryTable?: TableRef }) => string): string {
  const { items = [], coins = [], creatures = [], rolls = [], damage = [], healing = [], effects = [], hindrance } = row.gives ?? {};
  const counted = ({ name, count }: { name: string; count?: string | number }) => (count === undefined || count === 1 ? name : `${name} × ${count}`);
  const further = [...rolls, ...(row.tableId || row.libraryTable ? [{ count: 1, tableId: row.tableId, libraryTable: row.libraryTable }] : [])];
  return [
    ...hindranceWords(hindrance),
    ...items.map(counted),
    ...coins.map((c) => `${c.dice}${c.times && c.times > 1 ? ` × ${c.times}` : ''} ${c.coin}`),
    ...creatures.map(counted),
    ...damage.map((d) => `${d.dice}${d.type ? ` ${d.type}` : ''} damage`),
    ...healing.map((h) => `${h.dice} hit points back`),
    ...effects.map((e) => e.name),
    ...further.map((r) => `${r.count} ${r.count === 1 ? 'roll' : 'rolls'} on ${nameOf(r)}`),
  ].join(', ');
}

/** The table a file holds, as the server takes it; throws the sentence to show. */
async function tableIn(file: File): Promise<object> {
  let read: unknown;
  try { read = JSON.parse(await file.text()); } catch { throw new NotATable('This file cannot be read as JSON.'); }
  if (typeof read !== 'object' || read === null || !('rows' in read)) throw new NotATable('This file holds no table. A table has a name, a die and rows.');
  const { name, die, rows } = read as Record<string, unknown>;
  return { name, die, rows };
}
class NotATable extends Error {}

const fileName = (name: string) => `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'table'}.json`;

export interface RollTablesView {
  /** Where each table is from, for the Source filter. */
  sources: Array<Entry['from']>;
  /** What the "+" offers. */
  imports: MenuAction[];
  /** The file input, out of sight. */
  input: ReactNode;
  status: ReactNode;
  list: ReactNode;
  windows: ReactNode;
}

export function useRollTables({ campaignId, enabled, gives, search, picks, titles, openId, onOpen, max }: {
  campaignId: string;
  /** The DM looks at the category: nothing is asked of the server otherwise. */
  enabled: boolean;
  gives: boolean;
  search: string;
  picks: string[];
  titles: ReadonlyMap<string, string | null>;
  openId: string | null;
  onOpen: (id: string | null) => void;
  /** The most rows drawn. */
  max: number;
}): RollTablesView {
  const client = useQueryClient();
  const ownKey = ['campaign-tables', campaignId];
  const own = useQuery({ queryKey: ownKey, queryFn: () => api.listCampaignTables(campaignId), enabled });
  const library = useQuery({ queryKey: ['library-tables', campaignId], queryFn: () => api.listLibraryTables(campaignId), enabled });
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, setDeleting] = useState<CampaignTable | null>(null);
  const [result, setResult] = useState<{ entry: Entry; roll: TableRoll; share: boolean; at: number } | null>(null);
  const working = usePending();
  // With the campaign's effects on Automatic, what a row does happens at once to the creatures selected on the map.
  const selected = useGameStore((s) => s.selectedTokenIds);
  const tokens = useGameStore((s) => s.tokens);
  const { campaign } = useCampaign();
  const atOnce = gives && withAutomationDefaults(campaign?.automation).effects === 'auto' ? selected.flatMap((id) => tokens[id] ?? []) : null;
  const file = useRef<HTMLInputElement>(null);
  // The table the next file replaces; none adds one.
  const replaces = useRef<CampaignTable | null>(null);

  const entries = useMemo(() => [
    ...(own.data ?? []).map((t): Entry => ({ id: t.id, name: t.name, die: t.die, min: t.min, max: t.max, from: { source: 'custom', campaignId }, own: t })),
    ...(library.data ?? []).map((t: LibraryTableHead): Entry => ({ id: refKey(t), name: t.name, die: t.die, min: t.min, max: t.max, from: { source: t.source, campaignId: null }, ref: { source: t.source, key: t.key } })),
  ].sort((a, b) => a.name.localeCompare(b.name)), [own.data, library.data, campaignId]);
  const wanted = search.trim().toLowerCase();
  const shown = entries.filter((e) => fromSources(e.from, picks) && e.name.toLowerCase().includes(wanted));
  const nameOf = ({ tableId, libraryTable }: { tableId?: string; libraryTable?: TableRef }) => (libraryTable
    ? library.data?.find((t) => refKey(t) === refKey(libraryTable))?.name ?? libraryTable.key
    : own.data?.find((t) => t.id === tableId)?.name ?? 'a table that is gone');

  /** One request at a time; it answers the sentence that says what it did, or none. */
  const run = (work: () => Promise<string | null>) => void working.run('', async () => {
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ ok: true, text });
    } catch (err) {
      setMessage({ ok: false, text: apiErrorMessage(err) ?? (err instanceof NotATable ? err.message : 'Something went wrong. Try again.') });
    }
  });
  const refresh = () => client.invalidateQueries({ queryKey: ownKey });
  const roll = (entry: Entry, share: boolean) => run(async () => {
    const whom = atOnce ? targetRefs(atOnce) : [];
    // Done at once, it is done once for its id, which stays until an answer comes.
    const { id, answered } = sending(`table ${campaignId}`, [entry.id, whom]);
    const rolled = await (entry.own ? api.rollCampaignTable(campaignId, entry.own.id, share, whom, id) : api.rollLibraryTable(campaignId, entry.ref, share, whom, id))
      .catch((err: unknown) => { answered({ lost: true }); throw err; });
    answered({});
    setResult((was) => ({ entry, roll: rolled, share, at: (was?.at ?? 0) + 1 }));
    return null;
  });
  const pickFile = (table: CampaignTable | null) => { replaces.current = table; file.current?.click(); };
  const importFile = (picked: File) => run(async () => {
    const old = replaces.current;
    const body = await tableIn(picked);
    const made = await (old ? api.updateCampaignTable(campaignId, old.id, body) : api.createCampaignTable(campaignId, body));
    await refresh();
    return old ? `Replaced ${old.name}.` : `Added ${made.name}.`;
  });
  const copy = (ref: TableRef) => run(async () => {
    const made = await api.copyLibraryTable(campaignId, ref);
    await refresh();
    return `Copied ${made.name} to your tables.`;
  });
  const download = (entry: Entry) => run(async () => {
    const { name, die, rows } = entry.own ? entry.own : await client.fetchQuery(tableQuery(campaignId, entry.ref));
    downloadTextFile(fileName(name), JSON.stringify({ name, die, rows }, null, 2), 'application/json');
    return null;
  });
  const remove = (table: CampaignTable) => run(async () => {
    setDeleting(null);
    await api.deleteCampaignTable(campaignId, table.id);
    await refresh();
    return `Deleted ${table.name}.`;
  });

  const busy = working.pending();
  const menuEntry = enabled && menu ? entries.find((e) => e.id === menu.key) : undefined;
  const menuItems = (entry: Entry): MenuItem[] => {
    const save: MenuAction = { kind: 'command', id: 'download', label: 'Download', icon: Download, disabled: busy, run: () => download(entry) };
    const table = entry.own;
    return table ? [
      save,
      { kind: 'command', id: 'replace', label: 'Replace with a file', icon: FileUp, disabled: busy, run: () => pickFile(table) },
      { kind: 'separator', id: 'sep' },
      { kind: 'command', id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger', disabled: busy, run: () => setDeleting(table) },
    ] : [{ kind: 'command', id: 'copy', label: 'Copy to my tables', icon: Copy, disabled: busy, run: () => copy(entry.ref) }, save];
  };
  const failed = own.error ?? library.error;
  const loading = own.isLoading || library.isLoading;

  return {
    sources: entries.map((e) => e.from),
    imports: [{ kind: 'command', id: 'import', label: 'Import a table', icon: FileUp, run: () => pickFile(null), busy: { active: busy, label: 'Import a table' } }],
    input: (
      <input ref={file} type="file" accept=".json,application/json" aria-label="Table file" tabIndex={-1} className="hidden"
        onChange={(e) => { const [picked] = Array.from(e.target.files ?? []); e.target.value = ''; if (picked) importFile(picked); }} />
    ),
    status: <LibraryStatus message={message} />,
    list: (
      <div {...handlers}>
        {loading && <p className={NONE}>Loading tables.</p>}
        {failed && <p className={cn(NONE, 'text-danger-ink')}>{apiErrorMessage(failed) ?? 'Could not load the tables.'}</p>}
        {!loading && !failed && entries.length === 0 && <p className={NONE}>No tables yet. Import one from a file.</p>}
        {entries.length > 0 && shown.length === 0 && <p className={NONE}>No tables match.</p>}
        {shown.length > 0 && (
          <RowGroup as="div" title={wanted ? 'Results' : 'All tables'} count={shown.length}>
            {shown.slice(0, max).map((entry) => (
              <TableRowEntry
                key={entry.id}
                campaignId={campaignId}
                entry={entry}
                nameOf={nameOf}
                source={entry.own ? 'Your campaign' : entry.from.source === 'srd' ? 'SRD 5.1' : itemSourceTitle(entry.from, titles)}
                open={openId === entry.id}
                onToggle={() => onOpen(openId === entry.id ? null : entry.id)}
                busy={busy}
                atOnce={atOnce}
                onRoll={(share) => roll(entry, share)}
                menuOpen={menu?.key === entry.id}
                onMenu={toggleMenu}
              />
            ))}
          </RowGroup>
        )}
        {shown.length > max && <p className="pb-4 pt-2 text-xs text-ink-muted">Showing {max} of {shown.length}. Search to narrow the list.</p>}
      </div>
    ),
    windows: enabled && (
      <>
        {menu && menuEntry && (
          <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${menuEntry.name}`} sheetTitle={menuEntry.name} asPanel opened={menu} align={menu.align}
            onClose={() => setMenu(null)} items={menuItems(menuEntry)} />
        )}
        <ConfirmDialog
          isOpen={deleting !== null}
          title="Delete table"
          icon={Trash2}
          message={`Delete ${deleting?.name ?? ''} from this campaign? Rows of other tables that roll on it keep their text. This cannot be undone.`}
          confirmLabel="Delete"
          variant="danger"
          onConfirm={() => deleting && remove(deleting)}
          onCancel={() => setDeleting(null)}
        />
        {result && (
          <RollTableResult key={result.at} campaignId={campaignId} name={result.entry.name} roll={result.roll} share={result.share} gives={gives} rolling={busy}
            problem={message && !message.ok ? message.text : undefined}
            onRoll={() => roll(result.entry, result.share)}
            onGiven={(text) => { setResult(null); setMessage({ ok: true, text }); }}
            onClose={() => setResult(null)} />
        )}
      </>
    ),
  };
}

function TableRowEntry({ campaignId, entry, nameOf, source, open, onToggle, busy, atOnce, onRoll, menuOpen, onMenu }: {
  campaignId: string;
  entry: Entry;
  nameOf: Parameters<typeof givesWords>[1];
  source: string;
  open: boolean;
  onToggle: () => void;
  busy: boolean;
  /** The creatures what it does happens to at once; null where the DM applies it. */
  atOnce: readonly Token[] | null;
  onRoll: (share: boolean) => void;
  menuOpen: boolean;
  onMenu: (from: HTMLElement) => void;
}) {
  // The library's list has no rows: they are read as the row opens, and only then is their number known.
  const read = useQuery({ ...tableQuery(campaignId, entry.ref ?? { source: '', key: '' }), enabled: open && !!entry.ref });
  const rows = entry.own?.rows ?? read.data?.rows;
  const does = rows?.some((row) => row.gives?.damage || row.gives?.healing || row.gives?.effects);
  // What those do is not read here.
  const further = rows?.some((row) => row.tableId || row.libraryTable || row.gives?.rolls);
  return (
    <SheetRow
      menuKey={entry.id}
      title={entry.name}
      symbol={<Dices className="size-5" aria-hidden="true" />}
      parts={[entry.die, ...(rows ? [`${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`] : [])]}
      open={open}
      onToggle={onToggle}
      details={{
        source,
        actions: (
          <>
            {read.isLoading && <p>Loading the rows.</p>}
            {read.isError && <p className="text-danger-ink">{apiErrorMessage(read.error) ?? 'Could not load the rows.'}</p>}
            {rows && (
              <ul aria-label="Rows">
                {rows.map((row) => (
                  <li key={row.from} data-row-item="">
                    <Row className="[--row-ring:3rem]" lead={<span className="text-sm font-bold whitespace-nowrap text-ink tabular-nums lining-nums">{rangeWords(row, entry)}</span>}
                      title={<span className="font-normal">{row.text}</span>} line={givesWords(row, nameOf) || undefined} />
                  </li>
                ))}
              </ul>
            )}
            {atOnce && atOnce.length > 0 && (does || further) && (
              <Hint className="mt-3">{`What it does${further ? ', or a further table does,' : ''} happens at once to the creatures selected on the map: ${listed(atOnce.map(tokenDisplayName))}.`}</Hint>
            )}
            <div className="mt-3 flex gap-2">
              <Button type="button" variant="soft-accent" className="flex-1" disabled={busy} onClick={() => onRoll(false)}>Roll</Button>
              <Button type="button" variant="soft" className="flex-1" disabled={busy} onClick={() => onRoll(true)}>Roll and tell</Button>
              <Button type="button" variant="soft" data-menu={entry.id} aria-label={`More for ${entry.name}`} title="More." aria-haspopup="menu" aria-expanded={menuOpen} onClick={(e) => onMenu(e.currentTarget)}>
                <MoreHorizontal aria-hidden="true" className="size-5" />
              </Button>
            </div>
          </>
        ),
      }}
    />
  );
}
