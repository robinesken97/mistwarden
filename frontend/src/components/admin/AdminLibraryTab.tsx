// Added for Mistwarden on 2026-12-11.
/**
 * Administration › Library: the server's books with their counts, who reads
 * the imported texts outside a campaign, the names two books share, the
 * classes' icons, and importing a book. From 1024 px the books are a grid
 * of counts; below, a row per book opens to its counts.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Ellipsis } from 'lucide-react';
import api from '@/services/api';
import { adminService } from '@/services/admin.service';
import { useToast } from '@/contexts/ToastContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { classSymbol } from '@/utils/libraryRowContent';
import Button from '@/components/ui/Button';
import CheckChip from '@/components/ui/CheckChip';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import type { LibraryEdition, LibrarySource, LibrarySourceCounts } from '@/types/librarySources';
import type { ClassListRow } from '@/types/classes';
import ImportBookDialog from './ImportBookDialog';
import ClassIconDialog from './ClassIconDialog';
import {
  KIND_LABELS, LIBRARY_KINDS, afterDuplicates, countOf, duplicateRows, importedDay, sortSources, sourceName, tagLabel, totalCounts,
} from './adminLibrary';

const ADMIN_LIBRARY = ['admin-library'] as const;
const ADMIN_SETTINGS = ['admin-settings'] as const;
const INSTANCE_CLASSES = ['campaign-classes', 'instance'] as const;

/** Every list a book's rows reach, by key prefix: the campaigns' and the instance's Library tabs and the builder's. */
const LIBRARY_QUERIES = ['admin-library', 'campaign-classes', 'campaign-class', 'character-options', 'campaign-sources', 'campaign-spells', 'instance-spells', 'campaign-items', 'instance-items'];

const CARD = 'rounded-[14px] border border-ink/10 bg-surface px-4 py-4 sm:px-5 lg:px-[22px] lg:py-5';
const H3 = 'font-body text-[19px] font-semibold text-ink';
const SUB = 'mt-1 text-sm text-ink-muted';
const SEP = <span aria-hidden="true" className="h-7 w-px justify-self-center bg-ink/15" />;
/** The Books grid from 1024 px: icon, name, rule, eight counts, rule, actions. */
const BOOK_GRID = 'grid grid-cols-[40px_260px_1px_repeat(8,minmax(0,1fr))_1px_44px] items-center gap-x-3.5';
const ROW = 'min-h-[60px] py-2 border-t border-ink/10';
/** A count: below 480 px a 44-px row, label left and number right; from 480 px a 56-px tile, number over label. */
const TILE = 'flex h-11 min-w-0 items-center justify-between gap-2 rounded-[10px] border border-ink/10 bg-canvas px-3 min-[480px]:h-14 min-[480px]:flex-col min-[480px]:justify-center min-[480px]:gap-1 min-[480px]:px-1';
/** The boards' plain button: grey outline on the raised surface, 36 px. */
const SMALL_BUTTON = 'inline-flex h-9 w-full items-center justify-center rounded-[10px] border border-ink/15 bg-surface-light px-3 text-sm font-medium text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50';
/** The text-access pills: 136 px, the dot fixed at the left so the dots line up, the label centred in the rest. */
const PILL = 'w-[136px] justify-start!';
const ROW44 = 'flex min-h-11 pointer-coarse:py-1 items-center justify-between gap-3 border-t border-ink/10 text-[0.9375rem] text-ink';

/** The book symbol of the boards, ringed green for the SRD, in the accent for an import. */
function BookIcon({ builtIn }: { builtIn: boolean }) {
  return (
    <span aria-hidden="true" className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-surface-light text-brand-ink ring-2 ring-inset', builtIn ? 'ring-success' : 'ring-brand')}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 21V5M8 7h7" />
      </svg>
    </span>
  );
}

function NameCell({ name, meta }: { name: string; meta: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-1.5">
      <b className="text-[0.9375rem] font-semibold leading-tight text-ink">{name}</b>
      <span className="text-[13.5px] leading-tight text-ink-muted lg:whitespace-nowrap">{meta}</span>
    </span>
  );
}

const Count = ({ n }: { n: number }) => (
  <span className={cn('text-center text-[0.9375rem] font-semibold tabular-nums', n === 0 ? 'text-ink-muted opacity-50' : 'text-ink')}>{n === 0 ? '–' : n}</span>
);

function Tiles({ counts }: { counts: LibrarySourceCounts }) {
  return (
    <div className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-4">
      {LIBRARY_KINDS.map((k) => (
        <span key={k} className={TILE}>
          <b className={cn('text-[0.9375rem] font-semibold tabular-nums', counts[k] === 0 ? 'text-ink-muted opacity-50' : 'text-ink')}>{counts[k] === 0 ? '–' : counts[k]}</b>
          <span className="order-first whitespace-nowrap text-sm text-ink-muted min-[480px]:order-none min-[480px]:text-[12.5px]">{KIND_LABELS[k]}</span>
        </span>
      ))}
    </div>
  );
}

/** What a book's meta line says: its tag, edition and when it came. */
function bookMeta(s: LibrarySource, phone: boolean): string {
  const when = s.builtIn ? (phone ? 'Built in' : 'Built in, imported on first start') : `${phone ? '' : 'Imported '}${importedDay(s.importedAt)}`;
  return `${tagLabel(s.tag)} · ${s.edition} · ${when}`;
}

/** The book's rows a Delete removes, in words. */
function countsInWords(counts: LibrarySourceCounts): string {
  const parts = LIBRARY_KINDS.filter((k) => counts[k] > 0).map((k) => countOf(k, counts[k]));
  return parts.length ? parts.join(', ') : 'no rows';
}

export default function AdminLibraryTab() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const wide = !useMediaQuery(COMPACT_LAYOUT_QUERY);
  const phone = !useMediaQuery('(min-width: 640px)');

  const library = useQuery({ queryKey: ADMIN_LIBRARY, queryFn: () => api.getAdminLibrary() });
  const classes = useQuery({ queryKey: INSTANCE_CLASSES, queryFn: () => api.listCampaignClasses(null) });
  const settings = useQuery({ queryKey: ADMIN_SETTINGS, queryFn: () => adminService.getSettings() });

  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<LibrarySource | null>(null);
  const [deleting, setDeleting] = useState<LibrarySource | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [iconFor, setIconFor] = useState<ClassListRow | null>(null);
  const [textsSaving, setTextsSaving] = useState(false);

  const refresh = () => Promise.all(LIBRARY_QUERIES.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));

  const sources = sortSources(library.data?.sources ?? []);
  const duplicates = library.data?.duplicates ?? [];
  const total = totalCounts(sources);
  const after = afterDuplicates(total, duplicates);
  const dupRows = duplicateRows(duplicates);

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

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api.deleteAdminLibrarySource(deleting.tag);
      showToast(`Deleted ${sourceName(deleting)}.`, 'success');
      setDeleting(null);
      setOpen(null);
      await refresh();
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'The book could not be deleted.', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  /** Bare "custom" (homebrew) and the SRD cannot be deleted. */
  const deletable = (s: LibrarySource) => !s.builtIn && s.tag.startsWith('custom:');

  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      <div className={cn('flex gap-3', phone ? 'flex-col items-stretch' : 'items-center justify-between gap-4')}>
        <div>
          <h2 className={cn('font-heading font-semibold text-ink', phone ? 'text-2xl' : 'text-[28px] leading-tight')}>Library</h2>
          <p className={SUB}>Books on this server. Every campaign and the builder without a campaign read from here.</p>
        </div>
        <Button onClick={() => setImportOpen(true)} className="flex h-11 items-center justify-center px-4! py-0! font-bold whitespace-nowrap">Import book</Button>
      </div>

      {library.isError && <p role="alert" className="text-sm text-danger-ink">{apiErrorMessage(library.error) ?? 'The library could not be loaded.'}</p>}

      {!wide && library.data && (
        <section className={CARD} aria-labelledby="lib-server">
          <h3 id="lib-server" className={H3}>On this server</h3>
          <p className={SUB}>All books together. Duplicates: {after}.</p>
          <div className="mt-3"><Tiles counts={total} /></div>
        </section>
      )}

      {library.data && (
        <section className={CARD} aria-labelledby="lib-books">
          <h3 id="lib-books" className={H3}>Books</h3>
          <p className={SUB}>{sources.length} source{sources.length === 1 ? '' : 's'}{wide ? ' on this server.' : '. Open a book for its counts.'}</p>
          {wide ? (
            <div className="mt-2" role="table" aria-label="Books">
              <div role="row" className={cn(BOOK_GRID, 'h-10 text-[0.9375rem] font-semibold text-ink')}>
                <span />
                <span role="columnheader">Book</span>
                <span />
                {LIBRARY_KINDS.map((k) => <span key={k} role="columnheader" className="text-center">{KIND_LABELS[k]}</span>)}
                <span />
                <span />
              </div>
              {sources.map((s) => (
                <div key={s.tag} role="row" className={cn(BOOK_GRID, ROW)}>
                  <BookIcon builtIn={s.builtIn} />
                  <span role="rowheader"><NameCell name={sourceName(s)} meta={bookMeta(s, false)} /></span>
                  {SEP}
                  {LIBRARY_KINDS.map((k) => <span key={k} role="cell" className="text-center"><Count n={s.counts[k]} /></span>)}
                  {SEP}
                  <span role="cell"><button
                    type="button"
                    aria-label={`Actions for ${sourceName(s)}`}
                    onClick={() => setEditing(s)}
                    className="grid size-11 place-items-center rounded-[10px] text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
                  >
                    <Ellipsis className="size-[18px]" aria-hidden="true" />
                  </button></span>
                </div>
              ))}
              <div role="row" className={cn(BOOK_GRID, 'min-h-[60px] py-2 border-t border-brand/45')}>
                <span />
                <span role="rowheader"><NameCell name="All books" meta={`after duplicates: ${after}`} /></span>
                {SEP}
                {LIBRARY_KINDS.map((k) => <span key={k} role="cell" className="text-center"><Count n={total[k]} /></span>)}
                {SEP}
                <span />
              </div>
            </div>
          ) : (
            <div className="mt-2">
              {sources.map((s) => {
                const isOpen = open === s.tag;
                return (
                  <div key={s.tag}>
                    <div className={cn('grid grid-cols-[40px_minmax(0,1fr)_1px_44px] items-center gap-x-3.5', ROW)}>
                      <BookIcon builtIn={s.builtIn} />
                      <NameCell name={sourceName(s)} meta={bookMeta(s, phone)} />
                      {SEP}
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={`Details for ${sourceName(s)}`}
                        onClick={() => setOpen(isOpen ? null : s.tag)}
                        className={cn('grid size-11 place-items-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-brand', isOpen ? 'bg-brand/12 text-brand-ink' : 'text-ink-muted')}
                      >
                        <ChevronDown className={cn('size-[18px] transition-transform', isOpen && 'rotate-180')} aria-hidden="true" />
                      </button>
                    </div>
                    {isOpen && (
                      <div className={cn('flex flex-col gap-3 border-t border-ink/10 pt-3 pb-3.5', !phone && 'pl-[54px]')}>
                        <Tiles counts={s.counts} />
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" className={SMALL_BUTTON} onClick={() => setEditing(s)}>Edit</button>
                          <button type="button" className={SMALL_BUTTON} disabled={!deletable(s)} onClick={() => setDeleting(s)}>Delete</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 min-[820px]:grid-cols-2 lg:gap-5">
        <section className={CARD} aria-labelledby="lib-texts">
          <h3 id="lib-texts" className={H3}>Who reads book texts</h3>
          <p className={SUB}>Outside a campaign. In a campaign, its GM decides.</p>
          <div className="mt-3">
            <div className={ROW44}>
              <span>Administrators</span>
              <CheckChip checked disabled readOnly className={PILL}><span className="flex-1 text-center">Always</span></CheckChip>
            </div>
            <div className={ROW44}>
              <span>Other accounts</span>
              <CheckChip
                checked={settings.data?.usersReadImportedTexts ?? false}
                disabled={!settings.data || textsSaving}
                onChange={(e) => void setTexts(e.target.checked)}
                className={PILL}
              >
                <span className="flex-1 text-center">May read</span>
              </CheckChip>
            </div>
            <div className={ROW44}>
              <span>Players in a campaign</span>
              <CheckChip checked={false} disabled readOnly className={PILL}><span className="flex-1 text-center">Per campaign</span></CheckChip>
            </div>
          </div>
        </section>
        <section className={CARD} aria-labelledby="lib-dups">
          <h3 id="lib-dups" className={H3}>In two books</h3>
          <p className={SUB}>Shown once, as the book version. A source filter shows both.</p>
          <div className="mt-3">
            {dupRows.length === 0 && library.data && <p className={cn(ROW44, 'text-ink-muted')}>No name is in two books.</p>}
            {dupRows.map((r) => (
              <div key={`${r.label}|${r.detail}`} className={ROW44}>
                <span>{r.label}</span>
                <span className="text-right text-sm text-ink-muted">{r.detail}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {classRows.length > 0 && (
        <section className={CARD} aria-labelledby="lib-classes">
          <h3 id="lib-classes" className={H3}>Classes</h3>
          <p className={SUB}>{classRows.length} after duplicates. The icon shows in the Library, the builder and on sheets.</p>
          {/* Column-first from 820 px: as many rows as half the classes, rounded up. */}
          <div
            className="mt-3 grid grid-cols-1 min-[820px]:grid-flow-col min-[820px]:grid-cols-2 min-[820px]:grid-rows-(--rows) min-[820px]:gap-x-8 lg:gap-x-10"
            style={{ '--rows': `repeat(${Math.ceil(classRows.length / 2)},auto)` } as React.CSSProperties}
          >
            {classRows.map((c) => (
              <div key={c.id} className={cn('grid items-center gap-x-3.5', ROW, phone ? 'grid-cols-[40px_minmax(0,1fr)_1px_96px]' : 'grid-cols-[40px_minmax(0,1fr)_1px_132px]')}>
                <SymbolDisc {...classSymbol(c)} className="size-10" />
                <NameCell name={c.name} meta={`${tagLabel(c.source)} · ${countOf('subclasses', subclassCount(c))}`} />
                {SEP}
                <button type="button" className={SMALL_BUTTON} aria-label={`Change icon for ${c.name}`} onClick={() => setIconFor(c)}>
                  {phone ? 'Change' : 'Change icon'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <ImportBookDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(summary) => {
          if (summary) showToast(`Imported ${summary}.`, 'success');
          void refresh();
        }}
      />
      {editing && (
        <EditBookDialog
          key={editing.tag}
          source={editing}
          onClose={() => setEditing(null)}
          onSaved={() => void refresh()}
          onDelete={wide && deletable(editing) ? () => { setDeleting(editing); setEditing(null); } : undefined}
        />
      )}
      {iconFor && <ClassIconDialog key={iconFor.id} row={iconFor} onClose={() => setIconFor(null)} onSaved={() => void refresh()} />}
      <ConfirmDialog
        isOpen={deleting !== null}
        title={deleting ? `Delete ${sourceName(deleting)}` : 'Delete book'}
        message={deleting
          ? `Delete ${sourceName(deleting)} (${tagLabel(deleting.tag)}) and everything it brought: ${countsInWords(deleting.counts)}. Campaigns no longer list it; sheets and tokens keep what they copied. This cannot be undone.`
          : ''}
        confirmLabel="Delete"
        isLoading={deleteBusy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

/** ⋯ or Edit: the book's title and edition; from 1024 px also its Delete. */
function EditBookDialog({ source, onClose, onSaved, onDelete }: { source: LibrarySource; onClose: () => void; onSaved: () => void; onDelete?: () => void }) {
  const [name, setName] = useState(source.name ?? '');
  const [edition, setEdition] = useState<LibraryEdition>(source.edition);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <Modal
      open
      onClose={onClose}
      title={`Edit ${sourceName(source)}`}
      size="sm"
      closeDisabled={saving}
      phoneSheet
      footer={
        <>
          {onDelete && <Button variant="danger" onClick={onDelete} disabled={saving} className="sm:mr-auto">Delete</Button>}
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm text-ink-muted">
          Book name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={sourceName(source)} maxLength={100} className="input-field min-h-11" />
        </label>
        <ChoiceSegments label="Edition" value={edition} onChange={setEdition} options={[['2014', '2014'], ['2024', '2024']]} />
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      </div>
    </Modal>
  );
}
