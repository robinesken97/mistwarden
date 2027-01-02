// ============================================
// HandoutsPanel: pictures, campaign documents and lore notes as one list.
//
// The GM's list stands in folders (a folder head opens and closes; its menu by
// its "...", right click, long press or the context menu key), or as one list by time
// (the head's toggle, and while searching). A player's and a spectator's list
// is always by time: no folder name is drawn anywhere for them, whatever the
// server answers. The data and the requests are hooks/useHandouts.ts, the
// dialogs HandoutsDialogs.tsx. Draws no panel head: `headSlot` takes the GM's
// list toggle into the wrapper's.
// ============================================

import Unfold from '@/components/ui/Unfold';
import { memo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, FileText, FileUp, Folder, FolderInput, Image as ImageIcon, ImagePlus, Library, List, Loader2, Pencil, Plus, ScrollText, Trash2, Users } from 'lucide-react';
import AssetUploadModal from '@/components/assets/AssetUploadModal';
import DocumentReader from '@/components/documents/DocumentReader';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import type { MenuItem } from '@/components/ui/menu';
import { Row, RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import TitleTile from '@/components/ui/TitleTile';
import Tooltip from '@/components/ui/Tooltip';
import { UPLOAD_EXTENSIONS } from '@/constants/uploadTypes';
import { useCampaign } from '@/contexts/CampaignContext';
import { useHandouts } from '@/hooks/useHandouts';
import { AssetScope, AssetType } from '@/types';
import { cn } from '@/utils/cn';
import { matchesSearch } from '@/utils/folders';
import { sharedRows, useRowsNear } from '@/hooks/useRowsNear';
import { handoutDate, handoutLead, timeGroups, type HandoutRow } from '@/utils/handouts';
import { BigPicture, HandoutDialogs, HandoutRing, type HandoutDialog } from './HandoutsDialogs';
import { LibraryScroll } from './LibraryScroll';
import { sameData } from './log/sameData';
import { CAP, CHOSEN, FolderHead, LIST_SCROLL, ListSearch, NONE, PLUS_BUTTON, RowMore, SEGMENTS, useRowMenu } from './panelList';
import PersonalNotes from './PersonalNotes';
import ScenesMenu from './ScenesMenu';
import { tourAnchor } from './tour/tourSteps';

type Kind = 'all' | HandoutRow['kind'];
const KINDS = [['all', 'All'], ['picture', 'Pictures'], ['document', 'Documents'], ['lore', 'Lore']] as const;

const SEEN_ICON = { everyone: Eye, players: Users, hidden: EyeOff } as const;
/** The sketch's ghost select: a 20 px symbol and a 14 px chevron, filled while open. */
const WHO = 'h-9 min-h-0! w-auto! gap-1! rounded-lg! py-0! pl-2! pr-1! text-ink-secondary pointer-coarse:h-11 [&>svg:last-child]:ml-0 [&>svg:last-child]:size-3.5 [&>svg:last-child]:text-ink-secondary [&>svg:last-child]:[stroke-width:2.75] aria-expanded:bg-fill';
/** A picture fills the whole ring; the line lies over it. */
const PICTURE_RING = 'relative block size-10 shrink-0 overflow-hidden rounded-full after:absolute after:inset-0 after:rounded-full after:border-[1.5px] after:border-float-edge';

export default function HandoutsPanel({ headSlot }: { headSlot?: HTMLElement | null }) {
  const h = useHandouts();
  const { campaign } = useCampaign();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [dialog, setDialog] = useState<HandoutDialog | null>(null);
  const [editNote, setEditNote] = useState(false);
  const [uploadDoc, setUploadDoc] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadTo = useRef('');
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu(h.isGM);

  const q = query.trim();
  const shown = h.rows.filter((r) => (kind === 'all' || kind === r.kind) && matchesSearch(r.name, q));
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
    { kind: 'command', id: 'pictures', icon: ImagePlus, label: 'Upload pictures', run: () => pickFiles('') },
    { kind: 'command', id: 'document', icon: FileUp, label: 'Upload document', run: () => setUploadDoc(true) },
    { kind: 'command', id: 'library', icon: Library, label: 'Add from library', run: () => { void h.loadLibrary(); setDialog({ type: 'add' }); } },
    { kind: 'command', id: 'lore', icon: ScrollText, label: 'New lore note', run: () => { void newLore(); }, busy: h.busyKey === 'new-lore' ? { active: true, label: 'New lore note' } : undefined },
  ];

  const rowItems = (row: HandoutRow): MenuItem[] => {
    const items: MenuItem[] = [{ kind: 'command', id: 'open', icon: Eye, label: 'Open', run: () => openRow(row) }];
    if (!row.mine) return items;
    if (row.kind === 'lore') items.push({ kind: 'command', id: 'edit', icon: Pencil, label: 'Edit', run: () => openRow(row, true) });
    if (row.kind === 'picture') items.push({ kind: 'command', id: 'rename', icon: Pencil, label: 'Rename', run: () => setDialog({ type: 'rename', key: row.key }) });
    const remove = row.kind === 'picture' ? 'Remove' : row.kind === 'document' && row.doc.shared ? 'Remove from campaign' : 'Delete';
    items.push(
      { kind: 'command', id: 'move', icon: FolderInput, label: 'Move to folder', run: () => setDialog({ type: 'move', keys: [row.key] }) },
      { kind: 'separator', id: 'end' },
      { kind: 'command', id: 'remove', icon: Trash2, label: remove, tone: 'danger', run: () => setDialog({ type: 'remove', key: row.key }) },
    );
    return items;
  };

  const folderItems = (name: string): MenuItem[] => {
    const folder = h.folders.find((f) => f.name === name);
    if (!folder) return [];
    const items: MenuItem[] = [{ kind: 'command', id: 'add', icon: ImagePlus, label: 'Add pictures here', run: () => pickFiles(name), busy: h.uploading ? { active: true, label: 'Adding pictures.' } : undefined }];
    // Rules is the rulebooks' own top folder: renamed, its documents would only move one level down, under Rules again.
    if (folder.order || name !== 'Rules') items.push({ kind: 'command', id: 'rename', icon: Pencil, label: 'Rename', run: () => setDialog({ type: 'renameFolder', name }) });
    const { order } = folder;
    if (order) {
      items.push(
        { kind: 'separator', id: 'order' },
        { kind: 'command', id: 'up', icon: ArrowUp, label: 'Move up', disabled: !order.up, run: () => { void h.moveFolder(name, -1); } },
        { kind: 'command', id: 'down', icon: ArrowDown, label: 'Move down', disabled: !order.down, run: () => { void h.moveFolder(name, 1); } },
      );
    }
    return items;
  };

  const menuRow = menu && h.rows.find((r) => r.key === menu.key);
  const menuName = !menu ? '' : menu.key.startsWith('f:') ? menu.key.slice(2) : menuRow?.name ?? '';
  const menuItems = !menu || !h.isGM ? [] : menu.key.startsWith('f:') ? folderItems(menuName) : menuRow ? rowItems(menuRow) : [];

  // ---- rows ----

  /** What a row's controls do, the newest each time: a row is drawn again for what it shows, not for these. */
  const acts = useRef<RowActs>(null!);
  acts.current = {
    open: openRow,
    see: (row, to) => {
      if (to === 'players') {
        h.loadClassLines();
        setDialog({ type: 'who', key: row.key });
      } else if (to !== row.seen) void h.setSeen(row, to as 'everyone' | 'hidden');
    },
  };
  /** The rows near the part on screen, over all folders and months. */
  const near = useRowsNear(Infinity, JSON.stringify([kind, query, h.flat]));
  const shared = sharedRows(near.drawn);
  const list = (rows: HandoutRow[], underToday = false) => (
    <div className="row-list">
      {shared.take(rows).map((row) => (
        <HandoutLine key={row.key} row={row} said={handoutLead(row, h.isGM, nameOf)} saidToGm={h.isGM ? handoutLead(row, true, nameOf) : ''} folder={h.isGM && !inFolders ? row.folder : ''}
          date={row.date ? handoutDate(row.date, now, underToday) : ''} isGM={h.isGM} busy={h.busyKey === row.key} menuOpen={menu?.key === row.key} onMenu={toggleMenu} acts={acts} />
      ))}
    </div>
  );

  // ---- the list ----

  const folderGroup = (folder: (typeof h.folders)[number], rows: HandoutRow[]) => {
    const isOpen = !h.folded.has(folder.name);
    return (
      <RowGroup as="div" key={folder.name}>
        <FolderHead title={folder.title} count={rows.length} unit="item" open={isOpen} menuKey={h.isGM && folder.name ? `f:${folder.name}` : undefined} menuOpen={!!folder.name && menu?.key === `f:${folder.name}`} onToggle={() => h.toggleFolder(folder.name)} />
        <Unfold open={isOpen}>{isOpen && list(rows)}</Unfold>
      </RowGroup>
    );
  };

  const isShown = new Set(shown);
  const groups = inFolders
    ? h.folders
      .map((folder) => ({ folder, rows: folder.rows.filter((r) => isShown.has(r)) }))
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
      : q ? 'Nothing is named like that.' : kind === 'picture' ? 'No pictures here.' : kind === 'lore' ? 'No lore notes here.' : 'No documents here.';

  // A lore note is read and edited in the panel's place, in the Notes panel's own view.
  if (h.opened?.kind === 'lore') {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <PersonalNotes only={{ noteId: h.opened.id, edit: editNote && h.opened.mine, stamp: h.opened, back: 'Back to handouts', readers: h.opened.mine ? (h.opened.seen === 'everyone' ? 'Everyone in the campaign can read this.' : 'Only you can read this until you show it in Handouts.') : undefined, onClose: () => { h.open(null); setEditNote(false); void h.reload(); } }} />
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
      <ListSearch
        label="Search handouts"
        value={query}
        onChange={setQuery}
        buttons={(
          <>
            {!headSlot && toggle}
            {h.isGM && (h.uploading ? (
              <span role="status" aria-label="Adding pictures." className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-fill text-brand-ink"><Loader2 className="size-5 animate-spin" aria-hidden="true" /></span>
            ) : (
              <ScenesMenu label="Add" title="Add." sheetLead={<TitleTile icon={Plus} />} asPanel items={addItems} buttonClassName={PLUS_BUTTON}>
                <Plus className="size-5" aria-hidden="true" />
              </ScenesMenu>
            ))}
          </>
        )}
      >
        <ChoiceSegments label="Show" hideLabel fit value={kind} options={KINDS} onChange={setKind} chosenClass={{ all: CHOSEN, picture: CHOSEN, document: CHOSEN, lore: CHOSEN }} className={SEGMENTS} />
      </ListSearch>
      {h.error && <p role="alert" className={cn('mx-4 mt-6 text-center text-sm leading-5 text-danger-ink text-balance', CAP)}>{h.error}</p>}
      <LibraryScroll className={LIST_SCROLL}>
        <div {...menuHandlers}>
          {h.loading ? (
            <p role="status" className={cn(NONE, 'flex items-center justify-center gap-2')}><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading</p>
          ) : empty ? <p className={cn(NONE, CAP)}>{empty}</p> : <>{groups}{shared.more() && <div ref={near.end} />}</>}
        </div>
      </LibraryScroll>

      {menu && menuItems.length > 0 && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${menuName}`} sheetTitle={menuName} sheetLead={<TitleTile icon={!menuRow ? Folder : menuRow.kind === 'picture' ? ImageIcon : menuRow.kind === 'lore' ? ScrollText : FileText} />} asPanel items={menuItems} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}
      {h.isGM && (
        <>
          <input ref={fileInput} type="file" multiple accept={UPLOAD_EXTENSIONS.MAP.join(',')} className="hidden" onChange={(e) => { void upload(e.target.files); }} />
          <AssetUploadModal
            isOpen={uploadDoc}
            onClose={() => setUploadDoc(false)}
            // Uploaded at campaign scope, so it is the campaign's own and listed with no share step.
            onSuccess={(asset, sees) => {
              void h.reload().then(() => {
                if (sees !== 'players') return;
                h.loadClassLines();
                setDialog({ type: 'who', key: `d:${asset.id}` });
              });
            }}
            askAudience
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

interface RowActs {
  open: (row: HandoutRow) => void;
  /** Who sees it, picked at the row: 'players' asks which. */
  see: (row: HandoutRow, to: string) => void;
}

/** One handout. Memoised by what it shows: every visit to the tab reads the lists again, and a real campaign has hundreds of rows. */
const HandoutLine = memo(function HandoutLine({ row, said, saidToGm, folder, date, isGM, busy, menuOpen, onMenu, acts }: {
  row: HandoutRow; said: string; saidToGm: string; folder: string; date: string; isGM: boolean; busy: boolean; menuOpen: boolean;
  onMenu: (from: HTMLElement) => void; acts: RefObject<RowActs>;
}) {
  const SeenIcon = SEEN_ICON[row.seen];
  return (
    <Row
      data-tour={tourAnchor('handout', row.name)}
      data-menu={isGM ? row.key : undefined}
      lead={row.kind === 'picture'
        ? <span className={PICTURE_RING}><img src={row.picture.thumbnailUrl} alt="" loading="lazy" className="size-full object-cover" /></span>
        : <HandoutRing icon={row.kind === 'lore' ? ScrollText : FileText} />}
      title={row.name}
      line={(
        <span className="library-row-parts text-sm">
          <span>{said}</span>
          {folder && <span>{folder}</span>}
          {date && <span>{date}</span>}
        </span>
      )}
      fill="hover:before:bg-ink/[.06]"
      trailing={isGM ? (
        <span className="relative z-10 -my-0.5 -mr-3 flex items-center gap-1">
          {row.mine && (
            <Select
              aria-label={`Who sees ${row.name}: ${saidToGm}`}
              title={`Who sees it: ${saidToGm}.`}
              value={row.seen}
              display={<SeenIcon className="size-5" aria-hidden="true" />}
              className={WHO}
              menuLook={{ align: 'end' }}
              disabled={busy}
              onChange={() => undefined}
              onPick={(to) => acts.current.see(row, to)}
            >
              <option value="everyone">Everyone</option>
              {row.kind !== 'lore' && <option value="players">Players</option>}
              <option value="hidden">Hidden</option>
            </Select>
          )}
          {busy ? (
            <span role="status" aria-label={`Working on ${row.name}`} className="grid size-11 place-items-center text-ink-secondary"><Loader2 className="size-5 animate-spin" aria-hidden="true" /></span>
          ) : (
            <RowMore name={row.name} menuKey={row.key} open={menuOpen} onPress={onMenu} />
          )}
        </span>
      ) : undefined}
    >
      <button type="button" aria-label={`Open ${row.name}`} onClick={() => acts.current.open(row)} className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" />
    </Row>
  );
}, sameData);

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
