// ============================================
// AssetPicker
// The labelled shell around AssetGrid: a Browse/Upload header, a search
// box, the selected-asset preview row, and the collapsible grid itself.
//
// Used where an asset is chosen as part of a form — the map create/edit
// dialogs and the creature editor. The token panels use AssetGrid
// directly, because they supply their own surrounding layout.
// ============================================

import { useState } from 'react';
import { assetDirectory } from '@/utils/assetUrl';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Image as ImageIcon, Search, Upload } from 'lucide-react';
import { api } from '@/services/api';
import type { Asset } from '@/types';
import { AssetType, AssetScope } from '@/types';
import AssetUploadModal from '@/components/assets/AssetUploadModal';
import AssetGrid from '@/components/assets/AssetGrid';
import { Button } from '@/components/ui';
import { cn } from '@/utils/cn';
import { Block } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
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
  /** Whether the Upload New button is offered. */
  allowUpload?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  columns?: 3 | 4 | 5;
  /**
   * The scene windows' look (sketch bibliothek/7b-scenes-forms): the picture itself in a 3:2
   * box over one button. The grid, Upload New and Clear open under it, across the whole row
   * of a `sm:grid-cols-3` parent.
   */
  tile?: boolean;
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
  searchPlaceholder = 'Search assets...',
  emptyMessage,
  columns = 3,
  tile = false,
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
  const uploadModal = allowUpload && (
    <AssetUploadModal
      isOpen={uploadModalOpen}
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
          <Block>
            {tile && (allowUpload || selectedAssetId) && (
              <div className="grid grid-flow-col auto-cols-fr gap-2">
                {allowUpload && <Button type="button" onClick={() => setUploadModalOpen(true)} variant="soft" icon={Upload} className="px-2!">Upload New</Button>}
                {selectedAssetId && <Button type="button" onClick={() => onSelect(null)} variant="soft" className="px-2! text-danger-ink!">Clear</Button>}
              </div>
            )}
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-gray" />
              <input
                type="text"
                placeholder={searchPlaceholder}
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
            />
          </Block>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (tile) {
    const picture = selectedAssetId
      ? <img src={api.getAssetThumbnailUrl(selectedAssetId, dir === 'tokens' ? 'tokens' : 'maps')} alt={selectedAsset?.name ?? 'Selected asset'} className="size-full object-cover" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
      : <ImageIcon className="size-6 text-ink-muted" aria-hidden="true" />;
    const action = selectedAssetId ? 'Change' : 'Browse assets';
    return (
      <>
        <Block className="min-w-0">
          <FieldLabel as="div">
            {label}
            {optional && ' (optional)'}
          </FieldLabel>
          <div className={cn('flex aspect-3/2 max-h-37 w-full items-center justify-center overflow-hidden rounded-[10px] border', selectedAssetId ? 'border-ink/18' : 'border-dashed border-ink/20')}>
            {picture}
          </div>
          <Button type="button" variant="soft" icon={selectedAssetId ? undefined : ImageIcon} aria-label={`${action}: ${label}`} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="mt-[-0.25rem] w-full px-2! [&_svg]:size-5!">
            {expanded ? 'Hide' : action}
          </Button>
          {uploadModal}
        </Block>
        {browse}
      </>
    );
  }

  return (
    <Block>
      <div className="relative flex items-center justify-between">
        <FieldLabel>
          {label}
          {required && <span className="text-danger-ink ml-1">*</span>}
          {optional && <> <span className="font-normal text-ink-muted">(optional)</span></>}
        </FieldLabel>
        {/* The label keeps its line. Clear's 44 px area ends at the buttons below (12 px under the label), so it overlaps none; its word stands on the label's centre line. */}
        {selectedAssetId && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="absolute right-0 -bottom-3 inline-flex h-11 min-w-11 items-center justify-end pt-2.5 text-sm text-danger-ink"
          >
            <span className="[text-box:trim-both_cap_alphabetic]">Clear</span>
          </button>
        )}
      </div>
      {/* Regular secondary buttons in a row of their own that fills the width (style B), so the label keeps its line at 360 px. */}
      <div className="grid grid-flow-col auto-cols-fr gap-2">
        {allowUpload && (
          <Button type="button" onClick={() => setUploadModalOpen(true)} variant="secondary" icon={Upload} className="px-2! whitespace-nowrap">
            Upload New
          </Button>
        )}
        <Button type="button" onClick={() => setExpanded((v) => !v)} variant="secondary" className="px-2! whitespace-nowrap">
          {expanded ? 'Hide' : 'Browse Assets'}
        </Button>
      </div>

      {uploadModal}

      {/* Selected preview — driven by the id alone, so an already-chosen
          asset shows immediately instead of only after the grid is opened.
          The name fills in once the grid has loaded and can supply it. */}
      {selectedAssetId && (
        <Row
          flush
          lead={
            <FramedPicture
              src={api.getAssetUrl(selectedAssetId, dir)}
              framingOf={dir === 'tokens' ? selectedAssetId : null}
              alt={selectedAsset?.name ?? 'Selected asset'}
              className="size-10 object-cover rounded-lg"
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          }
          title={selectedAsset?.name ?? 'Selected'}
          trailing={<Check className="w-5 h-5 text-brand-ink shrink-0" />}
        />
      )}

      {browse}
    </Block>
  );
}
