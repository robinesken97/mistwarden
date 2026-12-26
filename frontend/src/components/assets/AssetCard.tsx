import { memo, useState } from 'react';
import { motion } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import { FileImage, Music, User, MapPin, FileText, Trash2 } from 'lucide-react';
import { Asset, AssetType } from '../../types';
import { api } from '../../services/api';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { assetScopeLabel } from '@/utils/assetUrl';
import { formatFileSize } from '@/utils/format';
import { errorSummary } from '@/utils/errors';
import FramedPicture from '@/components/assets/FramedPicture';
import AssetTags from '@/components/assets/AssetTags';
import OpenRow from '@/components/common/OpenRow';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import { ROW_TITLE } from '@/components/ui/Row';
import { cn } from '@/utils/cn';

interface AssetCardProps {
  asset: Asset;
  viewMode: 'grid' | 'list';
  onView: () => void;
  /** Resolves when the first delete request is answered; see useAssetDelete. */
  onDelete: (asset: Asset) => void | Promise<void>;
}

/**
 * One asset of the library, as a tile (grid) or a row (list). A press opens it; "..." (right click, long press) holds
 * Download and Delete.
 */
function AssetCardInner({ asset, viewMode, onView, onDelete }: AssetCardProps) {
  const cardExit = useMotionExit({ opacity: 0, scale: 0.9 });
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // What the asset list says the server will allow: the uploader, the GM of
  // a campaign asset's campaign, or an admin, by the delete route's own rule.
  const canDelete = asset.canChange === true;

  /**
   * Whether this type is shown as a picture. Audio and documents are shown as
   * an icon instead. This used to be an `=== AUDIO` check written twice, so a
   * document fell through to an <img> with no source and rendered as a broken
   * picture.
   */
  const [pictureFailed, setPictureFailed] = useState(false);
  // A picture that fails to load is shown as its type's icon, as audio and
  // documents are. Kept in state: the fallback used to change React's own
  // nodes, which React does not expect.
  const showsPicture =
    !pictureFailed && (asset.type === AssetType.MAP || asset.type === AssetType.TOKEN || asset.type === AssetType.AVATAR);

  // Get asset thumbnail URL
  const getThumbnailUrl = (): string => {
    if (asset.type === AssetType.MAP) {
      return api.getAssetThumbnailUrl(asset.id, 'maps');
    }
    if (asset.type === AssetType.TOKEN) {
      return api.getAssetThumbnailUrl(asset.id, 'tokens');
    }
    // An avatar is served by its owner's id; a deleted account's has none.
    if (asset.type === AssetType.AVATAR) {
      return asset.uploadedById ? api.getAssetUrl(asset.uploadedById, 'avatars') : '';
    }
    // For audio, return a default icon
    return '';
  };

  // Get asset icon
  const getAssetIcon = (size: string) => {
    const Glyph = asset.type === AssetType.MAP ? MapPin
      : asset.type === AssetType.TOKEN || asset.type === AssetType.AVATAR ? User
      : asset.type === AssetType.AUDIO ? Music
      : asset.type === AssetType.DOCUMENT ? FileText
      : FileImage;
    return <Glyph className={size} aria-hidden="true" />;
  };

  /** A token or an avatar is shown in its circle, a map as the whole tile. */
  const round = asset.type === AssetType.TOKEN || asset.type === AssetType.AVATAR;
  const picture = (className: string) => (
    <FramedPicture
      src={getThumbnailUrl()}
      framingOf={asset.type === AssetType.TOKEN ? asset.id : null}
      alt={asset.name}
      loading="lazy"
      className={cn('object-cover', className)}
      framedClassName={cn('block overflow-hidden', className)}
      onError={() => setPictureFailed(true)}
    />
  );

  // Handle delete with confirmation
  const handleDelete = () => {
    setConfirmOpen(true);
  };

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete(asset);
    } catch (error) {
      console.error('Error deleting asset:', errorSummary(error));
    } finally {
      setIsDeleting(false);
      setConfirmOpen(false);
    }
  };

  // Handle download
  const handleDownload = () => {
    window.open(api.getAssetDownloadUrl(asset.id), '_blank', 'noopener,noreferrer');
  };

  const overlays = (
    <>
      {menu && (
        <ScenesMenu
          key={`${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${asset.name}`}
          sheetTitle={asset.name}
          asPanel
          items={[
            { kind: 'command', id: 'download', label: 'Download', run: handleDownload },
            ...(canDelete ? [{ kind: 'command' as const, id: 'delete', label: 'Delete', tone: 'danger' as const, run: handleDelete }] : []),
          ]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}
      <ConfirmDialog
        isOpen={confirmOpen}
        title="Delete asset"
        subtitle={asset.name}
        icon={Trash2}
        message="The file is removed from the server. This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );

  const facts = (
    <span className="library-row-parts text-sm">
      <span className="capitalize">{asset.type.toLowerCase()}</span>
      <span>{assetScopeLabel(asset.scope)}</span>
      <span>{formatFileSize(asset.fileSize, { largest: 'MB' })}</span>
    </span>
  );
  const more = <RowMore name={asset.name} menuKey={asset.id} open={!!menu} onPress={toggleMenu} />;

  if (viewMode === 'list') {
    return (
      <motion.div
        layout
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={cardExit}
        data-row-item=""
        {...handlers}
      >
        <OpenRow
          data-menu={asset.id}
          lead={
            <span className={cn('grid size-10 place-items-center overflow-hidden', asset.type === AssetType.MAP ? 'rounded-lg bg-fill text-ink-muted' : 'rounded-full border-2 border-ink/35 text-ink-secondary')}>
              {showsPicture ? picture('size-full') : getAssetIcon('size-5')}
            </span>
          }
          title={<h3 className="font-body">{asset.name}</h3>}
          line={
            <>
              {facts}
              <AssetTags tags={asset.tags} max={3} className="mt-3" />
            </>
          }
          label={`View ${asset.name}`}
          onOpen={onView}
          trailing={<span className="relative z-10 -my-2 -mr-3.5 flex">{more}</span>}
        />
        {overlays}
      </motion.div>
    );
  }

  // Grid view
  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={cardExit}
      className="relative flex min-w-0 flex-col gap-3"
      data-menu={asset.id}
      {...handlers}
    >
      <span className="grid aspect-4/3 place-items-center overflow-hidden rounded-xl bg-fill text-ink-muted">
        {!showsPicture
          ? getAssetIcon('size-8')
          : round
            ? picture('aspect-square w-[48%] rounded-full border-2 border-ink/45')
            : picture('size-full')}
      </span>
      <div className="flex items-start justify-between gap-1">
        <h3 className={cn(ROW_TITLE, 'min-w-0 break-words font-body text-ink')}>{asset.name}</h3>
        <span className="relative z-10 -my-3 -mr-3 flex shrink-0 md:-mr-3.5">{more}</span>
      </div>
      <div className="parts-line">{facts}</div>
      <AssetTags tags={asset.tags} max={2} />
      {/* The whole tile is the way in; the "..." stands above it. */}
      <button type="button" onClick={onView} aria-label={`View ${asset.name}`} className="absolute inset-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" />
      {overlays}
    </motion.div>
  );
}

// Memoised so the grid doesn't re-render unchanged cards when the parent
// re-fetches or when a different asset's state changes.
const AssetCard = memo(AssetCardInner);
export default AssetCard;
