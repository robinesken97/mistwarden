// Added for Mistwarden on 2026-11-27.
/**
 * The Gallery panel. The GM files pictures in named folders and shows each
 * to every player or to chosen ones; a player sees the pictures shown to
 * them. A picture shown to a player opens on their screen (GalleryPopup).
 *
 * A gallery picture is uploaded as a map picture of the campaign, which the
 * server keeps from players until the gallery shows it to them.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Images, Upload, Trash2, Pencil, Loader2, FolderInput, Eye, EyeOff, Ellipsis } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Modal from '@/components/ui/Modal';
import { SectionHeader } from '@/components/ui';
import { togglePillClass } from '@/components/ui/TogglePill';
import type { MenuItem } from '@/components/ui/menu';
import ScenesMenu from './ScenesMenu';
import { cn } from '@/utils/cn';
import { AssetScope, AssetType, type GalleryPicture } from '@/types';
import { UPLOAD_EXTENSIONS } from '@/constants/uploadTypes';
import { FIRST_LEVEL, pictureAddress } from './map/mapPictureLevel';

const field =
  'px-u8 py-u4 text-sm border border-warm-amber/30 rounded-ui bg-parchment/60 focus:outline-hidden focus:ring-2 focus:ring-warm-amber';

/** The file's name without its extension, as a picture's first name. */
const baseName = (file: File) => file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Picture';

export default function GalleryPanel() {
  const { campaign, userRole } = useCampaign();
  const { socket } = useWebSocket();
  const campaignId = campaign?.id;
  const isGm = userRole === 'GM';
  const [pictures, setPictures] = useState<GalleryPicture[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadFolder, setUploadFolder] = useState('');
  const [viewing, setViewing] = useState<GalleryPicture | null>(null);
  const [removing, setRemoving] = useState<GalleryPicture | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const players = useMemo(
    () => (campaign?.memberships ?? []).filter((m) => m.role !== 'GM'),
    [campaign?.memberships]
  );

  const load = useCallback(async () => {
    if (!campaignId) return;
    try {
      setPictures((await api.listGallery(campaignId)).pictures);
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The gallery could not be loaded');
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

  const folders = useMemo(() => [...new Set(pictures.map((p) => p.folder ?? ''))].sort((a, b) => a.localeCompare(b)), [pictures]);

  const change = async (picture: GalleryPicture, body: Parameters<typeof api.updateGalleryPicture>[2]) => {
    if (!campaignId) return;
    try {
      const { picture: saved } = await api.updateGalleryPicture(campaignId, picture.id, body);
      setPictures((all) => all.map((p) => (p.id === saved.id ? saved : p)));
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The picture could not be changed');
    }
  };

  const upload = async (files: FileList | null) => {
    if (!campaignId || !files?.length) return;
    setUploading(true);
    setError(null);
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
        await api.addGalleryPicture(campaignId, { assetId: asset.id, name: baseName(file), folder: uploadFolder.trim() });
      }
      await load();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The picture could not be added');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const remove = async () => {
    if (!campaignId || !removing) return;
    try {
      await api.removeGalleryPicture(campaignId, removing.id);
      setPictures((all) => all.filter((p) => p.id !== removing.id));
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The picture could not be removed');
    } finally {
      setRemoving(null);
    }
  };

  const rename = (picture: GalleryPicture) => {
    const name = window.prompt('Name', picture.name)?.trim();
    if (name && name !== picture.name) void change(picture, { name });
  };

  const refile = (picture: GalleryPicture) => {
    const folder = window.prompt('Folder (empty for none)', picture.folder ?? '');
    if (folder !== null && folder.trim() !== (picture.folder ?? '')) void change(picture, { folder: folder.trim() });
  };

  /** How many players see a picture: all of them when it is shown to everyone. */
  const sharedWith = (p: { shownToAll?: boolean; shownTo?: string[] | null }) => (p.shownToAll ? players.length || 1 : (p.shownTo ?? []).filter((id) => players.some((m) => m.userId === id)).length);
  const toggleAll = (picture: GalleryPicture) =>
    void change(picture, picture.shownToAll ? { shownToAll: false } : { shownToAll: true, shownTo: [] });

  const togglePlayer = (picture: GalleryPicture, userId: string) => {
    // With Everyone on, a player's pill takes that player out of everyone.
    const shownTo = picture.shownToAll ? players.map((m) => m.userId) : picture.shownTo ?? [];
    void change(picture, {
      shownToAll: false,
      shownTo: shownTo.includes(userId) ? shownTo.filter((id) => id !== userId) : [...shownTo, userId],
    });
  };

  const thumb = (picture: GalleryPicture) => (
    <button
      type="button"
      onClick={() => setViewing(picture)}
      title={`Open ${picture.name}`}
      className="block shrink-0 size-20 pointer-coarse:size-14 rounded-ui overflow-hidden border border-warm-amber/30 bg-parchment/40"
    >
      <img src={picture.thumbnailUrl} alt={picture.name} className="w-full h-full object-cover" loading="lazy" />
    </button>
  );

  return (
    <>
      <ConfirmDialog
        isOpen={removing !== null}
        title="Remove picture"
        message={`Take "${removing?.name ?? ''}" out of the gallery? Players no longer see it; the file stays in the asset library.`}
        confirmLabel="Remove"
        variant="danger"
        onConfirm={() => { void remove(); }}
        onCancel={() => setRemoving(null)}
      />
      <Modal open={viewing !== null} onClose={() => setViewing(null)} title={viewing?.name ?? ''} icon={Images} size="xl">
        {viewing && <img src={pictureAddress(viewing.url, FIRST_LEVEL)} alt={viewing.name} className="w-full h-auto max-h-[75vh] object-contain" />}
      </Modal>

      <div className="flex flex-col gap-u12">
        {isGm && (
          <div className="flex items-stretch gap-u8">
            <input
              list="gallery-folders"
              value={uploadFolder}
              onChange={(e) => setUploadFolder(e.target.value)}
              placeholder="Folder for new pictures"
              aria-label="Folder for new pictures"
              maxLength={80}
              className={`${field} flex-1 min-w-0 pointer-coarse:min-h-11`}
            />
            <datalist id="gallery-folders">
              {folders.filter(Boolean).map((f) => <option key={f} value={f} />)}
            </datalist>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={UPLOAD_EXTENSIONS.MAP.join(',')}
              className="hidden"
              onChange={(e) => { void upload(e.target.files); }}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              className="touch-target inline-flex items-center justify-center gap-1.5 px-u12 py-u4 text-sm rounded-ui border border-warm-amber/40 bg-warm-amber/10 text-accent-ink hover:bg-warm-amber/15 disabled:opacity-60"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              Add
            </button>
          </div>
        )}

        {error && <p className="text-xs text-danger-ink">{error}</p>}

        {pictures.length === 0 && (
          <div className="flex flex-col items-center text-center px-u16 py-8">
            <Images className="w-9 h-9 text-warm-gray/40 mb-u8" />
            <p className="text-sm text-warm-gray">
              {isGm ? 'No pictures yet. Add some, file them in folders and show them to your players.' : 'Nothing has been shown to you yet.'}
            </p>
          </div>
        )}

        {!isGm && pictures.length > 0 && (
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

        {isGm && folders.map((folder) => (
          <details key={folder || '(none)'} open className="group">
            {/* The folder's name as written, and its count in a pill of its own. */}
            <SectionHeader as="summary" title={folder || 'No folder'} count={pictures.filter((p) => (p.folder ?? '') === folder).length} />
            {/* Library rows: picture | name over its grey line | who sees it (one pill, a fixed slot) | the ⋯ menu (a fixed slot). The same at every width. */}
            <ul className="mt-u12 mb-5">
              {pictures.filter((p) => (p.folder ?? '') === folder).map((p) => {
                const count = sharedWith(p);
                const label = p.shownToAll ? 'Everyone' : count === 0 ? 'Hidden' : `${count} ${count === 1 ? 'player' : 'players'}`;
                const names = players.filter((m) => (p.shownTo ?? []).includes(m.userId)).map((m) => m.user?.displayName ?? 'Player');
                return (
                  <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_6rem_2.5rem] items-center gap-x-u8 border-t border-ink/8 py-u12 pointer-coarse:grid-cols-[auto_minmax(0,1fr)_6rem_2.75rem]">
                    {thumb(p)}
                    <span className="min-w-0">
                      <span className="block break-words text-sm leading-[1.2] font-semibold text-ink">{p.name}</span>
                      <span className="mt-1.5 block break-words text-xs leading-[1.3] text-ink-secondary">
                        {p.shownToAll ? 'All players' : count === 0 ? 'Only you see it' : names.join(', ')}
                      </span>
                    </span>
                    {/* Tapping the pill opens the choice: everyone, or players one by one (each choice leaves the menu open). */}
                    <ScenesMenu
                      label={`Who sees ${p.name}, ${label}`}
                      sheetTitle={`Who sees ${p.name}`}
                      title="Choose who sees it"
                      caption="Show to"
                      items={[
                        { kind: 'command', id: 'all', label: 'Everyone', icon: p.shownToAll ? Eye : EyeOff, tone: p.shownToAll ? 'brand' : 'plain', keepsOpen: true, run: () => toggleAll(p) },
                        ...players.map((m): MenuItem => {
                          const on = !!p.shownToAll || (p.shownTo ?? []).includes(m.userId);
                          return { kind: 'command', id: m.userId, label: m.user?.displayName ?? 'Player', icon: on ? Eye : EyeOff, tone: on ? 'brand' : 'plain', keepsOpen: true, run: () => togglePlayer(p, m.userId) };
                        }),
                      ]}
                      buttonClassName={cn(togglePillClass(count > 0 || !!p.shownToAll), 'w-full px-u8')}
                    >
                      <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
                    </ScenesMenu>
                    <ScenesMenu
                      label={`More for ${p.name}`}
                      sheetTitle={p.name}
                      title="More"
                      items={[
                        { kind: 'command', id: 'rename', label: 'Rename', icon: Pencil, run: () => rename(p) },
                        { kind: 'command', id: 'move', label: 'Move to folder', icon: FolderInput, run: () => refile(p) },
                        { kind: 'command', id: 'remove', label: 'Remove', icon: Trash2, tone: 'danger', run: () => setRemoving(p) },
                      ]}
                      buttonClassName="inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center justify-self-end rounded-xl border border-transparent text-stone-gray hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink aria-expanded:border-brand"
                    >
                      <Ellipsis className="size-5" aria-hidden="true" />
                    </ScenesMenu>
                  </li>
                );
              })}
            </ul>
          </details>
        ))}
      </div>
    </>
  );
}
