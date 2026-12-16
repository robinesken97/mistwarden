import { useId, useState, useEffect, type ReactNode } from 'react';
import { campaignsToPlaceAssetIn } from '@/utils/campaignRoles';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import {
  Download,
  Trash2,
  Calendar,
  HardDrive,
  FileType,
  User,
  Check,
  Tag as TagIcon,
  MapPin,
  FileAudio,
  Image as ImageIcon,
  ArrowRightLeft,
  Loader,
  Crop,
  FileText,
  type LucideIcon,
} from 'lucide-react';
import { Asset, AssetType, AssetScope, PlatformRole, Campaign } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import campaignService from '../../services/campaign.service';
import Button from '@/components/ui/Button';
import SlideOver, { SlideOverClose, SlideOverTitle } from '@/components/ui/SlideOver';
import { apiErrorMessage } from '@/utils/errors';
import { assetScopeLabel } from '@/utils/assetUrl';
import { formatFileSize } from '@/utils/format';
import FramingDialog from './FramingDialog';
import { SCOPE_SYMBOL } from './assetTile';
import { Select } from '@/components/ui/Input';
import { Block, BlockHeader, BlockStack, Hint } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { cn } from '@/utils/cn';

interface AssetDetailPanelProps {
  asset: Asset;
  onClose: () => void;
  /** The page closes this panel once the asset is gone; see useAssetDelete. */
  onDelete: (asset: Asset) => void | Promise<void>;
  onUpdate?: (asset: Asset) => void;
}

/** A block of the panel: its header (a 20 px icon, bold), then its body 24 px of ink under it (index.css .card-body). */
function Section({ icon, title, body, children }: { icon: LucideIcon; title: string; body?: string; children: ReactNode }) {
  return (
    <div>
      <BlockHeader icon={icon} bold>{title}</BlockHeader>
      <div className={cn('card-body', body)}>{children}</div>
    </div>
  );
}

/** A fact of the asset: the label, its value on the line under it (a leading icon makes the label bold, as every ringed row). */
function FactRow({ icon: Icon, label, value, mono }: { /** null: an empty symbol slot, so the text starts in the same column as the rows that have one. */ icon?: LucideIcon | null; label: string; value: string; mono?: boolean }) {
  return (
    <Row
      lead={Icon ? <Icon className="size-5 text-ink-secondary" aria-hidden="true" /> : Icon === null ? <span /> : undefined}
      title={label}
      line={<span className={cn('[overflow-wrap:anywhere]', mono && 'font-mono')}>{value}</span>}
    />
  );
}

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
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getAssetUrl = (): string => {
    if (currentAsset.type === AssetType.MAP) return api.getAssetUrl(currentAsset.id, 'maps');
    if (currentAsset.type === AssetType.TOKEN) return api.getAssetUrl(currentAsset.id, 'tokens');
    if (currentAsset.type === AssetType.AVATAR) return currentAsset.uploadedById ? api.getAssetUrl(currentAsset.uploadedById, 'avatars') : '';
    if (currentAsset.type === AssetType.AUDIO) return api.getAssetUrl(currentAsset.id, 'audio');
    return '';
  };

  const getTypeIcon = () => {
    switch (currentAsset.type) {
      case AssetType.MAP:
        return <MapPin className="w-5 h-5 text-accent-ink" />;
      case AssetType.TOKEN:
        return <User className="w-5 h-5 text-brand-ink" />;
      case AssetType.AUDIO:
        return <FileAudio className="w-5 h-5 text-spirit-ink" />;
      case AssetType.AVATAR:
        return <User className="w-5 h-5 text-accent-ink" />;
      default:
        return <ImageIcon className="w-5 h-5 text-stone-gray" />;
    }
  };

  const scopeIcon = (scope: AssetScope) => {
    const Glyph = SCOPE_SYMBOL[scope];
    return <Glyph className="w-4 h-4" />;
  };

  // ---------- Handlers ----------
  const chooseScope = (scope: AssetScope) => {
    setMoveScope(scope);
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

  return (
    <>
      <ConfirmDialog
        isOpen={confirmOpen}
        title="Delete Asset"
        message={`Are you sure you want to delete "${currentAsset.name}"? This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmOpen(false)}
      />
      {/* The page mounts this inside AnimatePresence, which plays the exits. */}
      <SlideOver
        open
        onClose={onClose}
        className="max-w-2xl bg-paper-white shadow-2xl overflow-y-auto"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-moss-green/10 backdrop-blur-xs border-b border-moss-green/20 p-6">
          <div className="flex items-start justify-between">
            <div className="flex-1 min-w-0">
              <SlideOverTitle className="text-2xl font-bold text-brand-ink mb-1 truncate">
                {currentAsset.name}
              </SlideOverTitle>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="flex items-center gap-1 px-2 py-1 bg-parchment/50 border border-moss-green/20 rounded-md text-sm text-stone-gray">
                  {getTypeIcon()}
                  {currentAsset.type}
                </span>
                <span className="flex items-center gap-1 px-2 py-1 bg-parchment/50 border border-moss-green/20 rounded-md text-sm text-stone-gray">
                  {scopeIcon(currentAsset.scope)}
                  {assetScopeLabel(currentAsset.scope)}
                </span>
              </div>
            </div>
            <SlideOverClose
              className="p-2 hover:bg-moss-green/10 rounded-lg transition-colors"
              iconClassName="w-6 h-6 text-stone-gray"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-3 mt-4">
            <Button
              onClick={handleDownload}
              className="flex-1 flex items-center justify-center gap-2"
            >
              <Download className="w-5 h-5" />
              Download
            </Button>
            {canDelete && (
              <Button
                onClick={handleDelete}
                variant="danger" className="flex items-center justify-center gap-2"
              >
                <Trash2 className="w-5 h-5" />
                Delete
              </Button>
            )}
          </div>
        </div>

        {/* Content: blocks 24 px apart, each a block header and, 24 px under it, its body (index.css .card-body). */}
        <BlockStack className="p-6">
          {/* Preview */}
          <Section icon={ImageIcon} title="Preview" body="flex flex-col gap-3">
            <div className="relative w-full rounded-lg overflow-hidden bg-moss-green/10">
              {currentAsset.type === AssetType.AUDIO ? (
                <div className="flex items-center justify-center h-64">
                  <div className="text-center">
                    <FileAudio className="w-20 h-20 mx-auto mb-4 text-spirit-ink" />
                    <audio src={getAssetUrl()} controls className="mx-auto" />
                  </div>
                </div>
              ) : previewFailed ? (
                // In state, as React renders it: the fallback used to
                // replace React's own nodes here with innerHTML.
                <div className="flex items-center justify-center h-64">
                  <div className="text-stone-gray">Preview not available</div>
                </div>
              ) : (
                <img
                  src={getAssetUrl()}
                  alt={currentAsset.name}
                  className="w-full h-auto"
                  onError={() => setPreviewFailed(true)}
                />
              )}
            </div>
            {/* Mistwarden, 2026-12-05: how the picture sits in a token's circle, for whoever may change it. */}
            {currentAsset.type === AssetType.TOKEN && canDelete && (
              <Button variant="secondary" icon={Crop} onClick={() => setFramingOpen(true)} className="self-start">
                Adjust framing
              </Button>
            )}
          </Section>

          {/* Description */}
          {currentAsset.description && (
            <Section icon={FileText} title="Description">
              <p className="text-stone-gray whitespace-pre-wrap">{currentAsset.description}</p>
            </Section>
          )}

          {/* Tags */}
          {currentAsset.tags.length > 0 && (
            <Section icon={TagIcon} title="Tags" body="flex items-center gap-2 flex-wrap">
              {currentAsset.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-3 py-1 bg-warm-amber/15 text-accent-ink rounded-full text-sm"
                >
                  <TagIcon className="w-3 h-3" />
                  {tag}
                </span>
              ))}
            </Section>
          )}

          {/* Move to… */}
          {canMove && availableMoveScopes.length > 0 && (
            <Section icon={ArrowRightLeft} title="Move to…">
              <Block>
                {/* Scope: one offered is a soft button, two or more are segments filling the width */}
                {availableMoveScopes.length === 1 ? (
                  <Button
                    variant={moveScope ? 'soft-accent' : 'soft'}
                    icon={SCOPE_SYMBOL[availableMoveScopes[0]]}
                    aria-pressed={moveScope === availableMoveScopes[0]}
                    onClick={() => chooseScope(availableMoveScopes[0])}
                  >
                    {assetScopeLabel(availableMoveScopes[0])}
                  </Button>
                ) : (
                  <div role="group" aria-label="Move to" className={cn('grid grid-flow-col auto-cols-fr', SEGMENT_TRACK)}>
                    {availableMoveScopes.map((scope) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => chooseScope(scope)}
                        aria-pressed={moveScope === scope}
                        className={cn(SEGMENT_BUTTON, moveScope === scope ? SEGMENT_ON : SEGMENT_OFF)}
                      >
                        {scopeIcon(scope)}
                        {assetScopeLabel(scope)}
                      </button>
                    ))}
                  </div>
                )}

                {/* Campaign picker */}
                {moveScope === AssetScope.CAMPAIGN && (
                  <Block>
                    <FieldLabel htmlFor={campaignFieldId}>Select campaign</FieldLabel>
                    <Select
                      id={campaignFieldId}
                      value={moveCampaignId}
                      onChange={(e) => setMoveCampaignId(e.target.value)}
                      className="w-full text-sm"
                    >
                      <option value="">— choose a campaign —</option>
                      {campaignTargets.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </Block>
                )}

                {/* Error / success */}
                {moveError && <Hint role="alert" className="text-danger-ink!">{moveError}</Hint>}
                {moveSuccess && (
                  <Hint role="status" className="flex min-h-[1.125rem] items-center gap-1 text-brand-ink!">
                    <Check className="size-4 shrink-0" aria-hidden="true" />
                    <span className="[text-box:trim-both_cap_alphabetic]">Asset moved successfully.</span>
                  </Hint>
                )}

                {/* Confirm button */}
                {moveScope && !moveSuccess && (
                  <Button
                    onClick={handleMove}
                    disabled={moving || (moveScope === AssetScope.CAMPAIGN && !moveCampaignId)}
                    className="flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {moving ? (
                      <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowRightLeft className="w-4 h-4" />
                    )}
                    {moving ? 'Moving…' : `Move to ${assetScopeLabel(moveScope)}`}
                  </Button>
                )}
              </Block>
            </Section>
          )}

          {/* Scope is fixed notice for avatars */}
          {isScopeFixed && (
            <div className="p-3 bg-warm-amber/10 border border-warm-amber/30 rounded-lg text-sm text-stone-gray">
              Avatar assets are always stored in your personal library and cannot be moved.
            </div>
          )}

          {/* Metadata */}
          <Section icon={HardDrive} title="Metadata">
              <FactRow icon={HardDrive} label="File Size" value={formatFileSize(currentAsset.fileSize, { decimals: 2, largest: 'MB' })} />
              <FactRow icon={FileType} label="MIME Type" value={currentAsset.mimeType} />
              <FactRow icon={FileType} label="Original Filename" value={currentAsset.originalName} />
              <FactRow icon={User} label="Uploaded By" value={user?.id === currentAsset.uploadedById ? 'You' : 'Another user'} />
              <FactRow icon={Calendar} label="Uploaded On" value={formatDate(currentAsset.createdAt)} />
          </Section>

          {/* Technical Details */}
          <Section icon={FileType} title="Technical Details">
              <FactRow mono icon={FileType} label="Asset ID" value={currentAsset.id} />
              <FactRow mono icon={null} label="Filename" value={currentAsset.filename} />
              {currentAsset.campaignId && <FactRow mono icon={null} label="Campaign ID" value={currentAsset.campaignId} />}
          </Section>
        </BlockStack>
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
