// ============================================
// TokenManager
// GM slide-over panel for adding and managing tokens on the current map
// ============================================

import { DISPOSITION_PICKED } from '@/utils/tokenColours';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Swords,
  Loader2,
  Eye,
  EyeOff,
  HelpCircle,
  Ghost,
  Map as MapIcon,
  Trash2,
  ChevronRight,
  Plus,
  Upload,
  Check,
  X,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGameStore, useTokenListIgnoringMovement } from '@/stores/gameStore';
import api from '@/services/api';
import type { Asset, CreateTokenRequest, Token, TokenDisplayMode } from '@/types';
import { AssetType, AssetScope, TokenLayer, TokenType, TokenDisposition } from '@/types';
import { gmTokenControls } from '@/utils/gmTokenMenu';
import { apiErrorMessage } from '@/utils/errors';
import Button from '@/components/ui/Button';
import SlideOver, { useSlideOverTitleId } from '@/components/ui/SlideOver';
import { IconButton, ListRow, PanelHeader, SectionHeader, Select } from '@/components/ui';
import AssetGrid from '@/components/assets/AssetGrid';
import { ASSET_TILE_CHECK, ASSET_TILE_PICKED, assetTileClass } from '@/components/assets/assetTile';
import TokenVisionField, { squaresForFeet, useSheetDarkvisionFeet } from './TokenVisionField';
import TokenLightField from './TokenLightField';
import type { CarriedLight } from '@/types/walls';
import RemoveTokenDialog from './RemoveTokenDialog';
import { setTokenFlag, showHpBarByDefault } from '@/utils/tokenFlags';
import { tokenControllerStanding } from '@/utils/tokenCopy';
import { assetNameFrom } from '@/utils/assetName';
import ChoiceSegments from '@/components/ui/ChoiceSegments';

// ============================================
// Constants
// ============================================

const SIZE_OPTIONS = [
  { label: 'Small/Med', sublabel: '1×1', value: { width: 1, height: 1 } },
  { label: 'Large',     sublabel: '2×2', value: { width: 2, height: 2 } },
  { label: 'Huge',      sublabel: '3×3', value: { width: 3, height: 3 } },
];

// ============================================
// Props
// ============================================

interface TokenManagerProps {
  isOpen: boolean;
  onClose: () => void;
}

// ============================================
// Component
// ============================================

export default function TokenManager({ isOpen, onClose }: TokenManagerProps) {
  const { campaign, viewedMap } = useCampaign();
  // Manager lists tokens by name/flags — no need to re-render on moves.
  const tokens = useTokenListIgnoringMovement();

  // ── Asset picker state ──
  // The picker grid fetches and searches the pictures itself; these are what
  // was typed into its search box, and pictures uploaded here, shown first.
  const [pictureSearch, setPictureSearch] = useState('');
  const [uploadedPictures, setUploadedPictures] = useState<Asset[]>([]);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Add-token form state ──
  const [tokenName, setTokenName] = useState('');
  const [tokenSize, setTokenSize] = useState({ width: 1, height: 1 });
  const [tokenLayer, setTokenLayer] = useState<TokenLayer>(TokenLayer.TOKEN);
  const [assignTo, setAssignTo] = useState<string>('none');
  // The character a Player token stands for; empty for none.
  const [characterId, setCharacterId] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  // ── Token type fields ──
  const [tokenType, setTokenType] = useState<TokenType>(TokenType.NPC);
  const [displayMode, setDisplayMode] = useState<TokenDisplayMode>('pog');
  const [disposition, setDisposition] = useState<TokenDisposition>(TokenDisposition.HOSTILE);
  const [hpMax, setHpMax] = useState<number>(0);
  const [tokenNotes, setTokenNotes] = useState('');
  const [showHpBar, setShowHpBar] = useState(showHpBarByDefault(TokenDisposition.HOSTILE));
  const [initiative, setInitiative] = useState<string>('');
  const [sightRadius, setSightRadius] = useState(0);
  const [light, setLight] = useState<CarriedLight | null>(null);
  // Placing a token already hidden. Offered for the tokens that are secrets
  // (see utils/gmTokenMenu.ts). An object defaults to hidden, which is what
  // a secret door or a trapped chest wants; a creature defaults to visible, so
  // an ordinary monster is not placed invisible by accident. The form opens on
  // NPC, and the type buttons keep the two in step.
  const [placeHidden, setPlaceHidden] = useState(false);

  // ── Token list action state ──
  const [movingTokenId, setMovingTokenId] = useState<string | null>(null);
  const [isMovingTokenMap, setIsMovingTokenMap] = useState(false);
  const [togglingVisibilityId, setTogglingVisibilityId] = useState<string | null>(null);
  const [togglingLayerId, setTogglingLayerId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // The token whose Remove button was clicked, until it is confirmed or cancelled.
  const [tokenToRemove, setTokenToRemove] = useState<Token | null>(null);

  const [error, setError] = useState<string | null>(null);

  // Cleared each time the manager opens, as it was when it fetched itself.
  useEffect(() => {
    if (isOpen) setError(null);
  }, [isOpen]);

  // ── Derived values ──
  // Only a player can be given a token; the server refuses a spectator.
  const players = campaign?.memberships?.filter((m) => m.role === 'PLAYER') ?? [];
  const characters = [...(campaign?.characters ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const ownerName = (userId: string) =>
    campaign?.memberships?.find((m) => m.userId === userId)?.user?.displayName ?? 'unknown owner';
  const pickedCharacter = tokenType === TokenType.PLAYER ? characters.find((c) => c.id === characterId) : undefined;

  // Picking a character names the token after it, unless a name is typed or
  // it still has the last character's, and gives it to the character's owner
  // while they are a player; the GM can change either before placing it.
  const pickCharacter = (id: string) => {
    const previous = characters.find((c) => c.id === characterId);
    const next = characters.find((c) => c.id === id);
    setCharacterId(id);
    // The last character's darkvision, if the field still holds it, is not this one's.
    if (pickedDarkvision !== undefined && sightRadius === squaresForFeet(pickedDarkvision, feetPerSquare)) setSightRadius(0);
    if (!next) return;
    if (!tokenName.trim() || tokenName === previous?.name) setTokenName(next.name);
    setAssignTo(players.some((m) => m.userId === next.userId) ? next.userId : 'none');
  };
  // A 5E sheet's darkvision becomes the token's sight once the sheet has
  // loaded; the campaign's character list carries no sheets.
  const pickedDarkvision = useSheetDarkvisionFeet(pickedCharacter?.id);
  const feetPerSquare = viewedMap?.feetPerSquare ?? 5;
  useEffect(() => {
    if (pickedDarkvision !== undefined) setSightRadius(squaresForFeet(pickedDarkvision, feetPerSquare));
  }, [pickedDarkvision, feetPerSquare]);
  // A scene template is never a destination: tokens on it would be prepared for no table.
  const otherMaps = (campaign?.maps ?? []).filter((m) => m.id !== viewedMap?.id && !m.isTemplate);
  const canAdd = !!tokenName.trim() && !!viewedMap;

  // ============================================
  // Add Token
  // ============================================

  const handleSelectAsset = (asset: Asset) => {
    setSelectedAsset(asset);
    // Pre-fill name from asset name only if the field is still empty
    if (!tokenName) setTokenName(asset.name || asset.originalName || '');
  };

  const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !campaign) return;
    // Reset file input so the same file can be re-uploaded if needed
    e.target.value = '';

    setIsUploading(true);
    setUploadError(null);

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
      setSelectedAsset(asset);
      setTokenName((prev) => prev || asset.name || baseName);
    } catch (err) {
      setUploadError(apiErrorMessage(err) || 'Upload failed — check file type and size');
    } finally {
      setIsUploading(false);
    }
  }, [campaign]);

  const handleAddToken = useCallback(async () => {
    if (!campaign || !viewedMap || !tokenName.trim()) return;
    setIsAdding(true);
    setError(null);

    // Place at the center of the current map
    const position = {
      x: Math.floor(viewedMap.width / 2),
      y: Math.floor(viewedMap.height / 2),
    };

    try {
      // Build type-specific payload
      const basePayload = {
        name: tokenName.trim(),
        imageUrl: selectedAsset?.id || pickedCharacter?.tokenImageUrl || '',
        position,
        size: tokenSize,
        type: tokenType,
        displayMode,
        conditions: [] as string[],
        light: light?.enabled ? light : null,
      };

      let tokenPayload: CreateTokenRequest;
      if (tokenType === TokenType.PLAYER) {
        tokenPayload = {
          ...basePayload,
          characterId: pickedCharacter?.id ?? null,
          layer: tokenLayer,
          visible: true,
          controlledBy: assignTo !== 'none' ? assignTo : null,
          disposition: null,
          hp: null,
          showHpBar: false,
          notes: '',
          initiative: null,
          sightRadius,
        };
      } else if (tokenType === TokenType.NPC) {
        const hpValue = hpMax > 0 ? { current: hpMax, max: hpMax, temp: 0 } : null;
        tokenPayload = {
          ...basePayload,
          layer: tokenLayer,
          visible: !placeHidden,
          controlledBy: assignTo !== 'none' ? assignTo : null,
          disposition,
          hp: hpValue,
          showHpBar: hpMax > 0 ? showHpBar : false,
          notes: tokenNotes.trim(),
          initiative: initiative !== '' ? parseInt(initiative, 10) : null,
          sightRadius,
        };
      } else {
        // Object
        tokenPayload = {
          ...basePayload,
          layer: TokenLayer.TOKEN,
          visible: !placeHidden,
          controlledBy: null,
          disposition: null,
          hp: null,
          showHpBar: false,
          notes: tokenNotes.trim(),
          initiative: null,
        };
      }

      const result = await api.addToken(campaign.id, viewedMap.id, tokenPayload);

      // Optimistic local update then broadcast so other clients get the new token
      useGameStore.getState().addToken(result.token, viewedMap.id);

      // Reset form (keep asset selected in case GM wants to place another)
      setTokenName('');
      setTokenSize({ width: 1, height: 1 });
      setTokenLayer(TokenLayer.TOKEN);
      setAssignTo('none');
      setCharacterId('');
      setDisplayMode('pog');
      setHpMax(0);
      setTokenNotes('');
      setShowHpBar(showHpBarByDefault(TokenDisposition.HOSTILE));
      setInitiative('');
      setSightRadius(0);
      setLight(null);
      setPlaceHidden(tokenType === TokenType.OBJECT);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to add token to map');
    } finally {
      setIsAdding(false);
    }
  }, [campaign, viewedMap, selectedAsset, pickedCharacter, tokenName, tokenSize, tokenLayer, assignTo, tokenType, displayMode, disposition, hpMax, tokenNotes, showHpBar, initiative, sightRadius, light, placeHidden]);

  // ============================================
  // Token List Actions
  // ============================================

  const handleToggleVisibility = async (token: Token) => {
    if (!campaign || !viewedMap) return;
    setTogglingVisibilityId(token.id);
    try {
      await setTokenFlag(campaign.id, viewedMap.id, token, 'visible', !token.visible);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to toggle token visibility');
    } finally {
      setTogglingVisibilityId(null);
    }
  };

  const handleToggleObscured = async (token: Token) => {
    if (!campaign || !viewedMap) return;
    setTogglingVisibilityId(token.id);
    try {
      await setTokenFlag(campaign.id, viewedMap.id, token, 'obscured', !token.obscured);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to toggle token identity');
    } finally {
      setTogglingVisibilityId(null);
    }
  };

  const handleToggleLayer = async (token: Token) => {
    if (!campaign || !viewedMap) return;
    setTogglingLayerId(token.id);
    const newLayer = token.layer === TokenLayer.TOKEN ? TokenLayer.SPIRIT : TokenLayer.TOKEN;
    try {
      await api.updateToken(campaign.id, viewedMap.id, token.id, { layer: newLayer });
      useGameStore.getState().patchToken(token.id, { layer: newLayer }, viewedMap.id);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to move token between layers');
    } finally {
      setTogglingLayerId(null);
    }
  };

  const handleMoveToMap = async (token: Token, targetMapId: string) => {
    if (!campaign || !viewedMap) return;
    setIsMovingTokenMap(true);
    setError(null);

    const targetMap = campaign.maps?.find((m) => m.id === targetMapId);
    if (!targetMap) return;

    try {
      // One request: the server moves the token as it is, clamped onto the
      // target map, and tells everyone on this map itself.
      await api.moveTokens(campaign.id, viewedMap.id, [token.id], targetMap.id);

      useGameStore.getState().removeToken(token.id, viewedMap.id);
      setMovingTokenId(null);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to move token to map');
    } finally {
      setIsMovingTokenMap(false);
    }
  };

  const handleDelete = async (token: Token) => {
    if (!campaign || !viewedMap) return;
    setTokenToRemove(null);
    setDeletingId(token.id);
    try {
      await api.deleteToken(campaign.id, viewedMap.id, token.id);
      useGameStore.getState().removeToken(token.id, viewedMap.id);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to remove token from map');
    } finally {
      setDeletingId(null);
    }
  };

  // ============================================
  // Render
  // ============================================

  return (
    <>
    <SlideOver
      open={isOpen}
      onClose={onClose}
      className="max-w-sm bg-paper-white shadow-2xl flex h-full flex-col overflow-hidden"
    >
      <TokenManagerHeader onClose={onClose} />

      {/* Body; its scroll padding keeps a focused field's ring in view at the edges. */}
      <div className="min-h-0 flex-1 overflow-y-auto scroll-py-u8 p-u16 space-y-u24">
        {/* Error */}
        {error && (
          <div className="px-u16 py-u12 bg-danger/10 border border-danger/20 text-danger-ink text-sm rounded-cozy">
            {error}
          </div>
        )}

        {/* ── Section 1: Add Token ── */}
        <section>
          <SectionHeader title="Add Token" className="mb-u12" />

          {/* Token Type Selector */}
          <div className="mb-u12">
            <label className="text-xs text-stone-gray font-medium block mb-u4">
              Token Type
            </label>
            <div className="flex gap-u8">
              {([
                { type: TokenType.PLAYER, label: 'Player' },
                { type: TokenType.NPC,    label: 'NPC / Creature' },
                { type: TokenType.OBJECT, label: 'Object' },
              ] as const).map(({ type, label }) => (
                <button
                  key={type}
                  onClick={() => { setTokenType(type); setPlaceHidden(type === TokenType.OBJECT); }}
                  className={`touch-target flex-1 py-1.5 text-xs rounded-cozy border transition-all ${
                    tokenType === type
                      ? 'border-moss-green bg-moss-green/10 text-brand-ink font-semibold'
                      : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tokenType === TokenType.PLAYER && (
              <p className="text-xs text-stone-gray mt-u4">
                A player token stands for a character: the token opens its sheet and rolls with its numbers. For summoned creatures, use NPC type and assign a player as controller.
              </p>
            )}
          </div>

          {/* The character a Player token stands for */}
          {tokenType === TokenType.PLAYER && (
            <div className="mb-u12">
              {characters.length > 0 ? (
                <>
                  <label htmlFor="token-manager-character" className="text-xs text-stone-gray font-medium block mb-u4">
                    Character
                  </label>
                  <Select
                    id="token-manager-character"
                    value={characterId}
                    onChange={(e) => pickCharacter(e.target.value)}
                    className="text-sm"
                  >
                    <option value="">No character</option>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({ownerName(c.userId)})
                      </option>
                    ))}
                  </Select>
                </>
              ) : (
                <p className="text-xs text-stone-gray">
                  No characters are in this campaign yet. A player brings one from their Characters page.
                </p>
              )}
            </div>
          )}

          {/* Asset picker grid */}
          <div className="mb-u12">
            {/* Hidden file input for inline upload */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="flex items-center justify-between gap-u8 mb-u8">
              <p className="text-xs text-stone-gray">Token image (optional)</p>
              <IconButton
                icon={isUploading ? Loader2 : Upload}
                label={isUploading ? 'Uploading…' : 'Upload'}
                showLabel
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                title="Upload a new token image"
                className={isUploading ? '[&>svg]:animate-spin' : undefined}
              />
            </div>
            {uploadError && (
              <p className="text-xs text-danger-ink mb-u8">{uploadError}</p>
            )}
            <input
              type="search"
              value={pictureSearch}
              onChange={(e) => setPictureSearch(e.target.value)}
              aria-label="Search token pictures"
              placeholder="Search by name or tag"
              className="input-cozy w-full text-sm mb-u8"
            />
            <AssetGrid
              type={AssetType.TOKEN}
              search={pictureSearch}
              prepend={uploadedPictures}
              onLoadError={() => setError('Failed to load token assets')}
              emptyMessage="No token pictures yet. Upload one above, or add some in the Asset Library."
              selectedId={selectedAsset?.id ?? null}
              onSelect={(asset) => (asset ? handleSelectAsset(asset) : setSelectedAsset(null))}
              columns={4}
              // Two whole rows and the top of a third, so it reads as a list that scrolls.
              maxHeightClass="max-h-56"
              leadingItem={
                <button
                  type="button"
                  onClick={() => setSelectedAsset(null)}
                  title="Use colored-letter placeholder"
                  className={assetTileClass(!selectedAsset)}
                >
                  {/* A circle the size of the token pictures' (shown whole, 4 px in from the tile), with its name in it. */}
                  <span className="absolute inset-1 flex items-center justify-center rounded-full border-[3px] border-ink-muted/40 bg-ink-muted/15 text-sm font-medium text-ink-secondary">None</span>
                  {!selectedAsset && (
                    <span className={ASSET_TILE_PICKED}>
                      <Check className={`size-4 ${ASSET_TILE_CHECK}`} />
                    </span>
                  )}
                </button>
              }
            />
          </div>

          {/* Token Name */}
          <div className="mb-u12">
            <label className="text-xs text-stone-gray font-medium block mb-u4">
              Token Name
            </label>
            <input
              type="text"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="e.g. Goblin, Party Wizard…"
              className="input-cozy w-full text-sm"
            />
          </div>

          {/* Display Mode Selector — all token types */}
          <div className="mb-u12">
            <label className="text-xs text-stone-gray font-medium block mb-u4">
              Display Mode
            </label>
            <div className="flex gap-u8">
              {([
                { mode: 'pog' as TokenDisplayMode,      label: 'Pog',      desc: 'Circular with border' },
                { mode: 'top-down' as TokenDisplayMode,  label: 'Top-Down', desc: 'Circular, no border' },
                { mode: 'full-art' as TokenDisplayMode,  label: 'Full Art', desc: 'Rectangular with alpha' },
              ] as const).map(({ mode, label, desc }) => (
                <button
                  key={mode}
                  onClick={() => setDisplayMode(mode)}
                  title={desc}
                  className={`touch-target flex-1 py-1.5 text-xs rounded-cozy border transition-all ${
                    displayMode === mode
                      ? 'border-moss-green bg-moss-green/10 text-brand-ink font-semibold'
                      : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-stone-gray mt-u4">
              {displayMode === 'pog' && 'Classic round token with a colored disposition ring.'}
              {displayMode === 'top-down' && 'Circular crop, ideal for overhead/bird\u2019s-eye art.'}
              {displayMode === 'full-art' && 'Shows full image including transparency — great for standees and monsters.'}
            </p>
          </div>

          {/* NPC-specific fields */}
          {tokenType === TokenType.NPC && (
            <>
              {/* Disposition */}
              <div className="mb-u12">
                <label className="text-xs text-stone-gray font-medium block mb-u4">
                  Disposition
                </label>
                <div className="flex gap-u8">
                  {([
                    { d: TokenDisposition.FRIENDLY, label: 'Friendly', color: 'teal' },
                    { d: TokenDisposition.NEUTRAL,  label: 'Neutral',  color: 'amber' },
                    { d: TokenDisposition.HOSTILE,  label: 'Hostile',  color: 'red' },
                  ] as const).map(({ d, label, color }) => (
                    <button
                      key={d}
                      onClick={() => { setDisposition(d); setShowHpBar(showHpBarByDefault(d)); }}
                      className={`touch-target flex-1 py-1.5 text-xs rounded-cozy border transition-all ${
                        disposition === d
                          ? color === 'teal'  ? DISPOSITION_PICKED.friendly
                          : color === 'amber' ? DISPOSITION_PICKED.neutral
                          :                    DISPOSITION_PICKED.hostile
                          : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* HP Max */}
              <div className="mb-u12">
                <label className="text-xs text-stone-gray font-medium block mb-u4">
                  HP Max <span className="font-normal">(0 = no HP bar)</span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={hpMax}
                  onChange={(e) => setHpMax(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="input-cozy input-cozy-number w-full text-sm"
                />
                {hpMax > 0 && (
                  <ChoiceSegments
                    className="mt-u8"
                    label="Show HP bar to players"
                    value={showHpBar ? 'on' : 'off'}
                    onChange={(v) => setShowHpBar(v === 'on')}
                    options={[['off', 'Off'], ['on', 'On']]}
                  />
                )}
              </div>

              {/* Initiative */}
              <div className="mb-u12">
                <label className="text-xs text-stone-gray font-medium block mb-u4">
                  Initiative <span className="font-normal">(optional)</span>
                </label>
                <input
                  type="number"
                  value={initiative}
                  onChange={(e) => setInitiative(e.target.value)}
                  placeholder="e.g. 14"
                  className="input-cozy input-cozy-number w-full text-sm"
                />
              </div>

              {/* GM Notes */}
              <div className="mb-u12">
                <label className="text-xs text-stone-gray font-medium block mb-u4">
                  GM Notes <span className="font-normal">(not shown to players)</span>
                </label>
                <textarea
                  value={tokenNotes}
                  onChange={(e) => setTokenNotes(e.target.value)}
                  placeholder="Guard post, key holder…"
                  rows={2}
                  className="input-cozy w-full text-sm resize-none"
                />
              </div>
            </>
          )}

          {/* Hidden on placement — NPCs and objects, the tokens that are secrets */}
          {gmTokenControls(tokenType).placeHidden && (
            <div className="mb-u12">
              <ChoiceSegments
                label="Hidden from players on placement"
                value={placeHidden ? 'on' : 'off'}
                onChange={(v) => setPlaceHidden(v === 'on')}
                options={[['off', 'Off'], ['on', 'On']]}
                describedBy="token-place-hidden-help"
              />
              <p id="token-place-hidden-help" className="text-xs text-stone-gray mt-u4">
                Reveal later by right-clicking it — useful for a monster waiting in a room, a secret door, a trapped chest.
              </p>
            </div>
          )}

          {/* Object-specific fields */}
          {tokenType === TokenType.OBJECT && (
            <>
              {/* GM Notes */}
              <div className="mb-u12">
                <label className="text-xs text-stone-gray font-medium block mb-u4">
                  GM Notes <span className="font-normal">(not shown to players)</span>
                </label>
                <textarea
                  value={tokenNotes}
                  onChange={(e) => setTokenNotes(e.target.value)}
                  placeholder="Locked with iron key…"
                  rows={2}
                  className="input-cozy w-full text-sm resize-none"
                />
              </div>
            </>
          )}

          {/* Size */}
          <div className="mb-u12">
            <label className="text-xs text-stone-gray font-medium block mb-u4">
              Size (grid cells)
            </label>
            <div className="flex gap-u8">
              {SIZE_OPTIONS.map((opt) => {
                const isSelected = tokenSize.width === opt.value.width;
                return (
                  <button
                    key={opt.label}
                    onClick={() => setTokenSize(opt.value)}
                    className={`touch-target flex-1 py-1.5 text-center text-xs rounded-cozy border transition-all ${
                      isSelected
                        ? 'border-moss-green bg-moss-green/10 text-brand-ink font-semibold'
                        : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
                    }`}
                  >
                    <span className="block">{opt.label}</span>
                    <span className="block text-xs">{opt.sublabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Layer (not shown for Object — always placed on material plane) */}
          {tokenType !== TokenType.OBJECT && (
            <div className="mb-u12">
              <label className="text-xs text-stone-gray font-medium block mb-u4">
                Place on Layer
              </label>
              <div className="flex gap-u8">
                <button
                  onClick={() => setTokenLayer(TokenLayer.TOKEN)}
                  className={`touch-target flex-1 py-1.5 text-xs rounded-cozy border transition-all ${
                    tokenLayer === TokenLayer.TOKEN
                      ? 'border-moss-green bg-moss-green/10 text-brand-ink font-semibold'
                      : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
                  }`}
                >
                  Material Plane
                </button>
                <button
                  onClick={() => setTokenLayer(TokenLayer.SPIRIT)}
                  className={`touch-target flex-1 py-1.5 text-xs rounded-cozy border transition-all ${
                    tokenLayer === TokenLayer.SPIRIT
                      ? 'border-spirit-purple bg-spirit-purple/10 text-spirit-ink font-semibold'
                      : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
                  }`}
                >
                  Spirit Realm
                </button>
              </div>
            </div>
          )}

          {/* Darkvision (NPC and Player only; objects do not see) */}
          {tokenType !== TokenType.OBJECT && (
            <TokenVisionField value={sightRadius} onChange={setSightRadius} feetPerSquare={feetPerSquare} sheetFeet={pickedDarkvision} />
          )}

          {/* A carried torch or lantern; an object can carry one too (a brazier on a cart) */}
          <TokenLightField value={light} onChange={setLight} />

          {/* Assign to player (NPC and Player only) */}
          {tokenType !== TokenType.OBJECT && players.length > 0 && (
            <div className="mb-u12">
              <label htmlFor="token-manager-controller" className="text-xs text-stone-gray font-medium block mb-u4">
                Controlled by
              </label>
              <Select
                id="token-manager-controller"
                value={assignTo}
                onChange={(e) => setAssignTo(e.target.value)}
                className="text-sm"
              >
                <option value="none">Nobody (GM controls)</option>
                {players.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.user?.displayName ?? m.userId}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {!viewedMap && (
            <p className="text-xs text-warning-ink mb-u8">
              No map is currently loaded — load a map first.
            </p>
          )}

          <Button
            onClick={handleAddToken}
            disabled={!canAdd}
            loading={isAdding}
            icon={Plus}
            className="w-full"
          >
            {isAdding ? 'Placing…' : 'Place on Map'}
          </Button>
          <p className="text-xs text-stone-gray mt-u8 text-center">
            Token is placed at the map center — drag it into position afterwards.
          </p>
        </section>

        {/* ── Section 2: Tokens on This Map ── */}
        <section>
          <SectionHeader title="Tokens on Map" count={tokens.length > 0 ? tokens.length : undefined} className="mb-u8" />

          {!viewedMap ? (
            <p className="text-sm text-stone-gray italic">No map loaded.</p>
          ) : tokens.length === 0 ? (
            <p className="text-sm text-stone-gray italic">
              No tokens on this map yet. Add one above.
            </p>
          ) : (
            <ul className="space-y-u8">
              {tokens.map((token) => {
                const isSpirit = token.layer === TokenLayer.SPIRIT;
                const controller = tokenControllerStanding(token.controlledBy, campaign?.memberships);
                const isTogglingVis = togglingVisibilityId === token.id;
                const isTogglingLyr = togglingLayerId === token.id;
                const isDeleting = deletingId === token.id;
                const isShowingMapPicker = movingTokenId === token.id;
                const obscureTitle = token.obscured ? 'Reveal identity' : 'Obscure identity';
                const visibleTitle = token.visible ? 'Hide from players' : 'Show to players';
                const layerTitle = isSpirit ? 'Return to Material Plane' : 'Send to Spirit Realm';

                return (
                  <li key={token.id} className="glass-panel p-u12">
                    {/* Five actions leave a name no room beside a 36-px picture, so they sit at the row's foot (ListRow's footer). */}
                    <ListRow
                      as="div"
                      // ListRow's meta line is one pill high on a touch screen; four pills wrap to two
                      // in a 320-px panel, so here it grows with them (! as cn does not merge classes).
                      className="pointer-coarse:grid-rows-[minmax(2.25rem,auto)_auto_auto]!"
                      thumbnail={token.imageUrl ? (
                        <img
                          src={token.imageUrl}
                          alt={token.name}
                          className="w-9 h-9 rounded-full object-cover shrink-0 border border-moss-green/20"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-stone-gray/10 flex items-center justify-center shrink-0">
                          <Swords className="w-4 h-4 text-stone-gray" />
                        </div>
                      )}
                      title={<span className="font-medium text-charcoal">{token.name}</span>}
                      meta={
                        <span className="flex flex-wrap items-center gap-u4">
                          <span
                            className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                              isSpirit
                                ? 'bg-spirit-purple/15 text-spirit-ink'
                                : 'bg-moss-green/10 text-brand-ink'
                            }`}
                          >
                            {isSpirit ? 'Spirit' : 'Material'}
                          </span>
                          {!token.visible && (
                            <span className="text-xs px-1.5 py-0.5 rounded-sm font-medium bg-stone-gray/10 text-stone-gray">
                              Hidden
                            </span>
                          )}
                          {/* Said here, as the icon's colour said it before it was an IconButton. */}
                          {token.obscured && (
                            <span className="text-xs px-1.5 py-0.5 rounded-sm font-medium bg-moss-green/10 text-brand-ink">
                              Obscured
                            </span>
                          )}
                          {controller.kind === 'player' && (
                            <span className="text-xs px-1.5 py-0.5 rounded-sm font-medium bg-warm-amber/10 text-accent-ink">
                              {controller.name}
                            </span>
                          )}
                          {controller.kind === 'not a player' && (
                            <span
                              className="text-xs px-1.5 py-0.5 rounded-sm font-medium bg-stone-gray/10 text-stone-gray"
                              title="No longer a player in this campaign, so they cannot move this token. Choose who controls it in Edit Token."
                            >
                              {controller.name ?? 'Former member'}, not a player
                            </span>
                          )}
                        </span>
                      }
                      footer={
                        // As wide as its buttons, left-aligned under the name: a row that does not claim the line.
                        <div className="flex w-fit items-center gap-u8">
                          {/* Obscure / reveal identity */}
                          <IconButton
                            icon={HelpCircle}
                            label={obscureTitle}
                            title={obscureTitle}
                            onClick={() => handleToggleObscured(token)}
                            disabled={isTogglingVis}
                          />

                          {/* Visibility toggle */}
                          <IconButton
                            icon={isTogglingVis ? Loader2 : token.visible ? Eye : EyeOff}
                            label={visibleTitle}
                            title={visibleTitle}
                            onClick={() => handleToggleVisibility(token)}
                            disabled={isTogglingVis}
                            className={isTogglingVis ? '[&>svg]:animate-spin' : undefined}
                          />

                          {/* Spirit layer toggle. An object keeps to the material
                             plane, as on the map's right-click menu; one already
                             on the spirit layer is offered only the way back. */}
                          {(gmTokenControls(token.type).crossPlanes || isSpirit) && (
                            <IconButton
                              icon={isTogglingLyr ? Loader2 : Ghost}
                              label={layerTitle}
                              title={layerTitle}
                              onClick={() => handleToggleLayer(token)}
                              disabled={isTogglingLyr}
                              className={isTogglingLyr ? '[&>svg]:animate-spin' : undefined}
                            />
                          )}

                          {/* Move to another map */}
                          {otherMaps.length > 0 && (
                            <IconButton
                              icon={MapIcon}
                              label="Move to another map"
                              title="Move to another map"
                              aria-expanded={isShowingMapPicker}
                              onClick={() => setMovingTokenId(isShowingMapPicker ? null : token.id)}
                              className={isShowingMapPicker ? 'bg-warm-amber/15' : undefined}
                            />
                          )}

                          {/* Delete */}
                          <IconButton
                            icon={isDeleting ? Loader2 : Trash2}
                            tone="danger"
                            label={`Remove ${token.name} from map`}
                            title="Remove from map"
                            onClick={() => setTokenToRemove(token)}
                            disabled={isDeleting}
                            className={isDeleting ? '[&>svg]:animate-spin' : undefined}
                          />
                        </div>
                      }
                    />

                    {/* Inline map picker for Move to Map */}
                    {isShowingMapPicker && (
                      <div className="mt-u8 pt-u8 border-t border-moss-green/10">
                        <p className="text-xs text-stone-gray mb-u4">
                          Move to which map?
                        </p>
                        {isMovingTokenMap ? (
                          <div className="flex items-center gap-u8 text-stone-gray text-xs py-u4">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Moving token…
                          </div>
                        ) : (
                          <div className="space-y-u4">
                            {otherMaps.map((m) => (
                              <button
                                key={m.id}
                                onClick={() => handleMoveToMap(token, m.id)}
                                className="touch-target w-full text-left px-u8 py-1.5 text-xs text-charcoal hover:bg-moss-green/10 rounded-sm flex items-center gap-u4 transition-colors"
                              >
                                <ChevronRight className="w-3 h-3 text-stone-gray" />
                                {m.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </SlideOver>
    <RemoveTokenDialog
      token={tokenToRemove}
      onConfirm={() => tokenToRemove && handleDelete(tokenToRemove)}
      onCancel={() => setTokenToRemove(null)}
    />
    </>
  );
}

/** The panel's header, as the tab panels': its heading names the slide-over, and its X folds it as theirs does. */
function TokenManagerHeader({ onClose }: { onClose: () => void }) {
  return (
    <PanelHeader
      title="Token Manager"
      titleId={useSlideOverTitleId()}
      actions={
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close"
          // 40 px drawn, as PanelHeader expects (its icon 16 px from the edge); a finger gets 44 (touch-hit).
          // A compact layout's sheet (finger-controls) draws it 44 px: 2 px further out keeps the icon there.
          className="touch-hit in-[.finger-controls]:-mr-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      }
    />
  );
}
