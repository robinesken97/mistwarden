// Added for Mistwarden on 2026-12-11.
// Modified for Mistwarden on 2026-12-25: on the shared rows.
/**
 * Administration › Library: the server's books with their counts, who reads
 * the imported texts outside a campaign, what is DM only (DmOnlyGroup.tsx), the names several books share and the
 * book each is shown from, the classes' icons, and importing a book, tables and rules (LibraryData.tsx). From 1024 px the books are a grid
 * of counts; below, a row per book with its counts under it.
 */

import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Castle, Copy, Dices, Eye, GraduationCap, Pencil, RotateCcw, Trash2, Upload, UserRound, type LucideIcon } from 'lucide-react';
import api from '@/services/api';
import { adminService } from '@/services/admin.service';
import { useToast } from '@/contexts/ToastContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { apiErrorMessage } from '@/utils/errors';
import { classSymbol } from '@/utils/libraryRowContent';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import Button from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Row, RowGroup, RowText } from '@/components/ui/Row';
import { FieldLabel, OnOff } from '@/components/ui/SettingsBlocks';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Modal, { DIALOG_ACTIONS } from '@/components/ui/Modal';
import { ListGroup, RingSymbol, Value } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import OpenRow, { ROW_CHEVRON } from '@/components/common/OpenRow';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import Tooltip from '@/components/ui/Tooltip';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import type { AdminLibrary, LibraryEdition, LibrarySource, ShownVersionBody } from '@/types/librarySources';
import type { ClassListRow } from '@/types/classes';
import ImportBookDialog from './ImportBookDialog';
import ClassIconDialog from './ClassIconDialog';
import DmOnlyGroup from './DmOnlyGroup';
import LibraryData from './LibraryData';
import { MORE_SLOT, facts, LoadError, LoadingRows } from './adminShared';
import {
  KIND_ICONS, KIND_LABELS, LIBRARY_KINDS, afterDuplicates, countOf, importedDay, sortSources, sourceName, tagLabel, totalCounts,
} from './adminLibrary';
import { useUnsaved } from '@/components/common/useUnsaved';

const ADMIN_LIBRARY = ['admin-library'] as const;
const ADMIN_SETTINGS = ['admin-settings'] as const;
const INSTANCE_CLASSES = ['campaign-classes', 'instance'] as const;
const INSTANCE_OPTIONS = ['character-options', 'instance'] as const;

/** Every list a book's rows reach, by key prefix: the campaigns' and the instance's Library tabs and the builder's. The last two are this tab's own (LibraryData). */
const LIBRARY_QUERIES = ['admin-library', 'campaign-classes', 'campaign-class', 'character-options', 'campaign-sources', 'campaign-spells', 'instance-spells', 'campaign-items', 'instance-items', 'feature-mappings', 'admin-encounter-table', 'admin-feature-mappings'];

/** How many shared names show before "Show all". */
const DUPLICATES_SHOWN = 6;

/** What a name whose books differ is shown from until an administrator picks a book. */
const FULLEST = 'Fullest book';

/** The counts' kinds, `tables` too where the server sends them. */
type Kind = (typeof LIBRARY_KINDS)[number] | 'tables';
const kindLabel = (k: Kind) => (k === 'tables' ? 'Tables' : KIND_LABELS[k]);
const kindIcon = (k: Kind) => (k === 'tables' ? Dices : KIND_ICONS[k]);
const count = (counts: LibrarySource['counts'], k: Kind) => counts[k] ?? 0;
const counted = (k: Kind, n: number) => (k === 'tables' ? `${n} ${n === 1 ? 'table' : 'tables'}` : countOf(k, n));

/** "Species", "Feat": one row's kind. */
const kindWord = (k: (typeof LIBRARY_KINDS)[number]) => countOf(k, 1).slice(2).replace(/^./, (c) => c.toUpperCase());

/** "In SRD and HOG". */
const inBooks = (tags: string[], word: (tag: string) => string) => `In ${tags.map(word).join(', ').replace(/, ([^,]*)$/, ' and $1')}`;

/** "DM only in HOG": the books players get no version from. */
const dmOnlyIn = (tags: string[] | undefined, word: (tag: string) => string) => !!tags?.length && inBooks(tags, word).replace(/^In/, 'DM only in');

/** What a book's second line says: its tag, edition and when it came. */
const bookLine = (s: LibrarySource) => facts(tagLabel(s.tag), s.edition, s.builtIn ? 'Built in' : `Imported ${importedDay(s.importedAt)}`);

const bookRing = <RingSymbol><BookOpen aria-hidden="true" /></RingSymbol>;
const kindRing = (k: Kind) => {
  const Icon = kindIcon(k);
  return <RingSymbol><Icon aria-hidden="true" /></RingSymbol>;
};

/** What deleting a book does (services/librarySources.ts deleteLibrarySource), as the groups of its question. */
function BookLoses({ counts, kinds }: { counts: LibrarySource['counts']; kinds: Kind[] }) {
  return (
    <>
      <ListGroup
        name="Deleted"
        rows={kinds.filter((k) => count(counts, k) > 0).map((k) => {
          const Icon = kindIcon(k);
          return { id: k, symbol: <Icon aria-hidden="true" />, title: kindLabel(k), trailing: <Value>{count(counts, k)}</Value> };
        })}
      />
      <ListGroup name="Changes" rows={[{ id: 'campaigns', symbol: <Castle aria-hidden="true" />, title: 'Campaigns', parts: ['Book no longer listed'] }]} />
      <ListGroup name="Stays" rows={[{ id: 'copies', symbol: <UserRound aria-hidden="true" />, title: 'Sheets and tokens', parts: ['Copied content kept'] }]} />
    </>
  );
}

/** One kind's rows with their symbols, each opening the symbol choice. Nothing while the library has none. */
function IconGroup({ title, icon, note, rows }: { title: string; icon: LucideIcon; note: string; rows: { id: string; name: string; line: ReactNode; symbol: { src: string; ring: string }; open: () => void }[] }) {
  if (!rows.length) return null;
  const half = Math.ceil(rows.length / 2);
  return (
    <RowGroup title={title} icon={icon} headAs="h2" count={rows.length} note={note}>
      {/* Two columns from 768 px, each its own run of rows so its hairlines stay its own. */}
      <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
        {[rows.slice(0, half), rows.slice(half)].map((column, i) => (
          <div key={i} className={i ? 'max-md:border-t max-md:border-hairline' : undefined}>
            {column.map((r) => (
              <OpenRow key={r.id} lead={<SymbolDisc {...r.symbol} className="size-10" />} title={r.name} line={r.line} label={`Change icon for ${r.name}`} onOpen={r.open} trailing={ROW_CHEVRON} />
            ))}
          </div>
        ))}
      </div>
    </RowGroup>
  );
}

export default function AdminLibraryTab() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const wide = !useMediaQuery(COMPACT_LAYOUT_QUERY);

  const library = useQuery({ queryKey: ADMIN_LIBRARY, queryFn: () => api.getAdminLibrary() });
  const classes = useQuery({ queryKey: INSTANCE_CLASSES, queryFn: () => api.listCampaignClasses(null) });
  const options = useQuery({ queryKey: INSTANCE_OPTIONS, queryFn: () => api.listCampaignCharacterOptions(null) });
  const settings = useQuery({ queryKey: ADMIN_SETTINGS, queryFn: () => adminService.getSettings() });

  const [editing, setEditing] = useState<LibrarySource | null>(null);
  const [deleting, setDeleting] = useState<LibrarySource | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [iconFor, setIconFor] = useState<{ kind: 'class' | 'species' | 'feat'; row: { id: string; name: string; icon?: string | null } } | null>(null);
  const [textsSaving, setTextsSaving] = useState(false);
  const [allDuplicates, setAllDuplicates] = useState(false);
  const [versionSaving, setVersionSaving] = useState(false);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);

  const refresh = () => Promise.all(LIBRARY_QUERIES.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  /** What is DM only changed: of what this tab shows, only its own list says so. The others are read anew by whoever shows them next. */
  const refreshMarks = () => Promise.all(LIBRARY_QUERIES.map((key) => queryClient.invalidateQueries({ queryKey: [key], refetchType: key === ADMIN_LIBRARY[0] ? 'active' : 'none' })));
  const markBook = (tag: string, dmOnly: boolean) => queryClient.setQueryData<AdminLibrary>(ADMIN_LIBRARY, (had) => had && { ...had, sources: had.sources.map((s) => (s.tag === tag ? { ...s, dmOnly } : s)) });

  const sources = sortSources(library.data?.sources ?? []);
  const duplicates = library.data?.duplicates ?? [];
  const agreeing = duplicates.filter((d) => !d.versions);
  const differing = duplicates.flatMap((d) => (d.versions ?? []).map((v, _, all) => ({
    ...v,
    allBooks: d.sources,
    dmOnly: d.dmOnly,
    twoEditions: all.length > 1,
    entry: { kind: d.kind, name: d.name, ...(d.className && { className: d.className }), edition: v.edition },
  })));
  // A phone has no room for the titles: there the tags, and the titles in the menu.
  const phone = !useMediaQuery('(min-width: 768px)');
  const titleOf = (tag: string) => sourceName(sources.find((s) => s.tag === tag) ?? { tag, name: null });
  const bookWord = phone ? tagLabel : titleOf;
  const hasTables = sources.some((s) => s.counts.tables !== undefined);
  const kinds: Kind[] = hasTables ? [...LIBRARY_KINDS, 'tables'] : [...LIBRARY_KINDS];
  const summed = { ...totalCounts(sources), ...(hasTables && { tables: sources.reduce((n, s) => n + count(s.counts, 'tables'), 0) }) };
  const total = afterDuplicates(summed, duplicates) as LibrarySource['counts'];
  const menuSource = menu && sources.find((s) => s.tag === menu.key);

  const classRows = [...(classes.data?.classes ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const subclassCount = (c: ClassListRow) => (classes.data?.subclasses ?? []).filter((s) => s.className === c.name).length;

  const setTexts = async (on: boolean) => {
    setTextsSaving(true);
    try {
      queryClient.setQueryData(ADMIN_SETTINGS, await adminService.updateSettings({ usersReadImportedTexts: on }));
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'The setting could not be saved.', 'error');
    } finally {
      setTextsSaving(false);
    }
  };

  const showVersion = async (body: ShownVersionBody) => {
    setVersionSaving(true);
    try {
      await api.setAdminShownVersion(body);
      await refresh();
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'The shown version could not be saved.', 'error');
    } finally {
      setVersionSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api.deleteAdminLibrarySource(deleting.tag);
      showToast(`Deleted ${sourceName(deleting)}.`, 'success');
      setDeleting(null);
      await refresh();
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'The book could not be deleted.', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  /** Bare "custom" (homebrew) and the SRD cannot be deleted. */
  const deletable = (s: LibrarySource) => !s.builtIn && s.tag.startsWith('custom:');

  const more = (s: LibrarySource) => (
    <span className={MORE_SLOT}><RowMore name={sourceName(s)} menuKey={s.tag} open={menu?.key === s.tag} onPress={toggleMenu} /></span>
  );

  /** The grid of counts from 1024 px: ring, name, one column per kind, "...". */
  // "Backgrounds" is wider than a narrow column, so its own is wider and it never runs into its neighbour.
  const counts = kinds.map((k) => `${k === 'backgrounds' ? 92 : kinds.length > 8 ? 72 : 80}px`).join(' ');
  const columns = { gridTemplateColumns: `40px minmax(0,1fr) ${counts} 44px` };
  const gridRow = 'grid min-h-16 items-center border-t border-hairline py-3';
  const cells = (counts: LibrarySource['counts'], bold?: boolean) => kinds.map((k) => (
    <span key={k} role="cell" className={`text-center text-sm tabular-nums text-ink ${bold ? 'font-semibold' : ''}`}>{count(counts, k)}</span>
  ));

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <p className="min-w-0 flex-1 basis-56 text-sm text-ink-muted">Books on this server. Every campaign and the builder without a campaign read from here.</p>
        <Button variant="primary" className="h-11 max-sm:w-full" icon={Upload} onClick={() => setImportOpen(true)}>Import book</Button>
      </div>

      <RowGroup title="Books" icon={BookOpen} headAs="h2" count={sources.length || undefined} {...handlers}>
        {library.isError && <LoadError message={apiErrorMessage(library.error) ?? 'The library could not be loaded.'} onRetry={() => void library.refetch()} />}
        {library.isPending && <LoadingRows label="Loading the library" />}
        {library.data && (wide ? (
          <div role="table" aria-label="Books">
            <div role="row" className="grid pb-3 text-sm text-ink-muted [&>[role=columnheader]]:[text-box:trim-both_cap_alphabetic]" style={columns}>
              <span />
              <span role="columnheader"><span className="sr-only">Book</span></span>
              {kinds.map((k) => <span key={k} role="columnheader" className="text-center">{kindLabel(k)}</span>)}
              <span />
            </div>
            {sources.map((s) => (
              <div key={s.tag} role="row" data-menu={s.tag} className={gridRow} style={columns}>
                {bookRing}
                <span role="rowheader" className="min-w-0 pl-3"><RowText title={sourceName(s)} line={bookLine(s)} /></span>
                {cells(s.counts)}
                <span role="cell" className="flex justify-end">{more(s)}</span>
              </div>
            ))}
            <div role="row" className={`${gridRow} min-h-0! pb-0! [&>*]:[text-box:trim-both_cap_alphabetic]`} style={columns}>
              <span />
              <span role="rowheader" className="pl-3 text-base font-semibold text-ink">All books, after duplicates</span>
              {cells(total, true)}
              <span />
            </div>
          </div>
        ) : (
          <>
            {sources.map((s) => (
              <Row
                key={s.tag}
                data-menu={s.tag}
                lead={bookRing}
                title={sourceName(s)}
                line={(
                  <>
                    {bookLine(s)}
                    {/* flow-root: the wrapper's 12 px do not collapse into the lines of parts around them. */}
                    <span className="row-line flow-root">{facts(...kinds.filter((k) => count(s.counts, k) > 0).map((k) => counted(k, count(s.counts, k))))}</span>
                  </>
                )}
                trailing={more(s)}
              />
            ))}
            <Row
              title="All books, after duplicates"
              line={facts(...kinds.filter((k) => count(total, k) > 0).map((k) => counted(k, count(total, k))))}
            />
          </>
        ))}
      </RowGroup>

      {library.data && sources.length > 0 && <DmOnlyGroup everyoneCreates={settings.data?.usersCreateCampaigns === true} sources={sources} onBook={markBook} onChanged={() => void refreshMarks()} />}

      <RowGroup title="Who reads book texts" icon={Eye} headAs="h2" note="Outside a campaign. In a campaign, its DM decides.">
        <Row title="Administrators" trailing={<span className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">Always</span>} />
        <Row
          title="Other accounts"
          line="May read them."
          trailing={(
            <OnOff
              label="May read"
              checked={settings.data?.usersReadImportedTexts ?? false}
              disabled={!settings.data || textsSaving}
              onChange={(on) => void setTexts(on)}
            />
          )}
        />
        <Row title="Players in a campaign" trailing={<span className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">Per campaign</span>} />
      </RowGroup>

      {/* The names whose books differ, each with its choice, then those that have none. */}
      {(differing.length > 0 || agreeing.length === 0) && <RowGroup title="In several books" icon={Copy} headAs="h2" count={differing.length || undefined} note="Each name is shown once, from its fullest book, the one with the most content. Pick another book here, or let players choose.">
        {duplicates.length === 0 && library.data && <Row title="No name is in several books." />}
        {differing.map(({ entry, allBooks, dmOnly, sources: books, twoEditions, fullest, shown }) => (
          <Row
            key={Object.values(entry).join('|')}
            stack="phone"
            lead={kindRing(entry.kind)}
            title={entry.name}
            line={facts(kindWord(entry.kind), entry.className, twoEditions && entry.edition, inBooks(allBooks, bookWord), dmOnlyIn(dmOnly, bookWord))}
            trailing={(
              <span className="flex items-center gap-2 max-md:w-full">
                <Select
                  aria-label={`Shown book of ${entry.name}`}
                  value={shown ?? ''}
                  disabled={versionSaving}
                  fit
                  onChange={(e) => void showVersion({ ...entry, source: e.target.value || null })}
                  optionLine={(tag) => (tag === 'players' ? 'Each player picks the book.' : phone ? titleOf(tag || fullest) : undefined)}
                  className="w-80 max-md:-ml-3 max-md:flex-1 md:-my-1.5"
                >
                  <option value="">{FULLEST} ({bookWord(fullest)})</option>
                  {books.filter((tag) => tag !== fullest || tag === shown).map((tag) => <option key={tag} value={tag}>{bookWord(tag)}</option>)}
                  <option value="players">Players choose</option>
                </Select>
                {/* The way back to the default, in a slot of its own, its ink ending on the head's right line. */}
                <span className="-my-2.5 -mr-3.5 size-11">
                  {shown && (
                    <Tooltip content="Back to the fullest book." float>
                      <button
                        type="button"
                        aria-label={`Back to the fullest book for ${entry.name}`}
                        disabled={versionSaving}
                        className="grid size-11 place-items-center rounded-ui text-ink-muted hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand"
                        onClick={() => void showVersion({ ...entry, source: null })}
                      >
                        <RotateCcw className="size-5" aria-hidden="true" />
                      </button>
                    </Tooltip>
                  )}
                </span>
              </span>
            )}
          />
        ))}
      </RowGroup>}

      {agreeing.length > 0 && <RowGroup title="In several books, no choice" icon={Copy} headAs="h2" count={agreeing.length} note="Creatures, spells and items are listed once for each book. For everything else, the lists show the book named here.">
        {(allDuplicates ? agreeing : agreeing.slice(0, DUPLICATES_SHOWN)).map((d) => (
          <Row
            key={`${d.kind}|${d.className}|${d.name}`}
            lead={kindRing(d.kind)}
            title={d.name}
            line={facts(kindWord(d.kind), d.className, d.shown.length > 0 && d.shown.length < d.sources.length && `Shown from ${d.shown.map(bookWord).join(' and ')}`, inBooks(d.sources, bookWord), dmOnlyIn(d.dmOnly, bookWord))}
          />
        ))}
        {!allDuplicates && agreeing.length > DUPLICATES_SHOWN && (
          <Button variant="soft" className="mt-3 h-11 w-full" onClick={() => setAllDuplicates(true)}>Show all {agreeing.length}</Button>
        )}
      </RowGroup>}

      <LibraryData tables={library.data && hasTables ? (summed as LibrarySource['counts']).tables : undefined} onTables={() => void refresh()} />

      <IconGroup
        title="Classes"
        icon={GraduationCap}
        note={`${classRows.length} after duplicates. The icon shows in the Library, the builder and on sheets.`}
        rows={classRows.map((c) => ({ id: c.id, name: c.name, line: facts(tagLabel(c.source), countOf('subclasses', subclassCount(c))), symbol: classSymbol(c), open: () => setIconFor({ kind: 'class', row: c }) }))}
      />
      {(['species', 'feat'] as const).map((kind) => {
        const key = kind === 'feat' ? 'feats' : 'species';
        const rows = [...(options.data?.[key] ?? [])].sort((a, b) => a.name.localeCompare(b.name));
        return (
          <IconGroup
            key={kind}
            title={KIND_LABELS[key]}
            icon={KIND_ICONS[key]}
            note={`${rows.length} after duplicates. The icon shows in the Library, the builder and on sheets.`}
            rows={rows.map((r) => ({ id: r.id, name: r.name, line: tagLabel(r.source), symbol: { src: originSymbol(kind, r).src, ring: CHOICE_RING }, open: () => setIconFor({ kind, row: r }) }))}
          />
        );
      })}

      {menu && menuSource && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${sourceName(menuSource)}`}
          sheetTitle={sourceName(menuSource)}
          asPanel
          items={[
            { kind: 'command', id: 'edit', label: 'Edit', run: () => setEditing(menuSource) },
            ...(deletable(menuSource)
              ? [{ kind: 'separator' as const, id: 'sep' }, { kind: 'command' as const, id: 'delete', label: 'Delete book', tone: 'danger' as const, run: () => setDeleting(menuSource) }]
              : []),
          ]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}

      <ImportBookDialog
        sources={sources}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(summary) => {
          if (summary) showToast(`Imported ${summary}.`, 'success');
          void refresh();
        }}
      />
      {editing && <EditBookDialog key={editing.tag} source={editing} onClose={() => setEditing(null)} onSaved={() => void refresh()} />}
      {iconFor && <ClassIconDialog key={iconFor.row.id} kind={iconFor.kind} row={iconFor.row} onClose={() => setIconFor(null)} onSaved={() => void refresh()} />}
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete book"
        subtitle={deleting ? sourceName(deleting) : undefined}
        icon={Trash2}
        message={deleting ? `Deletes the book ${tagLabel(deleting.tag)} and everything it brought. What is marked DM only or shown to players in it is forgotten, also if you import it again. This cannot be undone.` : ''}
        confirmLabel="Delete"
        isLoading={deleteBusy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
        list
      >
        {deleting && <BookLoses counts={deleting.counts} kinds={kinds} />}
      </ConfirmDialog>
    </>
  );
}

/** Edit: the book's title and edition. */
function EditBookDialog({ source, onClose, onSaved }: { source: LibrarySource; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(source.name ?? '');
  const [edition, setEdition] = useState<LibraryEdition>(source.edition);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unsaved = useUnsaved(name !== (source.name ?? '') || edition !== source.edition, onClose, { busy: saving });

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // An emptied name clears the title, so the tag's label shows again.
      await api.updateAdminLibrarySource(source.tag, { name: name.trim() || null, edition });
      onSaved();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The book could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal mid
      icon={Pencil}
      open
      onClose={unsaved.close}
      title={`Edit ${sourceName(source)}`}
      size="sm"
      closeDisabled={saving}
      phoneSheet
      footer={
        <div className={DIALOG_ACTIONS}>
          <Button variant="secondary" onClick={unsaved.close} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving}>Save</Button>
        </div>
      }
    >
      {unsaved.dialog}
      <FieldLabel htmlFor="book-name">Book name</FieldLabel>
      <Input id="book-name" className="mt-3 mb-4 h-11 text-base" value={name} onChange={(e) => setName(e.target.value)} placeholder={sourceName(source)} maxLength={100} />
      <ChoiceSegments label="Edition" value={edition} onChange={setEdition} options={[['2014', '2014'], ['2024', '2024']]} />
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </Modal>
  );
}
