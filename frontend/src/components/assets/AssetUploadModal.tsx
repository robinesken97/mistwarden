// Modified for Mistwarden on 2026-12-06: type and scope choices are segments in a track.
// Modified for Mistwarden on 2026-12-04: the drawn-map tag is kept out under its old name too.
import DropZone from '@/components/ui/DropZone';
import { useState, useRef, useCallback, useEffect, useId } from 'react';
import { X, Upload } from 'lucide-react';
import { api } from '../../services/api';
import { Asset, AssetType, AssetScope, PlatformRole, Campaign } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import campaignService from '../../services/campaign.service';
import { Button, Input, Modal, Select, Textarea } from '@/components/ui';
import { Hint } from '@/components/ui/Block';
import { FIELD, FieldLabel, Tag } from '@/components/ui/SettingsBlocks';
import ChoiceSegments, { SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { cn } from '@/utils/cn';
import { formatFileSize } from '@/utils/format';
import { useServerConfigQuery } from '@/hooks/queries';
import { getUploadLimit, formatUploadLimit } from '@/utils/uploadLimits';
import { apiErrorMessage } from '@/utils/errors';
import { campaignsToPlaceAssetIn } from '@/utils/campaignRoles';
import { ASSET_LIMITS, DRAWN_MAP_TAGS, DRAWN_MAP_TAG_REFUSAL } from '@/constants/assetLimits';
import { assetNameFrom } from '@/utils/assetName';
import { UPLOAD_EXTENSIONS } from '@/constants/uploadTypes';
import type { HandoutRow } from '@/utils/handouts';
import { useUnsaved } from '@/components/common/useUnsaved';

/** Who sees a handout, as its row in Handouts names it. */
type HandoutSeen = HandoutRow['seen'];

/** A file name's extension, lower case and with its dot, or '' for none. */
function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot).toLowerCase() : '';
}

interface AssetUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** `sees`: who it was uploaded for, with `askAudience`. */
  onSuccess: (asset: Asset, sees: HandoutSeen) => void;
  /** When set, locks the asset type and hides the type selector */
  defaultType?: AssetType;
  /** When set, locks the scope and hides the scope selector */
  defaultScope?: AssetScope;
  /** When set, pre-selects and locks the campaign, hides the campaign dropdown */
  defaultCampaignId?: string;
  /**
   * When set, the only choice is Personal, selected at first, or this
   * campaign's library, each with a line saying what it means: for a
   * picture the GM may be preparing in secret, as Create Map's is.
   */
  campaignOption?: string;
  /** A handout: the choice who sees it, the one its row in Handouts has. */
  askAudience?: boolean;
}

/** Who sees a handout from its upload on, and what the line under the choice says. */
const AUDIENCES: ReadonlyArray<readonly [HandoutSeen, string]> = [['everyone', 'Everyone'], ['players', 'Players'], ['hidden', 'Hidden']];
const AUDIENCE_LINE: Record<HandoutSeen, string> = {
  everyone: 'Everyone in the campaign sees it at once.',
  players: 'You choose the players right after the upload.',
  hidden: 'Only DMs see it until you show it.',
};

/** What each choice means, under it, when the dialog offers `campaignOption`. */
const CAMPAIGN_OPTION_CHOICES = [
  { scope: AssetScope.USER, label: 'Personal', hint: 'Players see it once its map is on screen, while you are in the campaign.' },
  { scope: AssetScope.CAMPAIGN, label: 'Campaign', hint: 'Players see it once its map is on screen, and it stays if you leave.' },
] as const;

const TYPE_OPTIONS = [[AssetType.MAP, 'Map'], [AssetType.TOKEN, 'Token'], [AssetType.AUDIO, 'Audio'], [AssetType.AVATAR, 'Avatar']] as const;

/**
 * AssetUploadModal Component
 * Upload modal scope selector refactored for three-scope model
 */
export default function AssetUploadModal({
  isOpen, onClose, onSuccess, defaultType, defaultScope, defaultCampaignId, campaignOption, askAudience,
}: AssetUploadModalProps) {
  const { user } = useAuth();
  const { data: serverConfig } = useServerConfigQuery();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const errorRef = useRef<HTMLParagraphElement>(null);
  // The refusal stands at the head of a long form, and Upload is at its foot.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  const isAdmin = user?.platformRole === PlatformRole.ADMIN;
  const canUploadGlobal = isAdmin || user?.globalAssetManager === true;

  // Compute the effective default scope:
  // - If a defaultScope prop was given, use it (falling back to USER if no permission for GLOBAL)
  // - If defaultCampaignId is set, default to CAMPAIGN
  // - Otherwise, default to USER (Personal)
  const computeDefaultScope = (): AssetScope => {
    if (defaultScope) {
      if (defaultScope === AssetScope.GLOBAL && !canUploadGlobal) return AssetScope.USER;
      return defaultScope;
    }
    if (defaultCampaignId) return AssetScope.CAMPAIGN;
    return AssetScope.USER;
  };

  // Form fields
  const [assetType, setAssetType] = useState<AssetType>(defaultType ?? AssetType.MAP);
  const [assetScope, setAssetScope] = useState<AssetScope>(computeDefaultScope);
  const [name, setName] = useState('');
  /** The name the file gave. */
  const [fileName, setFileName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  /** The last tag refused for being Paint's own. */
  const [tagKept, setTagKept] = useState(false);
  const [sees, setSees] = useState<HandoutSeen>('everyone');

  // Campaign selection state
  const [allCampaigns, setAllCampaigns] = useState<Campaign[] | null>(null);
  // With campaignOption, the campaign Campaign uploads to; it is sent only
  // once Campaign is chosen.
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(defaultCampaignId ?? campaignOption ?? '');

  // When type is AVATAR, always force USER scope
  useEffect(() => {
    if (assetType === AssetType.AVATAR) {
      setAssetScope(AssetScope.USER);
    }
  }, [assetType]);

  // Fetch all campaigns the user belongs to (used for scope availability + dropdown)
  useEffect(() => {
    if (isOpen && !defaultCampaignId && !campaignOption) {
      campaignService.getCampaigns().then((data) => {
        setAllCampaigns(data);
        // Auto-select first campaign if only one and scope is CAMPAIGN
        if (data.length === 1) {
          setSelectedCampaignId(data[0].id);
        }
      });
    }
  }, [isOpen, defaultCampaignId, campaignOption]);

  // Campaigns shown in dropdown: those the server lets this user put this
  // kind of asset into (the GM's for anything, a player's for token art).
  const dropdownCampaigns = campaignsToPlaceAssetIn(allCampaigns ?? [], assetType === AssetType.TOKEN, user?.id);

  // Whether the Campaign scope option should be available
  const hasCampaignAccess = dropdownCampaigns.length > 0;

  // Switching to a kind of asset the chosen campaign does not take (a
  // player's map, say) takes the choice back, once the list has arrived, so
  // an upload the server would refuse is never sent. Nothing is picked in
  // its place: the one campaign left may be one the user never meant to
  // share the file with. A campaign the dialog was opened for is left as it is.
  const offeredIds = dropdownCampaigns.map((c) => c.id).join(',');
  useEffect(() => {
    if (defaultCampaignId || allCampaigns === null || assetScope !== AssetScope.CAMPAIGN) return;
    const offered = offeredIds === '' ? [] : offeredIds.split(',');
    if (offered.includes(selectedCampaignId)) return;
    if (offered.length === 0) {
      setAssetScope(AssetScope.USER);
      setSelectedCampaignId('');
    } else {
      setSelectedCampaignId('');
    }
  }, [defaultCampaignId, allCampaigns, assetScope, offeredIds, selectedCampaignId]);

  // Reset form — returns to default values (honouring any locked defaults)
  const resetForm = () => {
    setSelectedFile(null);
    setAssetType(defaultType ?? AssetType.MAP);
    setAssetScope(computeDefaultScope());
    setName('');
    setFileName('');
    setDescription('');
    setTags([]);
    setTagInput('');
    setSees('everyone');
    setSelectedCampaignId(defaultCampaignId ?? campaignOption ?? '');
    setError(null);
    setUploadProgress(0);
  };

  // Handle drag events
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  // Validate file based on asset type
  const validateFile = (file: File, type: AssetType): string | null => {
    // Server-configured limit (MAX_<TYPE>_SIZE_MB), with a local fallback
    const maxSize = getUploadLimit(serverConfig, type);

    if (file.size > maxSize) {
      return `File size exceeds maximum of ${formatUploadLimit(maxSize)}`;
    }

    // The server's own list, by extension: the type a browser reports for a
    // file differs between browsers, and the server reads the file itself.
    const allowed: readonly string[] = UPLOAD_EXTENSIONS[type];
    if (allowed.length > 0 && !allowed.includes(extensionOf(file.name))) {
      return `Invalid file type. Allowed types: ${allowed.join(', ')}`;
    }

    return null;
  };

  const handleFileSelection = (file: File) => {
    const validationError = validateFile(file, assetType);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSelectedFile(file);
    setError(null);

    if (!name) {
      const given = assetNameFrom(file.name.replace(/\.[^/.]+$/, ''));
      setName(given);
      setFileName(given);
    }
  };

  // Not memoized: it must see the current asset type and limits, otherwise
  // dropped files are validated against whatever type was selected on mount.
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0 && !uploading) {
      handleFileSelection(files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      handleFileSelection(files[0]);
    }
  };

  const atTagLimit = tags.length >= ASSET_LIMITS.maxTags;

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tagInput.trim()) {
      e.preventDefault();
      // The server splits tags at their commas, so each piece is a tag of its
      // own, and is one here. Paint's tag marks a picture it may change and a
      // save may delete; a picture uploaded here never carries it, in any case.
      const pieces = tagInput.split(',').map((piece) => piece.trim()).filter((piece) => piece.length > 0);
      const kept = pieces.some((piece) => DRAWN_MAP_TAGS.includes(piece.toLowerCase()));
      const next = [...tags];
      for (const piece of pieces) {
        if (DRAWN_MAP_TAGS.includes(piece.toLowerCase()) || next.includes(piece) || next.length >= ASSET_LIMITS.maxTags) continue;
        next.push(piece);
      }
      // The notice stays until a tag is added after it.
      if (kept) setTagKept(true);
      else if (next.length > tags.length) setTagKept(false);
      setTags(next);
      setTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((tag) => tag !== tagToRemove));
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      setError('Please select a file.');
      return;
    }

    if (!name.trim()) {
      setError('Please enter a name for the asset.');
      return;
    }

    if (assetScope === AssetScope.CAMPAIGN && !selectedCampaignId) {
      setError('Please select a campaign.');
      return;
    }

    setUploading(true);
    setError(null);
    setUploadProgress(0);

    try {
      // Metadata first, file last: multer parses parts in order, so the server
      // knows the asset type even when it aborts an oversize file mid-stream
      // and can name the type and its limit in the error.
      const formData = new FormData();
      formData.append('type', assetType);
      formData.append('scope', assetScope);
      formData.append('name', name.trim());
      if (description.trim()) {
        formData.append('description', description.trim());
      }
      if (tags.length > 0) {
        formData.append('tags', tags.join(','));
      }
      if (assetScope === AssetScope.CAMPAIGN && selectedCampaignId) {
        formData.append('campaignId', selectedCampaignId);
      }
      // For chosen players it goes up hidden, and the list of players follows: at no moment does anyone else see it.
      if (askAudience && sees !== 'everyone') formData.append('hidden', 'true');
      formData.append('file', selectedFile);

      // How much has been sent, held under 100 until the server has answered:
      // it still checks and stores the file once the last byte arrives.
      const response = await api.uploadAsset(formData, (percent) => setUploadProgress(Math.min(percent, 99)));
      setUploadProgress(100);

      // Held until the window closes, so that a second press does not upload twice.
      setTimeout(() => {
        setUploading(false);
        onSuccess(response.asset, sees);
        resetForm();
        onClose();
      }, 500);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to upload asset.');
      setUploadProgress(0);
      setUploading(false);
    }
  };

  const handleClose = () => {
    if (!uploading) {
      resetForm();
      onClose();
    }
  };

  // The name is filled in from the file, so a picked file alone asks nothing, a name typed over it does.
  const unsaved = useUnsaved(isOpen && ((name.trim() !== '' && name !== fileName) || description !== '' || tags.length > 0 || tagInput !== ''), handleClose, { busy: uploading });

  if (!isOpen) return null;

  // Scope descriptions shown below the selector
  const scopeDescriptions: Record<AssetScope, string> = {
    // Not "only you" any more: access follows use. Once a map or token in one
    // of your campaigns points at this asset, that campaign's members can see
    // it — otherwise players got a blank battlemap and placeholder token art.
    [AssetScope.USER]: 'Yours, and usable in all your campaigns. Anyone in a campaign can see it once you use it there.',
    // A map picture is kept from players until the table is on a map using
    // it, wherever it is filed.
    [AssetScope.CAMPAIGN]: assetType === AssetType.MAP
      ? 'Shared with the selected campaign. Players see it once a map using it is on screen.'
      : 'Shared with all members of the selected campaign.',
    [AssetScope.GLOBAL]: 'Available to all users across all campaigns on this platform.',
  };

  // The scope in words, for the locked context banner
  const scopeWords: Record<AssetScope, string> = {
    [AssetScope.USER]: 'personal',
    [AssetScope.CAMPAIGN]: 'campaign',
    [AssetScope.GLOBAL]: 'global',
  };

  // Locked context banner label
  const lockedLabel = defaultType && defaultScope
    ? `Uploading as a ${scopeWords[defaultScope]} ${defaultType.toLowerCase()} asset`
    : defaultScope
    ? `Scope locked to ${scopeWords[defaultScope]}`
    : defaultCampaignId
    ? 'Campaign locked for this upload'
    : null;

  // Whether AVATAR type is active (scope is always USER, selector hidden)
  const isAvatarType = assetType === AssetType.AVATAR;
  const isDocument = defaultType === AssetType.DOCUMENT;
  const noun = isDocument ? 'document' : 'asset';

  const scopeOptions = [
    [AssetScope.USER, 'Personal'],
    ...(hasCampaignAccess ? [[AssetScope.CAMPAIGN, 'Campaign'] as const] : []),
    ...(canUploadGlobal ? [[AssetScope.GLOBAL, 'Global'] as const] : []),
  ] as const;

  return (
    <Modal mid
      open={isOpen}
      onClose={unsaved.close}
      title={isDocument ? 'Upload a document' : 'Upload asset'}
      icon={Upload}
      size="md"
      closeDisabled={uploading}
      footer={
        <>
          <Button onClick={unsaved.close} disabled={uploading} variant="secondary">
            Cancel
          </Button>
          <Button onClick={handleUpload} disabled={!selectedFile || !name.trim() || uploading}>
            Upload
          </Button>
        </>
      }
    >
      {unsaved.dialog}
      <div className="flex flex-col gap-6">
        {error && (
          <p ref={errorRef} role="alert" className="text-sm text-danger-ink">
            {error}
          </p>
        )}

        {/* Locked context banner */}
        {lockedLabel && !askAudience && <Hint>{lockedLabel}.</Hint>}

        {askAudience && (
          <div className="flex flex-col gap-3">
            <ChoiceSegments label="Who sees it" value={sees} options={AUDIENCES} onChange={setSees} disabled={uploading} describedBy={`${id}-sees`} />
            <Hint id={`${id}-sees`} className="text-center">{AUDIENCE_LINE[sees]}</Hint>
          </div>
        )}

        {/* Asset Type Selection: hidden when type is pre-locked */}
        {!defaultType && (
          <ChoiceSegments label="Type" value={assetType} options={TYPE_OPTIONS} onChange={setAssetType} disabled={uploading} />
        )}

        {/* Personal or the one campaign, each saying what it means */}
        {campaignOption && !defaultScope && !isAvatarType && (
          <div className="flex flex-col gap-3">
            <FieldLabel as="div">Save to</FieldLabel>
            <div className={cn('grid grid-cols-1 sm:grid-cols-2', SEGMENT_TRACK)}>
              {CAMPAIGN_OPTION_CHOICES.map(({ scope, label, hint }) => (
                <button
                  key={scope}
                  type="button"
                  onClick={() => setAssetScope(scope)}
                  disabled={uploading}
                  aria-pressed={assetScope === scope}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-lg p-3 text-center text-sm transition-[color,background-color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-50',
                    assetScope === scope ? SEGMENT_ON : SEGMENT_OFF,
                  )}
                >
                  <span>{label}</span>
                  <span className="text-xs font-normal text-ink-muted">{hint}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scope Selection: hidden when scope is pre-locked OR when type is AVATAR */}
        {!campaignOption && !defaultScope && !isAvatarType && (
          <div className="flex flex-col gap-3">
            <ChoiceSegments
              label="Scope"
              value={assetScope}
              options={scopeOptions}
              onChange={setAssetScope}
              disabled={uploading}
              describedBy={`${id}-scope`}
            />
            <Hint id={`${id}-scope`} className="text-center">{scopeDescriptions[assetScope]}</Hint>
          </div>
        )}

        {/* AVATAR auto-scope notice */}
        {isAvatarType && !defaultScope && <Hint>Avatars are always saved to your Personal library.</Hint>}

        {/* Campaign Selection: shown only when scope is CAMPAIGN and campaign not pre-locked */}
        {!defaultCampaignId && !campaignOption && assetScope === AssetScope.CAMPAIGN && (
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${id}-campaign`}>Campaign</FieldLabel>
            <Select
              id={`${id}-campaign`}
              value={selectedCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              disabled={uploading}
              className={FIELD}
            >
              <option value="">Choose a campaign</option>
              {dropdownCampaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </Select>
            {dropdownCampaigns.length === 0 && (
              <Hint>
                {assetType === AssetType.TOKEN
                  ? 'You need to play in or run a campaign to upload tokens to it.'
                  : 'You need to be a DM of a campaign to upload campaign assets.'}
              </Hint>
            )}
          </div>
        )}

        {/* File Upload Area */}
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileInputChange}
          disabled={uploading}
          className="hidden"
          accept={UPLOAD_EXTENSIONS[assetType].length > 0 ? UPLOAD_EXTENSIONS[assetType].join(',') : undefined}
        />
        <DropZone
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          // Not disabled: a file dropped on a disabled button could open in the tab and end the upload.
          aria-disabled={uploading}
          dragging={isDragging}
          chosen={selectedFile?.name}
          note={selectedFile
            ? formatFileSize(selectedFile.size, { largest: 'MB' })
            : `Up to ${formatUploadLimit(getUploadLimit(serverConfig, assetType))}.`}
        />

        <div className="flex flex-col gap-3">
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={uploading}
            maxLength={ASSET_LIMITS.maxNameLength}
            placeholder={`Enter ${noun} name`}
            className={FIELD}
          />
        </div>

        <div className="flex flex-col gap-3">
          <FieldLabel htmlFor={`${id}-description`}>Description <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
          <Textarea
            id={`${id}-description`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={uploading}
            maxLength={ASSET_LIMITS.maxDescriptionLength}
            placeholder={`Enter ${noun} description`}
            rows={3}
            className={cn(FIELD, 'resize-none')}
          />
        </div>

        <div className="flex flex-col gap-3">
          <FieldLabel htmlFor={`${id}-tags`}>Tags <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
          <Input
            id={`${id}-tags`}
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={handleAddTag}
            disabled={uploading}
            maxLength={ASSET_LIMITS.maxTagLength}
            placeholder="Type a tag and press Enter"
            className={FIELD}
          />
          {tagKept && <Hint>{DRAWN_MAP_TAG_REFUSAL}</Hint>}
          {atTagLimit && <Hint>An asset can have at most {ASSET_LIMITS.maxTags} tags.</Hint>}
          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => (
                <Tag key={tag}>
                  {tag}
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    disabled={uploading}
                    aria-label={`Remove tag ${tag}`}
                    className="relative ml-1 inline-block align-middle after:absolute after:-inset-2.5 hover:text-danger-ink disabled:opacity-50"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </Tag>
              ))}
            </div>
          )}
        </div>

        {/* Upload Progress */}
        {uploading && (
          <div className="flex flex-col gap-3">
            <div role="progressbar" aria-label="Upload progress" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100} className="h-1 overflow-hidden rounded-full bg-fill">
              <div className="h-full bg-brand transition-[width]" style={{ width: `${uploadProgress}%` }} />
            </div>
            <Hint>Uploading, {uploadProgress}%.</Hint>
          </div>
        )}
      </div>
    </Modal>
  );
}
