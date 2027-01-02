// Added for Mistwarden on 2026-12-25.
/**
 * The token's picture, in its own window: search, the campaign's token pictures, none (the symbol or letter), upload,
 * framing, and the picture saved to the creature's library entry (a copy under its own name for an SRD creature).
 */

import { useCallback, useRef, useState } from 'react';
import { Image as ImageIcon, Save, Upload } from 'lucide-react';
import AssetGrid from '@/components/assets/AssetGrid';
import FramingDialog, { CardPictureDialog, FramingRows } from '@/components/assets/FramingDialog';
import { SearchBox } from '@/components/ui/SearchBox';
import TokenSymbol from '@/components/campaign/TokenSymbol';
import { Hint } from '@/components/ui/Block';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import Button from '@/components/ui/Button';
import Modal, { ModalLead } from '@/components/ui/Modal';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { useToast } from '@/contexts/ToastContext';
import { framingAssetId } from '@/hooks/useAssetFraming';
import api from '@/services/api';
import { AssetScope, AssetType, type Asset, type Campaign, type Token, type TokenDisposition, type UpdateTokenRequest } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { assetNameFrom } from '@/utils/assetName';
import { extractAssetId } from '@/utils/assetUrl';
import { cn } from '@/utils/cn';
import type { TokenIcon } from '@/utils/tokenIcons';
import { FIELD_BOX } from './shared';
import { useUnsaved } from '@/components/common/useUnsaved';

interface PictureWindowProps {
  token: Token;
  campaign: Campaign | null | undefined;
  /** What the token shows without a picture. */
  type: string;
  icon: TokenIcon | null;
  disposition: TokenDisposition | null;
  save: (changes: UpdateTokenRequest) => Promise<boolean>;
  onClose: () => void;
}

export default function PictureWindow({ token: current, campaign, type, icon, disposition, save: saveUpdate, onClose }: PictureWindowProps) {
  const { showToast } = useToast();
  const scroll = useScrollMore<HTMLDivElement>(undefined, 'y');
  // The picker grid fetches and searches the pictures itself; these are what
  // was typed into its search box, and pictures uploaded here, shown first.
  const [pictureSearch, setPictureSearch] = useState('');
  const [uploadedPictures, setUploadedPictures] = useState<Asset[]>([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isSavingToCreature, setIsSavingToCreature] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [showDuplicateNamePrompt, setShowDuplicateNamePrompt] = useState(false);
  const [duplicateName, setDuplicateName] = useState('');
  const [offeredName, setOfferedName] = useState('');
  // Mistwarden, 2026-12-05: Adjust framing, for the picture the token shows.
  const [framingOpen, setFramingOpen] = useState<'circle' | 'card' | null>(null);
  const framedAssetId = framingAssetId(current.imageUrl);
  const imageFileRef = useRef<HTMLInputElement>(null);

  const handlePictureLoadError = useCallback((err: unknown) => {
    showToast(apiErrorMessage(err) || 'Could not load your token pictures.', 'error');
  }, [showToast]);

  const handleSelectImage = useCallback(async (assetId: string) => {
    await saveUpdate({ imageUrl: assetId });
    onClose();
  }, [saveUpdate, onClose]);

  const handleClearImage = useCallback(async () => {
    await saveUpdate({ imageUrl: '' });
    onClose();
  }, [saveUpdate, onClose]);

  const handleImageUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !campaign) return;
    e.target.value = '';

    setIsUploadingImage(true);
    const baseName = file.name.replace(/\.[^.]+$/, '');
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', AssetType.TOKEN);
    formData.append('scope', AssetScope.CAMPAIGN);
    formData.append('campaignId', campaign.id);
    formData.append('name', assetNameFrom(baseName));

    try {
      const { asset } = await api.uploadAsset(formData);
      setUploadedPictures((prev) => [asset, ...prev]);
      await saveUpdate({ imageUrl: asset.id });
      onClose();
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Could not upload that picture.', 'error');
    } finally {
      setIsUploadingImage(false);
    }
  }, [campaign, saveUpdate, showToast, onClose]);

  // Step 1: GM clicks save — try direct update, or prompt for name if SRD
  const handleSaveImageToCreature = useCallback(async () => {
    if (!campaign || !current.creatureTemplateId || !current.imageUrl) return;
    setIsSavingToCreature(true);
    setDuplicateWarning(null);

    try {
      // Direct update works for custom creatures
      await api.updateCreature(campaign.id, current.creatureTemplateId, { imageUrl: current.imageUrl });
      onClose();
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status !== 403) {
        showToast(apiErrorMessage(err) || 'Could not save the picture to the creature.', 'error');
        setIsSavingToCreature(false);
        return;
      }

      // SRD creature — fetch its name and show the name prompt
      try {
        const original = await api.getCreature(campaign.id, current.creatureTemplateId);
        setDuplicateName(original.name);
        setOfferedName(original.name);

        // Check for existing duplicates to warn
        const { creatures } = await api.listCreatures(campaign.id, {
          search: original.name,
          source: 'custom',
          limit: 50,
        });
        const existingDupe = creatures.find(
          (c) => c.name.startsWith(original.name) && c.source === 'custom'
        );
        if (existingDupe) {
          setDuplicateWarning(
            `A custom copy of "${original.name}" already exists in this campaign.`
          );
        }
      } catch {
        setDuplicateName(current.name);
        setOfferedName(current.name);
      }
      setShowDuplicateNamePrompt(true);
    } finally {
      setIsSavingToCreature(false);
    }
  }, [campaign, current.creatureTemplateId, current.imageUrl, current.name, showToast, onClose]);

  // Step 2: GM confirms name — duplicate, rename, set image, relink token
  const handleConfirmDuplicate = useCallback(async () => {
    if (!campaign || !current.creatureTemplateId || !current.imageUrl || !duplicateName.trim()) return;
    setIsSavingToCreature(true);

    try {
      const duplicate = await api.duplicateCreature(campaign.id, current.creatureTemplateId);
      const finalName = duplicateName.trim();
      // Update the duplicate with the chosen name and the image
      await api.updateCreature(campaign.id, duplicate.id, {
        name: finalName,
        imageUrl: current.imageUrl,
      });
      // Relink this token to the new custom creature
      await saveUpdate({ creatureTemplateId: duplicate.id });
      setShowDuplicateNamePrompt(false);
      setDuplicateWarning(null);
      onClose();
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Could not make a custom copy of the creature.', 'error');
    } finally {
      setIsSavingToCreature(false);
    }
  }, [campaign, current.creatureTemplateId, current.imageUrl, duplicateName, saveUpdate, showToast, onClose]);

  const closePrompt = () => { setShowDuplicateNamePrompt(false); setDuplicateWarning(null); };
  const unsaved = useUnsaved(showDuplicateNamePrompt && duplicateName !== offeredName, closePrompt, { busy: isSavingToCreature });

  return (
    <>
      <Modal open={!showDuplicateNamePrompt} onClose={onClose} title="Token image" icon={ImageIcon} size="sm" phoneSheet footer={<Button variant="soft" onClick={onClose}>Cancel</Button>}>
        <input ref={imageFileRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
        <div className="flex flex-col gap-4 [&>.row-group]:-mb-3 [&>.row-group>.group-head]:[--sub-above:1rem]">
          <div className="flex"><SearchBox value={pictureSearch} onChange={setPictureSearch} aria-label="Search token pictures" placeholder="Search by name or tag" /></div>
          {/* The pictures scroll here, not in the grid, so a cut row fades. -m-0.5 takes back the grid's ring room. */}
          <div ref={scroll.ref} className={cn('-m-0.5 max-h-64 overflow-y-auto', scrollFade(scroll.more, { axis: 'y' }))}>
            <AssetGrid
              type={AssetType.TOKEN}
              search={pictureSearch}
              prepend={uploadedPictures}
              onLoadError={handlePictureLoadError}
              // imageUrl may hold a bare id or a full /api/assets path.
              selectedId={extractAssetId(current.imageUrl)}
              onSelect={(asset) => (asset ? handleSelectImage(asset.id) : handleClearImage())}
              columns={5}
              gapClass="gap-2"
              maxHeightClass=""
              leadingItem={
                <button type="button" onClick={handleClearImage} title="Use the letter." aria-pressed={!current.imageUrl}
                  className={cn('flex aspect-square flex-col items-center justify-center gap-2 rounded-ui border-2 bg-fill text-xs text-ink-muted', current.imageUrl ? 'border-transparent' : 'border-brand')}>
                  <TokenSymbol icon={icon} name={current.name} type={type} disposition={disposition} className="size-8" />
                  <span className="[text-box:trim-both_cap_alphabetic]">None</span>
                </button>
              }
            />
          </div>
          {/* 16 under the pictures, 8 between the button rows (sketch zeigen-npc-2). */}
          <div className="flex flex-col gap-2">
            <Button variant="soft" icon={Upload} loading={isUploadingImage} onClick={() => imageFileRef.current?.click()}>{isUploadingImage ? 'Uploading' : 'Upload'}</Button>
            {current.creatureTemplateId && current.imageUrl && (
              <Button variant="soft" icon={Save} loading={isSavingToCreature} onClick={handleSaveImageToCreature}>Save image to creature template</Button>
            )}
          </div>
          {framedAssetId && <FramingRows onOpen={setFramingOpen} />}
        </div>
      </Modal>
      {showDuplicateNamePrompt && (
        <Modal
          open
          onClose={unsaved.close}
          title="Save image to template"
          icon={ImageIcon}
          size="sm"
          footer={<>
            <Button variant="soft" onClick={unsaved.close}>Cancel</Button>
            <Button variant="primary" loading={isSavingToCreature} disabled={!duplicateName.trim()} onClick={handleConfirmDuplicate}>Create and save</Button>
          </>}
        >
          {unsaved.dialog}
          <form onSubmit={(e) => { e.preventDefault(); void handleConfirmDuplicate(); }}>
            <ModalLead className="text-wrap!">This is an SRD creature. A custom copy will be created in your campaign library.</ModalLead>
            <div className="flex flex-col gap-3">
              {duplicateWarning && <Hint className="text-warning-ink">{duplicateWarning}</Hint>}
              <FieldLabel htmlFor="custom-creature-name">Name for the custom creature</FieldLabel>
              <input id="custom-creature-name" type="text" value={duplicateName} onChange={(e) => setDuplicateName(e.target.value)} placeholder="e.g. Goblin (Forest Variant)" className={cn(FIELD_BOX, 'w-full')} data-autofocus />
            </div>
          </form>
        </Modal>
      )}
      {framedAssetId && current.imageUrl && [FramingDialog, CardPictureDialog].map((Window, i) => (
        <Window key={i} open={framingOpen === (i ? 'card' : 'circle')} onClose={() => setFramingOpen(null)} assetId={framedAssetId} src={current.imageUrl!} name={current.name} />
      ))}
    </>
  );
}
