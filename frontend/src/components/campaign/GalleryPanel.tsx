// Added for Mistwarden on 2026-11-27.
/**
 * The Gallery panel. The GM files pictures in named folders and shows each
 * to every player or to chosen ones; a player sees the pictures shown to
 * them. A picture shown to a player opens on their screen (GalleryPopup).
 *
 * A gallery picture is uploaded as a map picture of the campaign, which the
 * server keeps from players until the gallery shows it to them.
 *
 * Mistwarden, 2026-12-14: the GM's view as the Scenes panel. The search
 * (with its hit count), All pictures and Add stay put at the top; under them
 * the pictures in no folder, then each folder in the GM's order (the server's
 * `folders`), folding per device, its ⋯ with Move up, Move down, Rename and
 * Add pictures here. A picture is a row: thumbnail, name, who sees it when
 * that is chosen players, ⋯ (Rename, Move to folder, Remove), and under it
 * Hidden | Everyone | Players, where Players opens a switch per player.
 * Tapping the row opens the picture big on the GM's screen only. Add uploads
 * the pictures, then asks for their folder (MoveToFolderDialog).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Images, Trash2, Pencil, FolderInput, Ellipsis, ArrowUp, ArrowDown, ImagePlus, List, Folder, Upload, Eye } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Field, Input } from '@/components/ui';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import type { MenuItem } from '@/components/ui/menu';
import ScenesMenu from './ScenesMenu';
import FolderRow from './FolderRow';
import MoveToFolderDialog from './MoveToFolderDialog';
import { LibraryEmpty, LibrarySearchRow } from './LibraryControls';
import { LIBRARY_SQUARE, LibraryScroll } from './LibraryScroll';
import { Avatar, StaticLibraryRow } from './LibraryRow';
import { matchesSearch } from '@/utils/folders';
import { optionalStorage } from '@/utils/optionalStorage';
import { sheetClassLevels } from '@/utils/rules/fifthEdition';
import { AssetScope, AssetType, type GalleryPicture } from '@/types';
import { UPLOAD_EXTENSIONS } from '@/constants/uploadTypes';
import { FIRST_LEVEL, pictureAddress } from './map/mapPictureLevel';

/** The GM's view, kept per device: 'all' is one list of every picture by name, else the folders. */
export const GALLERY_VIEW_KEY = 'mistwarden.galleryView';
/** The gallery folders folded in a campaign, kept per device. */
export const galleryFoldedKey = (campaignId: string) => `mistwarden.galleryFolders.${campaignId}`;

/** The file's name without its extension, as a picture's first name. */
const baseName = (file: File) => file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Picture';

type Seen = 'hidden' | 'everyone' | 'players';
const SEEN: readonly (readonly [Seen, string])[] = [['hidden', 'Hidden'], ['everyone', 'Everyone'], ['players', 'Players']];

const byName = (a: GalleryPicture, b: GalleryPicture) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
/** "Ada", "Ada and Bo", "Ada, Bo and Cy". */
export const nameList = (list: readonly string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** The folders in the server's order; one a picture is in that the order does not name yet (a stale list) goes last. */
export function galleryFolders(pictures: readonly GalleryPicture[], ordered: readonly string[] | undefined): string[] {
  const used = [...new Set(pictures.map((p) => p.folder ?? '').filter(Boolean))];
  const known = (ordered ?? []).filter((f) => used.includes(f));
  return [...known, ...used.filter((f) => !known.includes(f)).sort((a, b) => a.localeCompare(b))];
}

/** The folders with `name` one place up or down; null at the end. A gallery folder is one name: a "/" nests nothing. */
export function swapFolder(folders: readonly string[], name: string, dir: -1 | 1): string[] | null {
  const at = folders.indexOf(name);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= folders.length) return null;
  const next = [...folders];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

/** A name to give: a picture's or a folder's. */
type Naming = { kind: 'picture'; picture: GalleryPicture } | { kind: 'folder'; folder: string };

export default function GalleryPanel() {
  const { campaign, userRole } = useCampaign();
  const { socket } = useWebSocket();
  const panelHeader = useTableChrome((st) => st.panelHeader);
  const wideHeader = panelHeader?.tab === 'gallery' ? panelHeader.el : null;
  const campaignId = campaign?.id;
  const isGm = userRole === 'GM';
  const [pictures, setPictures] = useState<GalleryPicture[]>([]);
  const [order, setOrder] = useState<string[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [viewing, setViewing] = useState<GalleryPicture | null>(null);
  const [removing, setRemoving] = useState<GalleryPicture | null>(null);
  const [moving, setMoving] = useState<GalleryPicture[] | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [choosing, setChoosing] = useState<{ picture: GalleryPicture; chosen: string[]; refused?: string } | null>(null);
  const [classLines, setClassLines] = useState<Record<string, string> | null>(null);
  const [search, setSearch] = useState('');
  const [flat, setFlat] = useState(() => optionalStorage.getItem(GALLERY_VIEW_KEY) === 'all');
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const fileInput = useRef<HTMLInputElement>(null);
  /** The folder the next upload goes to: '' asks afterwards (Add), a name files them there (Add pictures here). */
  const uploadTo = useRef('');
  /** The class lines are read once, on the first player choice. */
  const classesAsked = useRef(false);

  const players = useMemo(
    () => (campaign?.memberships ?? []).filter((m) => m.role !== 'GM'),
    [campaign?.memberships]
  );

  const load = useCallback(async () => {
    if (!campaignId) return;
    try {
      const list = await api.listGallery(campaignId);
      setPictures(list.pictures);
      setOrder(list.folders);
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The gallery could not be loaded.');
    }
  }, [campaignId]);

  useEffect(() => { void load(); }, [load]);

  // Another page changed the gallery, or showed or hid a picture: read it again.
  useEffect(() => {
    if (!socket || !campaignId) return;
    const onChanged = (data: { campaignId: string }) => { if (data.campaignId === campaignId) void load(); };
    socket.onGalleryChanged(onChanged);
    return () => { socket.off('gallery.changed', onChanged); };
  }, [socket, campaignId, load]);

  useEffect(() => {
    if (!campaignId) return;
    try {
      const stored: unknown = JSON.parse(optionalStorage.getItem(galleryFoldedKey(campaignId)) ?? '[]');
      setFolded(new Set(Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : []));
    } catch {
      setFolded(new Set());
    }
  }, [campaignId]);

  const keepFolded = (next: Set<string>) => {
    setFolded(next);
    if (campaignId) optionalStorage.setItem(galleryFoldedKey(campaignId), JSON.stringify([...next]));
  };
  const toggleFolder = (folder: string) => {
    const next = new Set(folded);
    if (!next.delete(folder)) next.add(folder);
    keepFolded(next);
  };
  const toggleFlat = () => {
    optionalStorage.setItem(GALLERY_VIEW_KEY, flat ? 'folders' : 'all');
    setFlat(!flat);
  };

  const folders = useMemo(() => galleryFolders(pictures, order), [pictures, order]);

  const change = async (picture: GalleryPicture, body: Parameters<typeof api.updateGalleryPicture>[2]): Promise<string | null> => {
    if (!campaignId) return null;
    try {
      const { picture: saved } = await api.updateGalleryPicture(campaignId, picture.id, body);
      setPictures((all) => all.map((p) => (p.id === saved.id ? saved : p)));
      return null;
    } catch (err) {
      const message = apiErrorMessage(err) ?? 'The picture could not be changed.';
      setError(message);
      return message;
    }
  };

  const upload = async (files: FileList | null) => {
    if (!campaignId || !files?.length) return;
    const folder = uploadTo.current;
    setUploading(true);
    setError(null);
    const added: GalleryPicture[] = [];
    try {
      for (const file of [...files]) {
        // The type first: the server reads the parts in order (services/drawnPicture.ts).
        const form = new FormData();
        form.append('type', AssetType.MAP);
        form.append('scope', AssetScope.CAMPAIGN);
        form.append('campaignId', campaignId);
        form.append('name', baseName(file));
        form.append('tags', 'gallery');
        form.append('file', file);
        const { asset } = await api.uploadAsset(form);
        added.push((await api.addGalleryPicture(campaignId, { assetId: asset.id, name: baseName(file), folder })).picture);
      }
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The picture could not be added.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
      await load();
      // Add: the new pictures are in no folder; the folder dialog asks where they go (closing it leaves them there).
      if (!folder && added.length > 0) setMoving(added);
    }
  };
  const pickFiles = (folder: string) => {
    uploadTo.current = folder;
    fileInput.current?.click();
  };

  const remove = async () => {
    if (!campaignId || !removing) return;
    try {
      await api.removeGalleryPicture(campaignId, removing.id);
      setPictures((all) => all.filter((p) => p.id !== removing.id));
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The picture could not be removed.');
    } finally {
      setRemoving(null);
    }
  };

  /** Files the pictures in `folder` (null: no folder); answers a refusal's message for the dialog. */
  const refile = async (which: GalleryPicture[], folder: string | null): Promise<string | null> => {
    for (const p of which) {
      const refused = await change(p, { folder: folder ?? '' });
      if (refused) return refused;
    }
    setMoving(null);
    await load();
    return null;
  };

  const moveFolder = async (folder: string, dir: -1 | 1) => {
    const next = swapFolder(folders, folder, dir);
    if (!campaignId || !next) return;
    setError(null);
    try {
      setOrder((await api.orderGalleryFolders(campaignId, next)).folders);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not move that folder. Try again.');
    }
  };

  /** Renames a picture or a folder; answers a refusal's message for the dialog. */
  const rename = async (to: string): Promise<string | null> => {
    if (!campaignId || !naming) return null;
    if (naming.kind === 'picture') {
      const refused = to === naming.picture.name ? null : await change(naming.picture, { name: to });
      if (!refused) setNaming(null);
      return refused;
    }
    const from = naming.folder;
    if (to === from) { setNaming(null); return null; }
    try {
      setOrder((await api.renameGalleryFolder(campaignId, from, to)).folders);
      // The folder folds as it did under its old name.
      if (folded.has(from)) keepFolded(new Set([...folded].filter((f) => f !== from).concat(to)));
      setNaming(null);
      await load();
      return null;
    } catch (err) {
      return apiErrorMessage(err) ?? 'The folder could not be renamed.';
    }
  };

  /** The players a picture is shown to by name; none when it is shown to everyone. */
  const shownNames = (p: GalleryPicture) =>
    p.shownToAll ? [] : players.filter((m) => (p.shownTo ?? []).includes(m.userId)).map((m) => m.user?.displayName ?? 'Player');
  const seen = (p: GalleryPicture): Seen => (p.shownToAll ? 'everyone' : shownNames(p).length > 0 ? 'players' : 'hidden');

  const openChooser = (picture: GalleryPicture) => {
    const chosen = picture.shownToAll ? players.map((m) => m.userId) : players.filter((m) => (picture.shownTo ?? []).includes(m.userId)).map((m) => m.userId);
    setChoosing({ picture, chosen });
    // Each player's class and level, read once (the GM's character overview).
    if (campaignId && !classesAsked.current) {
      classesAsked.current = true;
      api.getCampaignCharacterOverview(campaignId).then(({ characters }) => {
        // A player's first sheet with a class gives "Wizard 9"; a sheet without one its character's name.
        const lines: Record<string, string> = {};
        for (const c of characters) {
          const classes = sheetClassLevels(c.data).map((k) => `${k.name} ${k.level}`).join(' / ');
          if (classes) lines[c.userId] ??= classes;
        }
        for (const c of characters) lines[c.userId] ??= c.name;
        setClassLines(lines);
      }).catch(() => { /* The line under each name stays the fallback. */ });
    }
  };

  const setSeen = (picture: GalleryPicture, to: Seen) => {
    if (to === 'players') openChooser(picture);
    else if (to !== seen(picture)) void change(picture, { shownToAll: to === 'everyone', shownTo: [] });
  };

  const pictureMenu = (p: GalleryPicture): MenuItem[] => [
    { kind: 'command', id: 'rename', label: 'Rename…', icon: Pencil, run: () => setNaming({ kind: 'picture', picture: p }) },
    { kind: 'command', id: 'move', label: 'Move to folder…', icon: FolderInput, run: () => setMoving([p]) },
    { kind: 'separator', id: 'sep' },
    { kind: 'command', id: 'remove', label: 'Remove…', icon: Trash2, tone: 'danger', run: () => setRemoving(p) },
  ];

  const folderMenu = (folder: string): MenuItem[] => {
    const at = (dir: -1 | 1) => (swapFolder(folders, folder, dir) ? () => { void moveFolder(folder, dir); } : null);
    const up = at(-1);
    const down = at(1);
    return [
      { kind: 'command', id: 'move-up', label: 'Move up', icon: ArrowUp, run: () => up?.(), busy: { active: !up, label: 'Move up (already first)' } },
      { kind: 'command', id: 'move-down', label: 'Move down', icon: ArrowDown, run: () => down?.(), busy: { active: !down, label: 'Move down (already last)' } },
      { kind: 'command', id: 'rename', label: 'Rename…', icon: Pencil, run: () => setNaming({ kind: 'folder', folder }) },
      { kind: 'separator', id: 'sep' },
      { kind: 'command', id: 'add-here', label: 'Add pictures here', icon: ImagePlus, run: () => pickFiles(folder), busy: { active: uploading, label: 'Adding pictures…' } },
    ];
  };

  /**
   * A picture's row: thumbnail, name over who sees it (chosen players
   * only), ⋯; under it Hidden | Everyone | Players. A tap on the top row
   * opens the picture big for the GM alone; the ⋯ sits over it.
   */
  const pictureRow = (p: GalleryPicture) => {
    const who = shownNames(p);
    const headingId = `gallery-picture-${p.id}`;
    return (
      <li key={p.id} className="flex flex-col gap-u8 border-t border-hairline py-u8 first:border-t-0">
        <div className="relative flex items-center gap-2.5">
          {/* As tall as the ⋯ beside it (44 on a touch screen and in the narrow layouts' finger-sized panels), so the hairline above has the same air as the one below. */}
          <img src={p.thumbnailUrl} alt="" loading="lazy" className="h-10 pointer-coarse:h-11 [.finger-controls_&]:h-11 w-16 shrink-0 rounded-lg bg-ink/5 object-cover" />
          <div className="min-w-0 flex-1">
            <h3 id={headingId} className="font-body text-base leading-5 font-semibold text-ink [overflow-wrap:anywhere]">{p.name}</h3>
            {who.length > 0 && <p className="mt-0.5 text-xs leading-4 text-stone-gray [overflow-wrap:anywhere]">{nameList(who)}</p>}
          </div>
          <button
            type="button"
            onClick={() => setViewing(p)}
            aria-label="Open big"
            aria-describedby={headingId}
            title="Open big on your screen only"
            className="absolute inset-0 rounded-lg hover:bg-ink/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
          />
          <ScenesMenu
            label={`More for ${p.name}`}
            sheetTitle={p.name}
            title="Rename, move to a folder or remove"
            items={pictureMenu(p)}
            buttonClassName="relative inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl text-stone-gray hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink aria-expanded:shadow-[inset_0_0_0_1px_var(--color-brand)]"
          >
            <Ellipsis className="w-5 h-5" aria-hidden="true" />
          </ScenesMenu>
        </div>
        <ChoiceSegments label={`Who sees ${p.name}`} hideLabel value={seen(p)} options={SEEN} onChange={(to) => setSeen(p, to)} />
      </li>
    );
  };
  const pictureList = (list: GalleryPicture[]) => <ul className="flex flex-col">{list.map(pictureRow)}</ul>;

  const query = search.trim();
  const hits = query ? pictures.filter((p) => matchesSearch(p.name, query)) : pictures;
  const loose = pictures.filter((p) => !p.folder).sort(byName);

  const bigView = (
    <Modal open={viewing !== null} onClose={() => setViewing(null)} title={viewing?.name ?? ''} icon={Images} size="xl">
      {viewing && <img src={pictureAddress(viewing.url, FIRST_LEVEL)} alt={viewing.name} className="w-full h-auto max-h-[75vh] object-contain" />}
    </Modal>
  );

  if (!isGm) {
    return (
      <div className="flex h-full flex-col">
        {bigView}
        <LibraryScroll className="px-4 pt-3">
          {error && <p className="mb-u12 text-xs text-danger-ink">{error}</p>}
          {pictures.length === 0 ? (
            <LibraryEmpty icon={Images} title="Nothing has been shown to you yet." />
          ) : (
            <ul className="grid grid-cols-2 gap-u8">
              {pictures.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setViewing(p)} className="w-full text-left">
                    <img src={p.thumbnailUrl} alt="" className="w-full aspect-square object-cover rounded-ui border border-warm-amber/30" loading="lazy" />
                    <span className="block mt-u4 text-xs truncate">{p.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </LibraryScroll>
      </div>
    );
  }

  const chooserPlayers = choosing ? players : [];
  return (
    <div className="flex h-full flex-col">
      {wideHeader && createPortal(
        <span className="h-5 shrink-0 rounded-full bg-ink/10 px-u8 text-xs leading-5 font-medium tabular-nums text-warm-gray" aria-label={`${pictures.length} pictures`}>{pictures.length}</span>,
        wideHeader,
      )}
      <ConfirmDialog
        isOpen={removing !== null}
        title="Remove picture"
        message={`Take "${removing?.name ?? ''}" out of the gallery? Players no longer see it; the file stays in the asset library.`}
        confirmLabel="Remove"
        variant="danger"
        onConfirm={() => { void remove(); }}
        onCancel={() => setRemoving(null)}
      />
      {bigView}
      {moving && (
        <MoveToFolderDialog
          itemName={moving.length === 1 ? moving[0].name : `${moving.length} pictures`}
          current={moving.every((p) => p.folder === moving[0].folder) ? moving[0].folder || null : null}
          folders={folders}
          hint="Pick one above or type a new one. Empty means no folder."
          onSubmit={(folder) => refile(moving, folder)}
          onClose={() => setMoving(null)}
        />
      )}
      {naming && <NameDialog key={naming.kind === 'picture' ? naming.picture.id : naming.folder} naming={naming} onSubmit={rename} onClose={() => setNaming(null)} />}

      <Modal icon={Eye} open={choosing !== null} onClose={() => setChoosing(null)} title="Who sees it" size="sm">
        {choosing && (
          <BlockStack>
            <Block>
              <Hint className="[overflow-wrap:anywhere]">{choosing.picture.name}</Hint>
              {chooserPlayers.length === 0 ? (
                <Hint>No players have joined this campaign yet.</Hint>
              ) : (
                <ul aria-label="Players">
                  {chooserPlayers.map((m) => {
                    const name = m.user?.displayName ?? 'Player';
                    const on = choosing.chosen.includes(m.userId);
                    return (
                      <StaticLibraryRow
                        key={m.userId}
                        symbol={<Avatar name={name} />}
                        name={name}
                        parts={classLines ? [classLines[m.userId] ?? 'No character'] : []}
                        slots={[{
                          width: 44,
                          node: <OnOff label={`Show to ${name}`} checked={on} onChange={(next) => setChoosing({ ...choosing, chosen: next ? [...choosing.chosen, m.userId] : choosing.chosen.filter((id) => id !== m.userId) })} />,
                        }]}
                      />
                    );
                  })}
                </ul>
              )}
              {choosing.refused && <Hint className="text-danger-ink!">{choosing.refused}</Hint>}
            </Block>
            {/* Cancel and Done as wide as each other at every width (the mock), so drawn here rather than in Modal's footer. */}
            <div className="grid grid-cols-2 gap-u12">
              <Button variant="soft" onClick={() => setChoosing(null)}>Cancel</Button>
              <Button
                variant="soft-accent"
                onClick={async () => {
                  // Nobody chosen hides it. A refusal keeps the choice open with its message.
                  const refused = await change(choosing.picture, { shownToAll: false, shownTo: choosing.chosen });
                  setChoosing(refused ? { ...choosing, refused } : null);
                }}
              >
                Done
              </Button>
            </div>
          </BlockStack>
        )}
      </Modal>

      <LibrarySearchRow
        noun="pictures"
        value={search}
        onChange={setSearch}
        count={hits.length}
        lead={(
          <Tooltip content={flat ? 'All pictures in one list: press for the folders.' : 'Folders: press for all pictures in one list.'}>
            <Button variant="soft" iconOnly icon={flat ? List : Folder} aria-label="All pictures" aria-pressed={flat} onClick={toggleFlat} className={LIBRARY_SQUARE} />
          </Tooltip>
        )}
      >
        <Tooltip content="Add pictures. They stay hidden until you show them, and a shown picture opens on the players' screens.">
          <Button variant="soft-accent" iconOnly icon={Upload} aria-label="Add pictures" loading={uploading} onClick={() => pickFiles('')} className={LIBRARY_SQUARE} />
        </Tooltip>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={UPLOAD_EXTENSIONS.MAP.join(',')}
          className="hidden"
          onChange={(e) => { void upload(e.target.files); }}
        />
      </LibrarySearchRow>

      <LibraryScroll className="scroll-py-u8 px-4 pt-3">
        {error && <p className="mb-u12 text-xs text-danger-ink">{error}</p>}
        {pictures.length === 0 ? (
          <LibraryEmpty icon={Images} title="No pictures yet. Add some, file them in folders and show them to your players." />
        ) : query || flat ? (
          hits.length === 0 ? <LibraryEmpty icon={Images} title="No picture is named like that." /> : pictureList([...hits].sort(byName))
        ) : (
          <div className="flex flex-col">
            {loose.length > 0 && pictureList(loose)}
            {folders.map((folder) => {
              const inside = pictures.filter((p) => p.folder === folder).sort(byName);
              const open = !folded.has(folder);
              return (
                <div key={folder} className="flex flex-col">
                  <FolderRow name={folder} count={inside.length} noun="picture" open={open} onToggle={() => toggleFolder(folder)} menu={folderMenu(folder)} />
                  {open && <div className="ml-2 border-l border-hairline pl-2">{pictureList(inside)}</div>}
                </div>
              );
            })}
          </div>
        )}
      </LibraryScroll>
    </div>
  );
}

/** Rename a picture or a folder: the name in a field, Cancel and Rename. */
function NameDialog({ naming, onSubmit, onClose }: { naming: Naming; onSubmit: (name: string) => Promise<string | null>; onClose: () => void }) {
  const before = naming.kind === 'picture' ? naming.picture.name : naming.folder;
  const [name, setName] = useState(before);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const to = name.trim();
    if (!to || busy) return;
    setBusy(true);
    const refused = await onSubmit(to);
    setBusy(false);
    setError(refused);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={naming.kind === 'picture' ? 'Rename picture' : 'Rename folder'}
      icon={Pencil}
      size="sm"
      closeDisabled={busy}
      footer={<>
        <Button variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="soft-accent" onClick={() => { void submit(); }} loading={busy} disabled={!name.trim()}>Rename</Button>
      </>}
    >
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Name" hint={naming.kind === 'folder' ? 'Every picture in the folder moves with it. A folder that has this name already takes them in.' : undefined} error={error}>
          {(props) => <Input {...props} value={name} onChange={(e) => setName(e.target.value)} maxLength={naming.kind === 'picture' ? 120 : 80} autoComplete="off" data-autofocus />}
        </Field>
      </form>
    </Modal>
  );
}
