import { useId, useState, useEffect } from 'react';
import { campaignsToPlaceAssetIn } from '@/utils/campaignRoles';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Download, Trash2, Image as ImageIcon, FileAudio, ArrowRightLeft, Crop, type LucideIcon } from 'lucide-react';
import { Asset, AssetType, AssetScope, PlatformRole, Campaign } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import campaignService from '../../services/campaign.service';
import Button from '@/components/ui/Button';
import SlideOver, { SlideOverClose, useSlideOverTitleId } from '@/components/ui/SlideOver';
import { DialogHeading, DIALOG_HEAD_LINE } from '@/components/ui/Modal';
import { apiErrorMessage } from '@/utils/errors';
import { assetScopeLabel } from '@/utils/assetUrl';
import { formatFileSize } from '@/utils/format';
import FramingDialog from './FramingDialog';
import FramedPicture from './FramedPicture';
import AssetTags from './AssetTags';
import { Select } from '@/components/ui/Input';
import { Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { CAP, FieldLabel } from '@/components/ui/SettingsBlocks';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { cn } from '@/utils/cn';

interface AssetDetailPanelProps {
  asset: Asset;
  onClose: () => void;
  /** The page closes this panel once the asset is gone; see useAssetDelete. */
  onDelete: (asset: Asset) => void | Promise<void>;
  onUpdate?: (asset: Asset) => void;
}

/** The panel's head, a dialog's: the symbol tile, the name over its type and scope, and the X. */
function Head({ icon, name, parts }: { icon: LucideIcon; name: string; parts: string[] }) {
  return (
    <div data-modal-head-box="" className={cn(DIALOG_HEAD_LINE, 'flex shrink-0 items-start gap-u8')}>
      <div className="min-w-0 flex-1">
        <DialogHeading icon={icon} title={name} subtitle={parts} titleId={useSlideOverTitleId()} />
      </div>
      <SlideOverClose className="-my-0.5" />
    </div>
  );
}

/** A fact of the asset: its label, and the value in the panel's one value column. */
function Fact({ label, value }: { label: string; value: string }) {
  return <Row title={label} trailing={<span className={cn('w-33 text-center text-sm leading-5 text-ink-secondary [overflow-wrap:anywhere]', CAP)}>{value}</span>} />;
}

/** An id or a file name, which is long: under its label, in the monospace face. */
function CodeFact({ label, value }: { label: string; value: string }) {
  return <Row title={label} line={<span className="font-mono [overflow-wrap:anywhere]">{value}</span>} />;
}

/** Scopes in the order every control of the library shows them. */
const SCOPES = [AssetScope.USER, AssetScope.CAMPAIGN, AssetScope.GLOBAL];

/**
 * AssetDetailPanel Component
 * Slide-out panel showing asset details, preview, and actions
 * Added "Move to…" scope reassignment section
 */
export default function AssetDetailPanel({ asset, onClose, onDelete, onUpdate }: AssetDetailPanelProps) {
  const { user } = useAuth();
  const campaignFieldId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Local asset state so scope changes reflect immediately
  const [currentAsset, setCurrentAsset] = useState<Asset>(asset);

  // Move-to section state
  const [moveScope, setMoveScope] = useState<AssetScope | null>(null);
  const [moveCampaignId, setMoveCampaignId] = useState<string>('');
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moveSuccess, setMoveSuccess] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [framingOpen, setFramingOpen] = useState(false);

  // Campaigns the user belongs to
  const [userCampaigns, setUserCampaigns] = useState<Campaign[]>([]);

  useEffect(() => {
    setCurrentAsset(asset);
  }, [asset]);

  useEffect(() => {
    campaignService.getCampaigns().then(setUserCampaigns).catch(() => {});
  }, []);

  // Reset move state whenever the panel opens on a new asset
  useEffect(() => {
    setMoveScope(null);
    setMoveCampaignId('');
    setMoveError(null);
    setMoveSuccess(false);
    setPreviewFailed(false);
  }, [asset.id]);

  // ---------- Permission helpers ----------
  const isAdmin = user?.platformRole === PlatformRole.ADMIN;
  const canUploadGlobal = isAdmin || !!user?.globalAssetManager;

  // What the server will allow (canChange, from the asset list and the move's
  // reply): the uploader, the GM of a campaign asset's campaign, or an admin,
  // by the rule the delete and move routes share.
  const canDelete = currentAsset.canChange === true;

  // Scope is fixed for avatars
  const isScopeFixed = currentAsset.type === AssetType.AVATAR;

  const canMove = !isScopeFixed && currentAsset.canChange === true;

  // The campaigns that would take this asset: the ones the user runs, and for
  // token art the ones they play in too. The server refuses the rest, so the
  // picker offers only these. Running a campaign is not owning it: after a
  // handover the owner is an ordinary player there.
  const campaignTargets = campaignsToPlaceAssetIn(userCampaigns, currentAsset.type === AssetType.TOKEN, user?.id);

  // Available scopes to move to (exclude current). Personal is the
  // uploader's library, so only they (or an admin) may move an asset there,
  // and not at all when its uploader's account is gone, as the server says.
  const isUploader = user?.id === currentAsset.uploadedById;
  const availableMoveScopes: AssetScope[] = [];
  if (currentAsset.scope !== AssetScope.USER && currentAsset.uploadedById && (isUploader || isAdmin)) availableMoveScopes.push(AssetScope.USER);
  if (currentAsset.scope !== AssetScope.CAMPAIGN && campaignTargets.length > 0)
    availableMoveScopes.push(AssetScope.CAMPAIGN);
  if (currentAsset.scope !== AssetScope.GLOBAL && canUploadGlobal)
    availableMoveScopes.push(AssetScope.GLOBAL);

  // ---------- Helpers ----------
  const formatDate = (dateString: string): string => {
    const date = new Date(dateString);
    return `${date.getDate()} ${date.toLocaleDateString('en-US', { month: 'short' })} ${date.getFullYear()}`;
  };

  const getAssetUrl = (): string => {
    if (currentAsset.type === AssetType.MAP) return api.getAssetUrl(currentAsset.id, 'maps');
    if (currentAsset.type === AssetType.TOKEN) return api.getAssetUrl(currentAsset.id, 'tokens');
    if (currentAsset.type === AssetType.AVATAR) return currentAsset.uploadedById ? api.getAssetUrl(currentAsset.uploadedById, 'avatars') : '';
    if (currentAsset.type === AssetType.AUDIO) return api.getAssetUrl(currentAsset.id, 'audio');
    return '';
  };

  // ---------- Handlers ----------
  // The scope it has stands chosen; pressing it again takes a choice back.
  const chooseScope = (scope: AssetScope) => {
    setMoveScope(scope === currentAsset.scope ? null : scope);
    setMoveCampaignId('');
    setMoveError(null);
    setMoveSuccess(false);
  };

  const handleDownload = () => {
    window.open(api.getAssetDownloadUrl(currentAsset.id), '_blank', 'noopener,noreferrer');
  };

  const handleDelete = () => setConfirmOpen(true);

  const handleConfirmDelete = () => {
    setConfirmOpen(false);
    onDelete(currentAsset);
  };

  const handleMove = async () => {
    if (!moveScope) return;
    if (moveScope === AssetScope.CAMPAIGN && !moveCampaignId) {
      setMoveError('Please select a campaign.');
      return;
    }

    setMoving(true);
    setMoveError(null);
    setMoveSuccess(false);

    try {
      const result = await api.patchAssetScope(
        currentAsset.id,
        moveScope,
        moveScope === AssetScope.CAMPAIGN ? moveCampaignId : undefined,
      );
      const updated = result.asset;
      setCurrentAsset(updated);
      setMoveSuccess(true);
      setMoveScope(null);
      setMoveCampaignId('');
      onUpdate?.(updated);
    } catch (err) {
      // The reply's message says why; its error field is only the status label.
      setMoveError(apiErrorMessage(err) ?? 'Failed to move asset. Please try again.');
    } finally {
      setMoving(false);
    }
  };

  const isToken = currentAsset.type === AssetType.TOKEN;
  const selected = moveScope ?? currentAsset.scope;

  return (
    <>
      <ConfirmDialog
        isOpen={confirmOpen}
        title="Delete asset"
        message={`Are you sure you want to delete “${currentAsset.name}”? This action cannot be undone.`}
        confirmLabel="Delete"
        variant="quiet"
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmOpen(false)}
      />
      {/* The page mounts this inside AnimatePresence, which plays the exits. */}
      <SlideOver open onClose={onClose} className="flex flex-col sm:max-w-96 bg-surface p-u16 shadow-2xl">
        <Head icon={currentAsset.type === AssetType.AUDIO ? FileAudio : ImageIcon} name={currentAsset.name} parts={[currentAsset.type.charAt(0) + currentAsset.type.slice(1).toLowerCase(), assetScopeLabel(currentAsset.scope)]} />

        <div className="-mx-u16 -mb-u16 min-h-0 flex-1 overflow-y-auto p-u16">
          {/* Preview */}
          {currentAsset.type === AssetType.AUDIO ? (
            <audio src={getAssetUrl()} controls className="h-11 w-full" />
          ) : previewFailed ? (
            // In state, as React renders it: the fallback used to
            // replace React's own nodes here with innerHTML.
            <div className="grid aspect-4/3 place-items-center rounded-xl bg-fill text-sm text-ink-muted">Preview not available</div>
          ) : isToken || currentAsset.type === AssetType.AVATAR ? (
            <div className="grid aspect-4/3 place-items-center rounded-xl bg-fill">
              <FramedPicture
                src={getAssetUrl()}
                framingOf={isToken ? currentAsset.id : null}
                alt={currentAsset.name}
                className="aspect-square h-[64%] rounded-full border-2 border-ink/45 object-cover"
                onError={() => setPreviewFailed(true)}
              />
            </div>
          ) : (
            <img src={getAssetUrl()} alt={currentAsset.name} className="block aspect-4/3 w-full rounded-xl bg-fill object-contain" onError={() => setPreviewFailed(true)} />
          )}

          <div className="mt-u16 flex gap-u8">
            {/* Mistwarden, 2026-12-05: how the picture sits in a token's circle, for whoever may change it. */}
            {isToken && canDelete && (
              <Button variant="soft" icon={Crop} onClick={() => setFramingOpen(true)} className="flex-1">
                Adjust framing
              </Button>
            )}
            <Button variant="soft" icon={Download} onClick={handleDownload} className="flex-1">
              Download
            </Button>
          </div>

          {currentAsset.description && (
            <RowGroup title="Description">
              <p className={cn('text-sm leading-5 whitespace-pre-wrap text-ink-muted', CAP)}>{currentAsset.description}</p>
            </RowGroup>
          )}

          {currentAsset.tags.length > 0 && (
            <RowGroup title="Tags">
              <AssetTags tags={currentAsset.tags} />
            </RowGroup>
          )}

          {canMove && availableMoveScopes.length > 0 && (
            <RowGroup title="Move to">
              <div role="group" aria-label="Move to" className={cn('grid grid-flow-col auto-cols-fr', SEGMENT_TRACK)}>
                {SCOPES.filter((scope) => scope === currentAsset.scope || availableMoveScopes.includes(scope)).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => chooseScope(scope)}
                    aria-pressed={selected === scope}
                    className={cn(SEGMENT_BUTTON, 'min-h-10', selected === scope ? SEGMENT_ON : SEGMENT_OFF)}
                  >
                    {assetScopeLabel(scope)}
                  </button>
                ))}
              </div>

              {moveScope === AssetScope.CAMPAIGN && (
                <div className="fields-mid mt-u16 flex flex-col gap-u12">
                  <FieldLabel htmlFor={campaignFieldId}>Campaign</FieldLabel>
                  <Select id={campaignFieldId} value={moveCampaignId} onChange={(e) => setMoveCampaignId(e.target.value)} className={SELECT_BOX}>
                    <option value="">Choose a campaign</option>
                    {campaignTargets.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              {moveError && <Hint role="alert" className="mt-u16 text-danger-ink!">{moveError}</Hint>}
              {moveSuccess ? (
                <Hint role="status" className="mt-u16">Asset moved successfully.</Hint>
              ) : (
                <Button
                  variant="soft"
                  onClick={handleMove}
                  disabled={!moveScope || (moveScope === AssetScope.CAMPAIGN && !moveCampaignId)}
                  loading={moving}
                  icon={ArrowRightLeft}
                  className="mt-u16 w-full"
                >
                  {moving ? 'Moving' : `Move to ${assetScopeLabel(selected).toLowerCase()}`}
                </Button>
              )}
            </RowGroup>
          )}

          {isScopeFixed && (
            <RowGroup title="Move to">
              <p className={cn('text-sm leading-5 text-ink-muted', CAP)}>Avatar assets are always stored in your personal library and cannot be moved.</p>
            </RowGroup>
          )}

          <RowGroup title="Details">
            <Fact label="File size" value={formatFileSize(currentAsset.fileSize, { largest: 'MB' })} />
            <Fact label="MIME type" value={currentAsset.mimeType} />
            <Fact label="Original filename" value={currentAsset.originalName} />
            <Fact label="Uploaded by" value={user?.id === currentAsset.uploadedById ? 'You' : 'Another user'} />
            <Fact label="Uploaded on" value={formatDate(currentAsset.createdAt)} />
          </RowGroup>

          <RowGroup title="Technical details">
            <CodeFact label="Asset ID" value={currentAsset.id} />
            <CodeFact label="Filename" value={currentAsset.filename} />
            {currentAsset.campaignId && <CodeFact label="Campaign ID" value={currentAsset.campaignId} />}
          </RowGroup>

          {canDelete && (
            <Button variant="soft" icon={Trash2} onClick={handleDelete} className="mt-7 w-full text-danger-ink!">
              Delete
            </Button>
          )}
        </div>
      </SlideOver>
      {currentAsset.type === AssetType.TOKEN && (
        <FramingDialog
          open={framingOpen}
          onClose={() => setFramingOpen(false)}
          assetId={currentAsset.id}
          src={getAssetUrl()}
          name={currentAsset.name}
        />
      )}
    </>
  );
}
