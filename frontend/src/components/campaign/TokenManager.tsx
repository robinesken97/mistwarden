// ============================================
// TokenManager
// GM slide-over panel for adding and managing tokens on the current map
// ============================================

import { cn } from '@/utils/cn';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { DISPOSITION_PICKED, DISPOSITION_WORDS } from '@/utils/tokenColours';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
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
  Heart,
  Zap,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGameStore, useTokenListIgnoringMovement } from '@/stores/gameStore';
import api from '@/services/api';
import type { Asset, CreateTokenRequest, Token, TokenDisplayMode } from '@/types';
import { AssetType, AssetScope, TokenLayer, TokenType, TokenDisposition } from '@/types';
import { gmTokenControls } from '@/utils/gmTokenMenu';
import { apiErrorMessage } from '@/utils/errors';
import Button from '@/components/ui/Button';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import { LibraryScroll } from './LibraryScroll';
import { IconButton, Select } from '@/components/ui';
import AssetGrid from '@/components/assets/AssetGrid';
import { ASSET_TILE_CHECK, ASSET_TILE_PICKED, assetTileClass } from '@/components/assets/assetTile';
import TokenVisionField, { squaresForFeet, useSheetDarkvisionFeet } from './TokenVisionField';
import TokenLightField from './TokenLightField';
import type { CarriedLight } from '@/types/walls';
import RemoveTokenDialog from './RemoveTokenDialog';
import { setTokenFlag, showHpBarByDefault } from '@/utils/tokenFlags';
import { tokenControllerStanding } from '@/utils/tokenCopy';
import { assetNameFrom } from '@/utils/assetName';
import FramedPicture from '@/components/assets/FramedPicture';
import LibraryRow, { useLibraryColumns } from './LibraryRow';
import { TokenSymbolAvatar } from './TokenSymbol';
import { TOKEN_PLANES, tokenLine } from '@/utils/libraryRowContent';
import { OnOff, SettingsRow, FieldLabel } from '@/components/ui/SettingsBlocks';
import { Block, BlockHeader } from '@/components/ui/Block';
import Modal from '@/components/ui/Modal';
import { RowGroup } from '@/components/ui/Row';
import { LIBRARY_ICONS } from './libraryIcons';

// ============================================
// Constants
// ============================================

/** New token: as the Item Library's New item. */
const PANEL_ACTION = 'touch-target flex min-h-10 pointer-coarse:min-h-11 w-full items-center justify-center gap-1 rounded-ui border border-moss-green/20 px-2 text-xs text-brand-ink hover:bg-moss-green/10 transition-colors';
/** Tokens have no source of their own: each is the campaign's, so no pill. */
const TOKEN_SOURCE = { label: 'Campaign', own: true };

const SIZE_OPTIONS = [
  { label: 'Tiny',   note: '½×½ grid square', value: { width: 0.5, height: 0.5 } },
  { label: 'Medium', note: '1×1 grid square, Small or Medium', value: { width: 1, height: 1 } },
  { label: 'Large',  note: '2×2 grid squares', value: { width: 2, height: 2 } },
  { label: 'Huge',   note: '3×3 grid squares', value: { width: 3, height: 3 } },
];

// ============================================
// Props
// ============================================

interface TokenManagerProps {
  isOpen: boolean;
  /** The "Add token" window alone, for the Scenes panel's Tokens tab; closing it calls onClose. */
  addOnly?: boolean;
  onClose: () => void;
}

// ============================================
// Component
// ============================================

export default function TokenManager({ isOpen, onClose, addOnly }: TokenManagerProps) {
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
  // The form for a new token, behind its button so the list stands at the top.
  const [showAdd, setShowAdd] = useState(false);
  const [openTokenId, setOpenTokenId] = useState<string | null>(null);
  const rowsRef = useLibraryColumns<HTMLUListElement>({ line2: [TOKEN_PLANES] });
  const closeAdd = useCallback(() => { setShowAdd(false); if (addOnly) onClose(); }, [addOnly, onClose]);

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
      setUploadError(apiErrorMessage(err) || 'Upload failed — check file type and size.');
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
      closeAdd();
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to add token to map.');
    } finally {
      setIsAdding(false);
    }
  }, [campaign, viewedMap, selectedAsset, pickedCharacter, tokenName, tokenSize, tokenLayer, assignTo, tokenType, displayMode, disposition, hpMax, tokenNotes, showHpBar, initiative, sightRadius, light, placeHidden, closeAdd]);

  // ============================================
  // Token List Actions
  // ============================================

  const handleToggleVisibility = async (token: Token) => {
    if (!campaign || !viewedMap) return;
    setTogglingVisibilityId(token.id);
    try {
      await setTokenFlag(campaign.id, viewedMap.id, token, 'visible', !token.visible);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to toggle token visibility.');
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
      setError(apiErrorMessage(err) || 'Failed to toggle token identity.');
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
      setError(apiErrorMessage(err) || 'Failed to move token between layers.');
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
      setError(apiErrorMessage(err) || 'Failed to move token to map.');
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
      setError(apiErrorMessage(err) || 'Failed to remove token from map.');
    } finally {
      setDeletingId(null);
    }
  };

  // ============================================
  // Render
  // ============================================

  const addDialog = (showAdd || addOnly) && (
    <Modal mid
      open={isOpen}
      onClose={closeAdd}
      size="sm"
      title="Add token"
      icon={Plus}
      subtitle={viewedMap?.name}
      footer={(
        <>
          <Button variant="soft" onClick={closeAdd}>Cancel</Button>
          <Button onClick={handleAddToken} disabled={!canAdd} loading={isAdding}>Create</Button>
        </>
      )}
    >
      {error && <p role="alert" className="mb-u16 text-sm text-danger-ink">{error}</p>}
      <RowGroup as="div" title="Basics">
          {/* Token Type Selector */}
          <div className="mb-u24">
            <ChoiceSegments
              label="Token type"
              value={tokenType}
              options={[[TokenType.PLAYER, 'Player'], [TokenType.NPC, 'NPC'], [TokenType.OBJECT, 'Object']]}
              onChange={(type) => { setTokenType(type); setPlaceHidden(type === TokenType.OBJECT); }}
            />
            {tokenType === TokenType.PLAYER && (
              <p className="text-xs text-stone-gray mt-u4">
                A player token stands for a character: the token opens its sheet and rolls with its numbers. For summoned creatures, use NPC type and assign a player as controller.
              </p>
            )}
          </div>

          {/* The character a Player token stands for */}
          {tokenType === TokenType.PLAYER && (
            <Block className="mb-u24">
              {characters.length > 0 ? (
                <>
                  <FieldLabel htmlFor="token-manager-character">Character</FieldLabel>
                  <Select
                    id="token-manager-character"
                    value={characterId}
                    onChange={(e) => pickCharacter(e.target.value)}
                    className={SELECT_BOX}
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
            </Block>
          )}

          {/* Asset picker grid */}
          <div className="mb-u24">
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
                label={isUploading ? 'Uploading.' : 'Upload'}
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
              className="input-field w-full text-sm mb-u8"
            />
            <AssetGrid
              type={AssetType.TOKEN}
              search={pictureSearch}
              prepend={uploadedPictures}
              onLoadError={() => setError('Failed to load token assets.')}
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
          <Block className="mb-u24">
            <FieldLabel>Token name</FieldLabel>
            <input
              type="text"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="e.g. Goblin, Party Wizard"
              className={cn(FIELD_BOX, 'w-full')}
            />
          </Block>

          {/* Display Mode Selector — all token types */}
          <div className="mb-u24">
            <ChoiceSegments
              label="Display mode"
              value={displayMode}
              options={[['pog', 'Pog'], ['top-down', 'Top-down'], ['full-art', 'Full art']]}
              onChange={setDisplayMode}
            />
            <p className="text-xs text-stone-gray mt-u4">
              {displayMode === 'pog' && 'Classic round token with a colored disposition ring.'}
              {displayMode === 'top-down' && 'Circular crop, ideal for overhead/bird\u2019s-eye art.'}
              {displayMode === 'full-art' && 'Shows full image including transparency — great for standees and monsters.'}
            </p>
          </div>
      </RowGroup>

      {tokenType === TokenType.NPC && (
        <RowGroup as="div" title="In a fight">

          {/* NPC-specific fields */}
          {tokenType === TokenType.NPC && (
            <>
              {/* Disposition */}
              <div className="mb-u24">
                <ChoiceSegments
                  label="Disposition"
                  value={disposition}
                  options={[[TokenDisposition.FRIENDLY, 'Friendly'], [TokenDisposition.NEUTRAL, DISPOSITION_WORDS.neutral], [TokenDisposition.HOSTILE, 'Hostile']]}
                  onChange={(d) => { setDisposition(d); setShowHpBar(showHpBarByDefault(d)); }}
                  chosenClass={DISPOSITION_PICKED}
                />
              </div>

              {/* HP and initiative, side by side */}
              <Block className="mb-u24">
                <div className="field-row grid grid-cols-2 items-end gap-x-2">
                  <label className="flex flex-col gap-3">
                    <span className="field-label text-sm"><Heart className="size-3.5 shrink-0" aria-hidden="true" /><span>Max HP</span></span>
                    <input type="number" min={0} aria-label="Max HP" value={hpMax} onChange={(e) => setHpMax(Math.max(0, parseInt(e.target.value, 10) || 0))} className={NUMBER_BOX} />
                  </label>
                  <label className="flex flex-col gap-3">
                    <span className="field-label text-sm"><Zap className="size-3.5 shrink-0" aria-hidden="true" /><span>Initiative <span className="font-normal text-ink-muted">(optional)</span></span></span>
                    <input type="number" aria-label="Initiative" value={initiative} onChange={(e) => setInitiative(e.target.value)} className={NUMBER_BOX} />
                  </label>
                </div>
                <p className="mt-3 text-center text-sm text-ink-muted">Max HP 0 means no HP bar.</p>
                {hpMax > 0 && (
                  <SettingsRow bare className="mt-u8" label="Show HP bar to players" hint="The bar under the token, for everyone.">
                    <OnOff label="Show HP bar to players" checked={showHpBar} onChange={setShowHpBar} />
                  </SettingsRow>
                )}
              </Block>

              {/* GM Notes */}
              <Block className="mb-u24">
                <FieldLabel>DM notes <span className="font-normal text-ink-muted">(not shown to players)</span></FieldLabel>
                <textarea
                  value={tokenNotes}
                  onChange={(e) => setTokenNotes(e.target.value)}
                  placeholder="Guard post, key holder"
                  rows={2}
                  className={AREA_BOX}
                />
              </Block>
            </>
          )}
        </RowGroup>
      )}

      <RowGroup as="div" title="On the map">
          {/* Size */}
          <div className="mb-u24">
            {/* The segments say the size, the line under them its squares (a segment holds one line). */}
            <ChoiceSegments
              label="Size"
              value={String(tokenSize.width)}
              options={SIZE_OPTIONS.map((opt) => [String(opt.value.width), opt.label] as const)}
              onChange={(w) => setTokenSize(SIZE_OPTIONS.find((opt) => String(opt.value.width) === w)!.value)}
              describedBy="token-manager-size-squares"
            />
            <p id="token-manager-size-squares" className="text-xs text-stone-gray mt-u4">
              {SIZE_OPTIONS.find((opt) => opt.value.width === tokenSize.width)?.note ?? `${tokenSize.width}×${tokenSize.height} grid squares`}
            </p>
          </div>

          {/* Layer (not shown for Object — always placed on material plane) */}
          {tokenType !== TokenType.OBJECT && (
            <div className="mb-u24">
              <ChoiceSegments
                label="Place on layer"
                value={tokenLayer}
                options={[[TokenLayer.TOKEN, 'Material Plane'], [TokenLayer.SPIRIT, 'Spirit Realm']]}
                onChange={setTokenLayer}
                chosenClass={{ [TokenLayer.SPIRIT]: 'bg-spirit/20 font-semibold text-spirit-ink ring-1 ring-inset ring-spirit/50 shadow-[0_1px_2px_rgb(0_0_0/0.25)]' }}
              />
            </div>
          )}

          {/* Hidden on placement — NPCs and objects, the tokens that are secrets */}
          {gmTokenControls(tokenType).placeHidden && (
            <div className="mb-u24">
              <SettingsRow bare label="Hidden from players on placement" hint="Reveal later by right-clicking it — useful for a monster waiting in a room, a secret door, a trapped chest." hintId="token-place-hidden-help">
                <OnOff label="Hidden from players on placement" checked={placeHidden} onChange={setPlaceHidden} describedBy="token-place-hidden-help" />
              </SettingsRow>
            </div>
          )}

          {/* Object-specific fields */}
          {tokenType === TokenType.OBJECT && (
            <>
              {/* GM Notes */}
              <Block className="mb-u24">
                <FieldLabel>DM notes <span className="font-normal text-ink-muted">(not shown to players)</span></FieldLabel>
                <textarea
                  value={tokenNotes}
                  onChange={(e) => setTokenNotes(e.target.value)}
                  placeholder="Locked with iron key"
                  rows={2}
                  className={AREA_BOX}
                />
              </Block>
            </>
          )}

          {/* Darkvision (NPC and Player only; objects do not see) */}
          {tokenType !== TokenType.OBJECT && (
            <div className="mb-u24"><TokenVisionField value={sightRadius} onChange={setSightRadius} feetPerSquare={feetPerSquare} sheetFeet={pickedDarkvision} /></div>
          )}

          {/* A carried torch or lantern; an object can carry one too (a brazier on a cart) */}
          <TokenLightField value={light} onChange={setLight} />

          {/* Assign to player (NPC and Player only) */}
          {tokenType !== TokenType.OBJECT && players.length > 0 && (
            <Block className="mb-u24">
              <FieldLabel htmlFor="token-manager-controller">Controlled by</FieldLabel>
              <Select
                id="token-manager-controller"
                value={assignTo}
                onChange={(e) => setAssignTo(e.target.value)}
                className={SELECT_BOX}
              >
                <option value="none">Nobody (DM controls)</option>
                {players.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.user?.displayName ?? m.userId}
                  </option>
                ))}
              </Select>
            </Block>
          )}

        {!viewedMap && <p className="mb-u8 text-sm text-warning-ink">No map is currently loaded — load a map first.</p>}
        <p className="text-sm leading-5 text-ink-muted">The token is placed in the middle of the map. Drag it into position afterwards.</p>
      </RowGroup>
    </Modal>
  );

  if (addOnly) return <>{addDialog}</>;

  return (
    <>
    {addDialog}
    <SlideOver
      open={isOpen}
      onClose={onClose}
      className="max-w-sm bg-paper-white shadow-2xl flex h-full flex-col overflow-hidden"
    >
      <SlideOverHeader icon={LIBRARY_ICONS.tokens} title="Token Manager" />

      {/* Body; its scroll padding keeps a focused field's ring in view at the edges. */}
      <LibraryScroll className="scroll-py-u8 p-u16 space-y-u24">
        {/* Error */}
        {error && !showAdd && (
          <div className="px-u16 py-u12 bg-danger/10 border border-danger/20 text-danger-ink text-sm rounded-ui">
            {error}
          </div>
        )}

        <button type="button" className={PANEL_ACTION} aria-haspopup="dialog" onClick={() => setShowAdd(true)}>
          <Plus className="w-3 h-3" aria-hidden="true" /> New token
        </button>

        {/* ── Section 2: Tokens on This Map ── */}
        <section>
          <BlockHeader tone="sub" count={tokens.length > 0 ? tokens.length : undefined}>Tokens on Map</BlockHeader>

          {!viewedMap ? (
            <p className="text-sm text-stone-gray">No map loaded.</p>
          ) : tokens.length === 0 ? (
            <p className="text-sm text-stone-gray">
              No tokens on this map yet. Add one with New token.
            </p>
          ) : (
            <ul ref={rowsRef} className="-mx-u16">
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
                const open = openTokenId === token.id;

                return (
                  <LibraryRow
                    key={token.id}
                    name={token.name}
                    source={TOKEN_SOURCE}
                    line={tokenLine(isSpirit, controller, token.visible)}
                    expanded={open}
                    onToggle={() => setOpenTokenId(open ? null : token.id)}
                    symbol={token.imageUrl ? (
                      <FramedPicture
                        src={token.imageUrl}
                        alt={token.name}
                        className="size-10 rounded-full object-cover shrink-0 border border-moss-green/20"
                      />
                    ) : (
                      <TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} className="size-10" />
                    )}
                  >
                    {open && (
                    <div className="px-u16 pb-u12">
                        <div className="flex flex-wrap items-center gap-u8">
                          {/* Obscure / reveal identity */}
                          {/* Drawn pressed while the toggle is on, as the icon's colour said it before. */}
                          <IconButton
                            icon={HelpCircle}
                            active={token.obscured}
                            label={obscureTitle}
                            title={obscureTitle}
                            onClick={() => handleToggleObscured(token)}
                            disabled={isTogglingVis}
                          />

                          {/* Visibility toggle */}
                          <IconButton
                            icon={isTogglingVis ? Loader2 : token.visible ? Eye : EyeOff}
                            active={!token.visible}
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
                              active={isSpirit}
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
                              active={isShowingMapPicker}
                              onClick={() => setMovingTokenId(isShowingMapPicker ? null : token.id)}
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
                    {/* Inline map picker for Move to Map */}
                    {isShowingMapPicker && (
                      <div className="mt-u8 pt-u8 border-t border-hairline">
                        <p className="text-xs text-stone-gray mb-u4">
                          Move to which map?
                        </p>
                        {isMovingTokenMap ? (
                          <div className="flex items-center gap-u8 text-stone-gray text-xs py-u4">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Moving token.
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
                    </div>
                    )}
                  </LibraryRow>
                );
              })}
            </ul>
          )}
        </section>
      </LibraryScroll>
    </SlideOver>
    <RemoveTokenDialog
      token={tokenToRemove}
      onConfirm={() => tokenToRemove && handleDelete(tokenToRemove)}
      onCancel={() => setTokenToRemove(null)}
    />
    </>
  );
}
