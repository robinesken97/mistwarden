// ============================================
// AssetPicker
// The one picture field of a form (Robin's E9): label, a round (token) or 3:2
// preview, Upload, Browse assets and Remove, with the grid opening under it.
// Used by the scene windows, the creature and template editors and the token
// form.
// ============================================

import { useState } from 'react';
import { assetDirectory } from '@/utils/assetUrl';
import { motion, AnimatePresence } from 'framer-motion';
import { Image as ImageIcon, Search, Upload } from 'lucide-react';
import { api } from '@/services/api';
import type { Asset } from '@/types';
import { AssetType, AssetScope } from '@/types';
import AssetUploadModal from '@/components/assets/AssetUploadModal';
import AssetGrid from '@/components/assets/AssetGrid';
import { Button } from '@/components/ui';
import { cn } from '@/utils/cn';
import { Block } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import FramedPicture from '@/components/assets/FramedPicture';

export interface AssetPickerProps {
  label: string;
  required?: boolean;
  /** Adds a muted, regular "(optional)" after the label. */
  optional?: boolean;
  type: AssetType;
  selectedAssetId: string | null;
  onSelect: (asset: Asset | null) => void;
  /** Scopes uploads to a campaign. Omit to upload at USER scope. */
  campaignId?: string;
  /**
   * Lets an upload go to Personal, selected at first, or this campaign's
   * library (AssetUploadModal's campaignOption). Not with campaignId.
   */
  campaignOption?: string;
  /** Whether the Upload button is offered. */
  allowUpload?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  columns?: 3 | 4 | 5;
  /** One of several pictures beside each other: the grid opens across the whole row of a `sm:grid-cols-3` parent. */
  tile?: boolean;
  onLoadError?: (error: unknown) => void;
}

export default function AssetPicker({
  label,
  required,
  optional,
  type,
  selectedAssetId,
  onSelect,
  campaignId,
  campaignOption,
  allowUpload = true,
  searchPlaceholder = 'Search assets',
  emptyMessage,
  columns = 3,
  tile = false,
  onLoadError,
}: AssetPickerProps) {
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  // Every asset AssetGrid has fetched, kept across searches, so the
  // selected-asset preview can name it without a second fetch while the grid
  // shows something else; and what was uploaded here, which the grid shows
  // first without a refetch.
  const [assets, setAssets] = useState<Asset[]>([]);
  const [uploaded, setUploaded] = useState<Asset[]>([]);
  const remember = (loaded: Asset[]) =>
    setAssets((known) => [...loaded, ...known.filter((a) => !loaded.some((l) => l.id === a.id))]);

  const handleUploadSuccess = (asset: Asset) => {
    setUploaded((prev) => [asset, ...prev]);
    onSelect(asset);
    setExpanded(false);
  };

  const selectedAsset = selectedAssetId ? [...uploaded, ...assets].find((a) => a.id === selectedAssetId) : null;
  const dir = assetDirectory(type);

  // Pre-locked to this asset type, and to the campaign or the personal library unless it offers the choice of both.
  // Mounted only while open: it needs the signed-in user, which a form without an upload does not.
  const uploadModal = allowUpload && uploadModalOpen && (
    <AssetUploadModal
      isOpen
      onClose={() => setUploadModalOpen(false)}
      onSuccess={handleUploadSuccess}
      defaultType={type}
      defaultScope={campaignOption ? undefined : campaignId ? AssetScope.CAMPAIGN : AssetScope.USER}
      defaultCampaignId={campaignId}
      campaignOption={campaignOption}
    />
  );

  const browse = (
    <AnimatePresence>
      {expanded && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className={cn('overflow-hidden', tile && 'col-span-full sm:order-last')}
        >
          {/* Its own air under the buttons above: it stands outside their block, so the height animation takes it along. */}
          <Block className="pt-3">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-gray" />
              <input
                type="text"
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="input-field pl-8! text-sm"
              />
            </div>

            <AssetGrid
              type={type}
              selectedId={selectedAssetId}
              onSelect={(asset) => {
                onSelect(asset);
                if (asset) setExpanded(false);
              }}
              search={search}
              prepend={uploaded}
              columns={columns}
              showNames
              emptyMessage={emptyMessage}
              onAssetsLoaded={remember}
              onLoadError={onLoadError}
            />
          </Block>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const round = dir === 'tokens';
  const name = selectedAsset?.name ?? 'Selected asset';
  const caption = selectedAsset && <p className="text-center text-sm text-ink-muted [overflow-wrap:anywhere]">{selectedAsset.name}</p>;
  return (
    <>
      <Block className="min-w-0">
        <FieldLabel as="div">
          {label}
          {required && <span className="text-danger-ink ml-1">*</span>}
          {optional && <> <span className="font-normal text-ink-muted">(optional)</span></>}
        </FieldLabel>
        {/* Driven by the id alone, so a chosen picture shows before the grid was ever opened. */}
        <div className={cn(
          'flex items-center justify-center overflow-hidden border',
          round ? 'mx-auto size-24 rounded-full' : 'aspect-3/2 max-h-37 w-full rounded-[10px]',
          selectedAssetId ? 'border-ink/18' : 'border-dashed border-ink/20',
        )}>
          {selectedAssetId ? (
            <FramedPicture
              // A new element per picture: one that failed to load stays hidden.
              key={selectedAssetId}
              src={api.getAssetThumbnailUrl(selectedAssetId, round ? 'tokens' : 'maps')}
              framingOf={round ? selectedAssetId : null}
              alt={name}
              className="size-full object-cover"
              onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
            />
          ) : (
            <ImageIcon className="size-6 text-ink-muted" aria-hidden="true" />
          )}
        </div>
        {/* Beside other pictures the name comes last, so the buttons stand at one height in each. */}
        {!tile && caption}
        {/* Side by side where there is room, one under the other in a narrow column. */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
          {allowUpload && (
            <Button type="button" variant="soft" icon={Upload} aria-label={tile ? `Upload: ${label}` : undefined} onClick={() => setUploadModalOpen(true)} className="px-2! whitespace-nowrap">
              Upload
            </Button>
          )}
          <Button type="button" variant="soft" icon={ImageIcon} aria-label={tile ? `${expanded ? 'Hide' : 'Browse assets'}: ${label}` : undefined} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="px-2! whitespace-nowrap">
            {expanded ? 'Hide' : 'Browse assets'}
          </Button>
        </div>
        {selectedAssetId && (
          <Button type="button" variant="soft" aria-label={tile ? `Remove: ${label}` : undefined} onClick={() => onSelect(null)} className="w-full text-danger-ink!">
            Remove
          </Button>
        )}
        {tile && caption}
        {uploadModal}
      </Block>
      {browse}
    </>
  );
}
