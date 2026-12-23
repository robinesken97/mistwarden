// ============================================
// HandoutsPanel: pictures, campaign documents and lore notes as one list.
//
// The GM's list stands in folders (a folder head opens and closes; its menu by
// right click, long press or the context menu key), or as one list by time
// (the head's toggle, and while searching). A player's and a spectator's list
// is always by time: no folder name is drawn anywhere for them, whatever the
// server answers. The data and the requests are hooks/useHandouts.ts, the
// dialogs HandoutsDialogs.tsx. Draws no panel head: `headSlot` takes the GM's
// list toggle into the wrapper's.
// ============================================

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Ellipsis, Eye, EyeOff, FileText, Folder, List, Loader2, Plus, ScrollText, Search, Users, X } from 'lucide-react';
import AssetUploadModal from '@/components/assets/AssetUploadModal';
import DocumentReader from '@/components/documents/DocumentReader';
import { BlockHeader } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Input } from '@/components/ui/Input';
import type { MenuItem } from '@/components/ui/menu';
import { Row, RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { UPLOAD_EXTENSIONS } from '@/constants/uploadTypes';
import { useCampaign } from '@/contexts/CampaignContext';
import { useHandouts } from '@/hooks/useHandouts';
import { useLongPress } from '@/hooks/useLongPress';
import { AssetScope, AssetType } from '@/types';
import { cn } from '@/utils/cn';
import { matchesSearch } from '@/utils/folders';
import { handoutDate, handoutLead, timeGroups, type HandoutRow } from '@/utils/handouts';
import { BigPicture, HandoutDialogs, HandoutRing, type HandoutDialog } from './HandoutsDialogs';
import { LibraryScroll } from './LibraryScroll';
import PersonalNotes from './PersonalNotes';
import ScenesMenu from './ScenesMenu';

type Kind = 'all' | 'picture' | 'document';
const KINDS = [['all', 'All'], ['picture', 'Pictures'], ['document', 'Documents']] as const;
/** The chosen segment as the approved sketch fills it. */
const CHOSEN = 'bg-brand-ink/22 font-semibold text-ink';

const SEEN_ICON = { everyone: Eye, players: Users, hidden: EyeOff } as const;
/** The sketch's ghost select: a 20 px symbol and a 14 px chevron, filled while open. */
const WHO = 'h-9 min-h-0! w-auto! gap-1! rounded-lg! py-0! pl-2! pr-1! text-ink-secondary pointer-coarse:h-11 [&>svg:last-child]:ml-0 [&>svg:last-child]:size-3.5 [&>svg:last-child]:text-ink-secondary [&>svg:last-child]:[stroke-width:2.75] aria-expanded:bg-fill';
const MORE = 'grid size-11 shrink-0 place-items-center rounded-[10px] text-ink-secondary hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-fill';
/** A picture fills the whole ring; the line lies over it. */
const PICTURE_RING = 'relative block size-10 shrink-0 overflow-hidden rounded-full after:absolute after:inset-0 after:rounded-full after:border-[1.5px] after:border-float-edge';
const CAP = '[text-box:trim-both_cap_alphabetic]';
const NONE = 'mx-6 mt-6 text-center text-sm leading-5 text-ink-muted';

interface Menu {
  /** A row's key, or `f:<folder>`. */
  key: string;
  rect: { left: number; right: number; top: number; bottom: number };
  from: HTMLElement;
  align: 'left' | 'right';
}

export default function HandoutsPanel({ headSlot }: { headSlot?: HTMLElement | null }) {
  const h = useHandouts();
  const { campaign } = useCampaign();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [menu, setMenu] = useState<Menu | null>(null);
  const [dialog, setDialog] = useState<HandoutDialog | null>(null);
  const [editNote, setEditNote] = useState(false);
  const [uploadDoc, setUploadDoc] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadTo = useRef('');

  const q = query.trim();
  const shown = h.rows.filter((r) => (kind === 'all' || (kind === 'picture') === (r.kind === 'picture')) && matchesSearch(r.name, q));
  const inFolders = h.isGM && !h.flat && !q;
  const names = new Map(h.players.map((m) => [m.userId, m.user?.displayName ?? 'Player']));
  const nameOf = (id: string) => names.get(id) ?? 'Player';
  const now = new Date();

  const pickFiles = (folder: string) => {
    uploadTo.current = folder;
    fileInput.current?.click();
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const folder = uploadTo.current;
    const added = await h.addPictures(Array.from(files), folder);
    if (fileInput.current) fileInput.current.value = '';
    // Added from the "+": they are in no folder, so the folder window asks where they go (closing it leaves them).
    if (!folder && added.length > 0) setDialog({ type: 'move', keys: added });
  };
  const openRow = (row: HandoutRow, edit = false) => {
    setEditNote(edit);
    h.open(row.key);
  };
  const newLore = async () => {
    const key = await h.newLore();
    if (!key) return;
    setEditNote(true);
    h.open(key);
  };

  // ---- menus ----

  const addItems: MenuItem[] = [
    { kind: 'command', id: 'pictures', label: 'Upload pictures', run: () => pickFiles('') },
    { kind: 'command', id: 'document', label: 'Upload document', run: () => setUploadDoc(true) },
    { kind: 'command', id: 'library', label: 'Add from library', run: () => { void h.loadLibrary(); setDialog({ type: 'add' }); } },
    { kind: 'command', id: 'lore', label: 'New lore note', run: () => { void newLore(); }, busy: h.busyKey === 'new-lore' ? { active: true, label: 'New lore note' } : undefined },
  ];

  const rowItems = (row: HandoutRow): MenuItem[] => {
    const items: MenuItem[] = [{ kind: 'command', id: 'open', label: 'Open', run: () => openRow(row) }];
    if (!row.mine) return items;
    if (row.kind === 'lore') items.push({ kind: 'command', id: 'edit', label: 'Edit', run: () => openRow(row, true) });
    if (row.kind === 'picture') items.push({ kind: 'command', id: 'rename', label: 'Rename', run: () => setDialog({ type: 'rename', key: row.key }) });
    const remove = row.kind === 'picture' ? 'Remove' : row.kind === 'document' && row.doc.shared ? 'Remove from campaign' : 'Delete';
    items.push(
      { kind: 'command', id: 'move', label: 'Move to folder', run: () => setDialog({ type: 'move', keys: [row.key] }) },
      { kind: 'separator', id: 'end' },
      { kind: 'command', id: 'remove', label: remove, tone: 'danger', run: () => setDialog({ type: 'remove', key: row.key }) },
    );
    return items;
  };

  const folderItems = (name: string): MenuItem[] => {
    const folder = h.folders.find((f) => f.name === name);
    if (!folder) return [];
    const items: MenuItem[] = [{ kind: 'command', id: 'add', label: 'Add pictures here', run: () => pickFiles(name), busy: h.uploading ? { active: true, label: 'Adding pictures.' } : undefined }];
    // Rules is the rulebooks' own top folder: renamed, its documents would only move one level down, under Rules again.
    if (folder.order || name !== 'Rules') items.push({ kind: 'command', id: 'rename', label: 'Rename', run: () => setDialog({ type: 'renameFolder', name }) });
    const { order } = folder;
    if (order) {
      items.push(
        { kind: 'separator', id: 'order' },
        { kind: 'command', id: 'up', label: 'Move up', disabled: !order.up, run: () => { void h.moveFolder(name, -1); } },
        { kind: 'command', id: 'down', label: 'Move down', disabled: !order.down, run: () => { void h.moveFolder(name, 1); } },
      );
    }
    return items;
  };

  const menuRow = menu && h.rows.find((r) => r.key === menu.key);
  const menuName = !menu ? '' : menu.key.startsWith('f:') ? menu.key.slice(2) : menuRow?.name ?? '';
  const menuItems = !menu || !h.isGM ? [] : menu.key.startsWith('f:') ? folderItems(menuName) : menuRow ? rowItems(menuRow) : [];

  const openMenu = (from: HTMLElement, at?: { x: number; y: number }) => {
    const key = from.dataset.menu;
    if (!key) return;
    setMenu({
      key, from,
      rect: at ? { left: at.x, right: at.x, top: at.y, bottom: at.y } : from.getBoundingClientRect(),
      align: at ? 'left' : 'right',
    });
  };
  const press = useLongPress((at, on) => openMenu(on as HTMLElement, { x: at.clientX, y: at.clientY }), { within: '[data-menu]' });
  const menuTarget = (target: EventTarget) => (target as Element).closest<HTMLElement>('[data-menu]');
  const { takeContextMenu, ...pressHandlers } = press;
  const menuHandlers = h.isGM ? {
    ...pressHandlers,
    onContextMenu: (e: React.MouseEvent) => {
      if (takeContextMenu(e)) return;
      const from = menuTarget(e.target);
      if (!from) return;
      e.preventDefault();
      openMenu(from, e.button === 2 ? { x: e.clientX, y: e.clientY } : undefined);
    },
    // Safari on a Mac sends no contextmenu for the keyboard's ways in.
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
      const from = menuTarget(e.target);
      if (!from) return;
      e.preventDefault();
      openMenu(from);
    },
  } : {};

  // ---- rows ----

  const lead = (row: HandoutRow) => row.kind === 'picture'
    ? <span className={PICTURE_RING}><img src={row.picture.thumbnailUrl} alt="" loading="lazy" className="size-full object-cover" /></span>
    : <HandoutRing icon={row.kind === 'lore' ? ScrollText : FileText} />;

  const whoSelect = (row: HandoutRow) => {
    const Icon = SEEN_ICON[row.seen];
    const said = handoutLead(row, true, nameOf);
    return (
      <Select
        aria-label={`Who sees ${row.name}: ${said}`}
        title={`Who sees it: ${said}.`}
        value={row.seen}
        display={<Icon className="size-5" aria-hidden="true" />}
        className={WHO}
        menuLook={{ align: 'end' }}
        disabled={h.busyKey === row.key}
        onChange={() => undefined}
        onPick={(to) => {
          if (to === 'players') {
            h.loadClassLines();
            setDialog({ type: 'who', key: row.key });
          } else if (to !== row.seen) void h.setSeen(row, to as 'everyone' | 'hidden');
        }}
      >
        <option value="everyone">Everyone</option>
        {row.kind !== 'lore' && <option value="players">Players</option>}
        <option value="hidden">Hidden</option>
      </Select>
    );
  };

  const line = (row: HandoutRow, underToday: boolean) => (
    // The sketch's separator is as tall as the capitals and stands 8 px from both parts, one more than the shared line's.
    <span className="library-row-parts text-sm [&>*+*]:pl-[1.0625rem]! [&>*+*]:before:left-2! [&>*+*]:before:top-0! [&>*+*]:before:h-[1cap]!">
      <span>{handoutLead(row, h.isGM, nameOf)}</span>
      {h.isGM && !inFolders && row.folder && <span>{row.folder}</span>}
      {/* A picture's and a lore note's updatedAt moves on a folder rename, too much to tell a player; 5b-2 D brings a real "shown at". */}
      {(h.isGM || row.kind === 'document') && <span>{handoutDate(row.date, now, underToday)}</span>}
    </span>
  );

  const list = (rows: HandoutRow[], underToday = false) => (
    <div className="row-list">
      {rows.map((row) => (
        <Row
          key={row.key}
          data-menu={h.isGM ? row.key : undefined}
          lead={lead(row)}
          title={row.name}
          line={line(row, underToday)}
          fill="hover:before:bg-ink/[.06]"
          className="[&_.row-title]:font-semibold!"
          trailing={h.isGM ? (
            <span className="relative z-10 -my-0.5 -mr-3 flex items-center gap-1">
              {row.mine && whoSelect(row)}
              {h.busyKey === row.key ? (
                <span role="status" aria-label={`Working on ${row.name}`} className="grid size-11 place-items-center text-ink-secondary"><Loader2 className="size-5 animate-spin" aria-hidden="true" /></span>
              ) : (
                <button
                  type="button"
                  data-menu={row.key}
                  aria-label={`More for ${row.name}`}
                  title="More."
                  aria-haspopup="menu"
                  aria-expanded={menu?.key === row.key}
                  onClick={(e) => (menu?.key === row.key ? setMenu(null) : openMenu(e.currentTarget))}
                  className={MORE}
                >
                  <Ellipsis className="size-5" aria-hidden="true" />
                </button>
              )}
            </span>
          ) : undefined}
        >
          <button type="button" aria-label={`Open ${row.name}`} onClick={() => openRow(row)} className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" />
        </Row>
      ))}
    </div>
  );

  // ---- the list ----

  const folderGroup = (folder: (typeof h.folders)[number], rows: HandoutRow[]) => {
    const isOpen = !h.folded.has(folder.name);
    const Chevron = isOpen ? ChevronDown : ChevronRight;
    const head = (
      <button
        type="button"
        data-menu={folder.name ? `f:${folder.name}` : undefined}
        // The count is set without a space, so the name read from the content would be "Act 12" for "Act 1" with 2.
        aria-label={`${folder.title}, ${rows.length} ${rows.length === 1 ? 'item' : 'items'}`}
        aria-expanded={isOpen}
        onClick={() => h.toggleFolder(folder.name)}
        // A long name wraps: the button is as tall as its lines, not the 44 px the finger rules give a head's button (hit-44 keeps
        // the tap area), and its tooltip wrapper is a block, or the head's cap trim would count one line.
        className="hit-44 block min-h-0! my-0! rounded-sm text-center select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
      >
        {/* Count and chevron are words of the name: no space before them, so they stay on the line of its last word. */}
        <span className={cn('block', CAP)}>
          {folder.title}
          <span className="whitespace-nowrap">
            <span className="ml-2 font-normal text-ink-muted">{rows.length}</span>
            {/* Centred on the capitals. 12 px of ink to the head's line on both sides: the right chevron's ink is narrower than the open one's. */}
            <Chevron strokeWidth={2.75} className={cn('inline-block size-3.5 align-[calc(.5cap_-_.4375rem)]', isOpen ? 'ml-1.5 -mr-0.5' : 'ml-1 -mr-1')} aria-hidden="true" />
          </span>
        </span>
      </button>
    );
    return (
      <RowGroup as="div" key={folder.name}>
        <BlockHeader as="h3" tone="sub" size={16} className={cn(!isOpen && 'mb-0!')}>
          {folder.name ? <Tooltip className="flex!" side="bottom" content="Right-click for more.">{head}</Tooltip> : head}
        </BlockHeader>
        {isOpen && list(rows)}
      </RowGroup>
    );
  };

  const groups = inFolders
    ? h.folders
      .map((folder) => ({ folder, rows: folder.rows.filter((r) => shown.includes(r)) }))
      .filter((g) => g.rows.length > 0)
      .map((g) => folderGroup(g.folder, g.rows))
    : timeGroups(shown, now).map((period) => (
      <RowGroup as="div" key={period.key} title={period.title} count={period.rows.length}>
        {list(period.rows, period.key === 'today')}
      </RowGroup>
    ));

  const empty = h.rows.length === 0
    ? (h.isGM ? 'No handouts yet. Add pictures and documents, file them in folders and show them to your players.' : 'Nothing has been shown to you yet.')
    : shown.length > 0 ? null
      : q ? 'Nothing is named like that.' : kind === 'picture' ? 'No pictures here.' : 'No documents here.';

  // A lore note is read and edited in the panel's place, in the Notes panel's own view.
  if (h.opened?.kind === 'lore') {
    return (
      <div className="flex h-full min-h-0 flex-col p-3">
        <PersonalNotes only={{ noteId: h.opened.id, edit: editNote && h.opened.mine, back: 'Back to handouts', onClose: () => { h.open(null); setEditNote(false); void h.reload(); } }} />
      </div>
    );
  }

  const toggle = h.isGM && (
    <Tooltip side="bottom" content={h.flat ? 'Show folders.' : 'Show one list.'}>
      <Button variant="soft-ghost" iconOnly icon={h.flat ? Folder : List} className="[&>svg]:size-5 [&>svg]:[stroke-width:1.6]" aria-label="One list without folders" aria-pressed={h.flat} onClick={h.toggleFlat} />
    </Tooltip>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {headSlot && toggle && createPortal(toggle, headSlot)}
      <div className="shrink-0 border-b border-hairline px-4 pt-6 pb-3">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1 rounded-ui bg-fill">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search handouts" aria-label="Search handouts" className={cn('h-11 border-transparent bg-transparent pl-[37px] text-base [&::-webkit-search-cancel-button]:hidden', query && 'pr-11')} />
            {query && (
              <button type="button" aria-label="Clear the search" onClick={() => setQuery('')} className="absolute right-0 top-0 grid size-11 place-items-center rounded-[10px] text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                <X className="size-[18px]" aria-hidden="true" />
              </button>
            )}
          </div>
          {!headSlot && toggle}
          {h.isGM && (h.uploading ? (
            <span role="status" aria-label="Adding pictures." className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-fill text-brand-ink"><Loader2 className="size-5 animate-spin" aria-hidden="true" /></span>
          ) : (
            <ScenesMenu label="Add" title="Add." items={addItems} buttonClassName="grid size-11 shrink-0 place-items-center rounded-[10px] bg-fill text-brand-ink hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <Plus className="size-5" aria-hidden="true" />
            </ScenesMenu>
          ))}
        </div>
        <ChoiceSegments label="Show" hideLabel value={kind} options={KINDS} onChange={setKind} chosenClass={{ all: CHOSEN, picture: CHOSEN, document: CHOSEN }} className="mt-3 [&_[role=radio]]:font-semibold pointer-fine:[&_[role=radio]]:h-10" />
      </div>
      {h.error && <p role="alert" className={cn('mx-4 mt-6 text-center text-sm leading-5 text-danger-ink text-balance', CAP)}>{h.error}</p>}
      <LibraryScroll className="px-4">
        <div {...menuHandlers}>
          {h.loading ? (
            <p role="status" className={cn(NONE, 'flex items-center justify-center gap-2')}><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading</p>
          ) : empty ? <p className={cn(NONE, CAP)}>{empty}</p> : groups}
        </div>
      </LibraryScroll>

      {menu && menuItems.length > 0 && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${menuName}`} sheetTitle={menuName} items={menuItems} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}
      {h.isGM && (
        <>
          <input ref={fileInput} type="file" multiple accept={UPLOAD_EXTENSIONS.MAP.join(',')} className="hidden" onChange={(e) => { void upload(e.target.files); }} />
          <AssetUploadModal
            isOpen={uploadDoc}
            onClose={() => setUploadDoc(false)}
            // Uploaded at campaign scope, so it is the campaign's own and listed with no share step.
            onSuccess={() => { void h.reload(); }}
            defaultType={AssetType.DOCUMENT}
            defaultScope={AssetScope.CAMPAIGN}
            defaultCampaignId={campaign?.id}
          />
          <HandoutDialogs dialog={dialog} h={h} onClose={() => setDialog(null)} />
          {h.inUseDialog}
        </>
      )}
      <HandoutOpened h={h} />
    </div>
  );
}

/** What a row's press opens: a picture big, a document in the reader. It closes when a reload no longer lists it. */
function HandoutOpened({ h }: { h: ReturnType<typeof useHandouts> }) {
  const row = h.opened;
  return (
    <>
      <BigPicture row={row?.kind === 'picture' ? row : null} onClose={() => h.open(null)} />
      {row?.kind === 'document' && (
        <DocumentReader
          isOpen
          onClose={() => h.open(null)}
          documentId={row.id}
          name={row.name}
          filename={row.doc.filename}
          layer="overlay"
          canEdit={row.doc.canEdit === true}
          onSaved={() => { void h.reload(); }}
        />
      )}
    </>
  );
}
