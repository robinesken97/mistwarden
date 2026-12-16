import { memo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import {
  Eye,
  Trash2,
  Download,
  FileImage,
  FileAudio,
  User,
  MapPin,
  Tag,
  FileText,
} from 'lucide-react';
import { Asset, AssetType } from '../../types';
import { api } from '../../services/api';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { assetScopeLabel } from '@/utils/assetUrl';
import { formatFileSize } from '@/utils/format';
import { errorSummary } from '@/utils/errors';
import FramedPicture from '@/components/assets/FramedPicture';
import { SCOPE_SYMBOL } from '@/components/assets/assetTile';
import { Row, ROW_LINE, ROW_TITLE } from '@/components/ui/Row';
import { cn } from '@/utils/cn';

interface AssetCardProps {
  asset: Asset;
  viewMode: 'grid' | 'list';
  onView: () => void;
  /** Resolves when the first delete request is answered; see useAssetDelete. */
  onDelete: (asset: Asset) => void | Promise<void>;
}

/**
 * AssetCard Component
 * Displays a single asset with thumbnail and actions
 */
function AssetCardInner({ asset, viewMode, onView, onDelete }: AssetCardProps) {
  const ScopeSymbol = SCOPE_SYMBOL[asset.scope];
  const cardExit = useMotionExit({ opacity: 0, scale: 0.9 });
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
    switch (asset.type) {
      case AssetType.MAP:
        return <MapPin className={cn(size, 'text-accent-ink')} />;
      case AssetType.TOKEN:
        return <User className={cn(size, 'text-brand-ink')} />;
      case AssetType.AUDIO:
        return <FileAudio className={cn(size, 'text-spirit-ink')} />;
      case AssetType.AVATAR:
        return <User className={cn(size, 'text-accent-ink')} />;
      case AssetType.DOCUMENT:
        return <FileText className={cn(size, 'text-brand-ink')} />;
      default:
        return <FileImage className={cn(size, 'text-stone-gray')} />;
    }
  };

  /**
   * A part with its symbol before the words (a scope, the first tag). The symbol is 16 px, overhanging the capitals by 3 px
   * above and below (-my-1 keeps the line's height), the words cap-trimmed beside it, so the part stays 14/20 and its ink
   * air is the words'. Parts, no pills.
   */
  const withSymbol = (Glyph: typeof Tag, words: ReactNode) => (
    <span className="flex items-center gap-1">
      <Glyph className="-my-1 size-4 shrink-0" aria-hidden="true" />
      <span className="[text-box:trim-both_cap_alphabetic]">{words}</span>
    </span>
  );

  /** The second line's parts: a short vertical hairline between them (index.css .library-row-parts); the tag symbol stands before the first tag. */
  const tagParts = (shown: number, more: string) => (
    <>
      {asset.tags.slice(0, shown).map((tag, i) => <span key={tag}>{i === 0 ? withSymbol(Tag, tag) : tag}</span>)}
      {asset.tags.length > shown && <span>{more}</span>}
    </>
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

  const confirmDialog = (
    <ConfirmDialog
      isOpen={confirmOpen}
      title="Delete Asset"
      message={`Are you sure you want to delete "${asset.name}"? This action cannot be undone.`}
      confirmLabel="Delete"
      variant="danger"
      isLoading={isDeleting}
      onConfirm={handleConfirmDelete}
      onCancel={() => setConfirmOpen(false)}
    />
  );

  if (viewMode === 'list') {
    // A soft 44 px button in a fixed slot, one column per action: a missing delete leaves its slot empty.
    const ACTION = 'inline-flex size-11 items-center justify-center rounded-[10px] bg-fill transition-colors hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50';
    return (
      <>
      {confirmDialog}
      <motion.div
        layout
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={cardExit}
        data-row-item=""
      >
        <Row
          stack="phone"
          lead={
            <span className="grid size-10 place-items-center overflow-hidden rounded-lg bg-fill">
              {!showsPicture ? (
                getAssetIcon('size-5')
              ) : (
                <FramedPicture
                  src={getThumbnailUrl()}
                  framingOf={asset.type === AssetType.TOKEN ? asset.id : null}
                  alt={asset.name}
                  loading="lazy"
                  className="size-full object-cover"
                  framedClassName="block size-full"
                  onError={() => setPictureFailed(true)}
                />
              )}
            </span>
          }
          title={<h3 className="font-body">{asset.name}</h3>}
          line={
            <span className="library-row-parts text-sm">
              <span>{withSymbol(ScopeSymbol, assetScopeLabel(asset.scope))}</span>
              <span>{formatFileSize(asset.fileSize, { largest: 'MB' })}</span>
              <span>{asset.type}</span>
              {tagParts(3, `+${asset.tags.length - 3} more`)}
            </span>
          }
          trailing={
            <>
              <span className="row-slot">
                <button type="button" onClick={onView} className={cn(ACTION, 'text-ink')} title="View details" aria-label={`View ${asset.name}`}>
                  <Eye className="w-5 h-5" />
                </button>
              </span>
              <span className="row-slot">
                <button type="button" onClick={handleDownload} className={cn(ACTION, 'text-accent-ink')} title="Download" aria-label={`Download ${asset.name}`}>
                  <Download className="w-5 h-5" />
                </button>
              </span>
              <span className="row-slot">
                {canDelete && (
                  <button type="button" onClick={handleDelete} disabled={isDeleting} className={cn(ACTION, 'text-danger-ink')} title="Delete" aria-label={`Delete ${asset.name}`}>
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}
              </span>
            </>
          }
        />
      </motion.div>
      </>
    );
  }

  // Grid view
  return (
    <>
    {/* Only the shadow is transitioned, as hover changes only that: a CSS
        transition on opacity replayed framer-motion's fade in Firefox. */}
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={cardExit}
      whileHover={{ y: -4 }}
      className="bg-parchment/50 border border-moss-green/20 rounded-xl overflow-hidden shadow-md hover:shadow-xl transition-shadow relative group"
    >
      {/* Thumbnail */}
      <div className="relative w-full h-48 bg-moss-green/10 overflow-hidden">
        {!showsPicture ? (
          <div className="flex items-center justify-center w-full h-full">
            {getAssetIcon('w-8 h-8')}
          </div>
        ) : (
          <FramedPicture
            src={getThumbnailUrl()}
            framingOf={asset.type === AssetType.TOKEN ? asset.id : null}
            alt={asset.name}
            loading="lazy"
            className="w-full h-full object-cover transition-transform group-hover:scale-110"
            // The tile is wide: a framed token picture is a square in its middle, cut as everywhere else.
            framedClassName="block h-full aspect-square mx-auto transition-transform group-hover:scale-110"
            onError={() => setPictureFailed(true)}
          />
        )}

        {/* Scope Badge */}
        <div className="absolute top-2 right-2 px-2 py-1 bg-paper-white backdrop-blur-xs rounded-md text-xs font-medium text-stone-gray flex items-center gap-1">
          <ScopeSymbol className="w-3 h-3" aria-hidden="true" />
          {assetScopeLabel(asset.scope)}
        </div>

        {/* Actions: over the dimmed picture on hover and while one has
            keyboard focus; always shown on a screen with no hover (touch), as
            a strip in the bottom corner that leaves the picture clear. Hidden,
            the overlay lets clicks through to the card. */}
        <div
          className="absolute inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center gap-3 transition-opacity opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:inset-auto [@media(hover:none)]:bottom-2 [@media(hover:none)]:right-2 [@media(hover:none)]:gap-2 [@media(hover:none)]:bg-transparent [@media(hover:none)]:backdrop-blur-none"
        >
          <button
            type="button"
            onClick={onView}
            className="touch-target inline-flex items-center justify-center p-3 [@media(hover:none)]:p-2 [@media(hover:none)]:shadow-md bg-paper-white rounded-full hover:bg-white transition-colors"
            title="View details"
            aria-label={`View ${asset.name}`}
          >
            <Eye className="w-5 h-5 text-brand-ink" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="touch-target inline-flex items-center justify-center p-3 [@media(hover:none)]:p-2 [@media(hover:none)]:shadow-md bg-paper-white rounded-full hover:bg-white transition-colors"
            title="Download"
            aria-label={`Download ${asset.name}`}
          >
            <Download className="w-5 h-5 text-accent-ink" aria-hidden="true" />
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="touch-target inline-flex items-center justify-center p-3 [@media(hover:none)]:p-2 [@media(hover:none)]:shadow-md bg-danger/90 rounded-full hover:bg-danger transition-colors disabled:opacity-50"
              title="Delete"
              aria-label={`Delete ${asset.name}`}
            >
              <Trash2 className="w-5 h-5 text-white" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Content: pinned to the top, one label line (a long name ends in an ellipsis, its full name in the tooltip), then
          the second line, then the tags, each 12 px of ink under the line before (ui/Row). */}
      {/* A flex column, as the row's text block is: block margins would collapse and leave 16 of ink where 12 are meant. */}
      <div className="flex flex-col p-4">
        <h3 className={cn(ROW_TITLE, '-my-1 truncate py-1 font-body font-bold text-ink')} title={asset.name}>
          {asset.name}
        </h3>
        <p className={ROW_LINE}>
          <span className="library-row-parts text-sm">
            <span className="capitalize">{asset.type.toLowerCase()}</span>
            <span>{formatFileSize(asset.fileSize, { largest: 'MB' })}</span>
          </span>
        </p>
        {asset.tags.length > 0 && (
          <p className={ROW_LINE}>
            <span className="library-row-parts text-sm">{tagParts(2, `+${asset.tags.length - 2}`)}</span>
          </p>
        )}
      </div>
    </motion.div>
    {confirmDialog}
    </>
  );
}

// Memoised so the grid doesn't re-render unchanged cards when the parent
// re-fetches or when a different asset's state changes.
const AssetCard = memo(AssetCardInner);
export default AssetCard;
