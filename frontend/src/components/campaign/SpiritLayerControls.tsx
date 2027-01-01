// ============================================
// SpiritLayerControls
// The DM tools card's Spirit tab (GM): this screen's view,
// the campaign's veil and atmosphere, the scene's spirit tokens
// Spirit Layer Implementation
// ============================================

import { useState, useEffect, useCallback, useRef } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useTokenListIgnoringMovement } from '@/stores/gameStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import campaignService from '@/services/campaign.service';
import type { Token } from '@/types';
import { Binary, CardSelect, ColourGrid, GroupHeading, Seg } from './map/cardParts';
import { parseSpiritStyle } from '@/utils/styleAllowlists';
import { apiErrorMessage } from '@/utils/errors';
import { BlockHeader, BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import CombatantPicture, { tokenPictureEntry } from './CombatantPicture';

// ============================================
// Spirit Layer Style Options
// ============================================

const SPIRIT_STYLES = [
  {
    id: 'wispy',
    label: 'Wispy',
    description: 'Drifting mist — default ethereal look',
    previewColor: 'rgba(180, 210, 230, 0.5)',
    overlayClass: 'spirit-overlay-wispy',
  },
  {
    id: 'ethereal',
    label: 'Ethereal',
    description: 'Shimmering silver-teal glow',
    previewColor: 'rgba(100, 220, 200, 0.5)',
    overlayClass: 'spirit-overlay-ethereal',
  },
  {
    id: 'shadow',
    label: 'Shadow',
    description: 'Dark and ominous — spirit of death',
    previewColor: 'rgba(30, 10, 60, 0.6)',
    overlayClass: 'spirit-overlay-shadow',
  },
  {
    id: 'dream',
    label: 'Dream',
    description: 'Shifting violet — fey or psychic realm',
    previewColor: 'rgba(140, 80, 220, 0.5)',
    overlayClass: 'spirit-overlay-dream',
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Your own hue for a unique realm',
    previewColor: '',
    overlayClass: 'spirit-overlay-custom',
  },
] as const;

type SpiritStyleId = (typeof SPIRIT_STYLES)[number]['id'];

/** How long the veil switch waits for the server's answer before it can be pressed again. */
const VEIL_WAIT_MS = 5000;

/** Effect animation types available for the Custom style */
type CustomEffectId = 'wispy' | 'ethereal' | 'shadow' | 'dream';

const CUSTOM_EFFECTS: { id: CustomEffectId; label: string; description: string }[] = [
  { id: 'wispy',    label: 'Particles', description: 'Rising motes' },
  { id: 'ethereal', label: 'Shimmer',   description: 'Bright sweep' },
  { id: 'shadow',   label: 'Shadow',    description: 'Dark fog'     },
  { id: 'dream',    label: 'Rainbow',   description: 'Color shift' },
];


// ============================================
// Helpers
// ============================================

/**
 * Parse style string.
 * Named style:  "wispy" | "ethereal" | "shadow" | "dream"
 * Custom style: "custom:#hexcolor" (legacy) or "custom:#hexcolor:effectId"
 */
function parseStyle(raw: string): { styleId: SpiritStyleId; customColor: string; customEffect: CustomEffectId } {
  // The same parser the map renders with, so the editor and the overlay can
  // never disagree about what a stored style means.
  const { effect, customColor } = parseSpiritStyle(raw);
  if (customColor) return { styleId: 'custom', customColor, customEffect: effect };
  return { styleId: effect, customColor: '#9370DB', customEffect: 'wispy' };
}

function encodeStyle(styleId: SpiritStyleId, customColor: string, customEffect: CustomEffectId = 'wispy'): string {
  return styleId === 'custom' ? `custom:${customColor}:${customEffect}` : styleId;
}

// ============================================
// Component
// ============================================

interface SpiritLayerControlsProps {
  /** Spirit tokens drawn on this screen (the GM's own view). */
  spiritTokensShown: boolean;
  onSpiritTokensShownChange: (shown: boolean) => void;
}

/** The Spirit tab's body. */
export default function SpiritLayerControls({ spiritTokensShown, onSpiritTokensShownChange }: SpiritLayerControlsProps) {
  const { campaign, viewedMap, updateCampaignSpiritLayer, gmViewBothPlanes, setGmViewBothPlanes } = useCampaign();
  // Lists spirit tokens by name — no need to re-render on token movement.
  const tokens = useTokenListIgnoringMovement();
  const { socket } = useWebSocket();

  // Derived state from campaign
  const enabled = campaign?.spiritLayerEnabled ?? false;
  const { styleId: initialStyleId, customColor: initialColor, customEffect: initialEffect } = parseStyle(
    campaign?.spiritLayerStyle ?? 'wispy'
  );

  // Local UI state
  const [selectedStyle, setSelectedStyle] = useState<SpiritStyleId>(initialStyleId);
  const [customColor, setCustomColor] = useState(initialColor);
  const [customEffect, setCustomEffect] = useState<CustomEffectId>(initialEffect);
  const [isTogglingLayer, setIsTogglingLayer] = useState(false);
  const [tokenTogglingIds, setTokenTogglingIds] = useState<Set<string>>(new Set());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync style state when campaign changes (including real-time WS updates)
  useEffect(() => {
    if (!campaign) return;
    const { styleId, customColor: color, customEffect: effect } = parseStyle(campaign.spiritLayerStyle);
    setSelectedStyle(styleId);
    setCustomColor(color);
    setCustomEffect(effect);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the saved style; a refetched campaign with the same style keeps the choice being made
  }, [campaign?.spiritLayerStyle]);

  // Spirit layer tokens from current map
  const spiritTokens: Token[] = tokens.filter((t) => t.layer === 'spirit');

  // ============================================
  // Spirit Layer Toggle
  // ============================================

  // Opening or closing the veil is the server's to do. The page changes when
  // its broadcast arrives (spirit_layer.toggled, sent to every member, this
  // one included), and a refusal comes back as a message; marking it open
  // here first left the page saying so after a refusal. The switch waits
  // meanwhile, for a few seconds at most.
  const handleToggleLayer = useCallback(() => {
    if (!socket || !campaign) return;
    setErrorMsg(null);
    setIsTogglingLayer(true);
    socket.emitSpiritLayerToggle({ visible: !enabled });
  }, [socket, campaign, enabled]);

  useEffect(() => {
    setIsTogglingLayer(false);
  }, [enabled]);

  useEffect(() => {
    if (!isTogglingLayer) return;
    const timer = setTimeout(() => setIsTogglingLayer(false), VEIL_WAIT_MS);
    return () => clearTimeout(timer);
  }, [isTogglingLayer]);

  // ============================================
  // Style Selector
  // ============================================

  // The veil as the page holds it now, for a save that answers after the
  // server has opened or closed it: the answer must not put back the veil
  // as it was when the save began.
  const enabledNow = useRef(enabled);
  useEffect(() => {
    enabledNow.current = enabled;
  }, [enabled]);

  // A style is saved, then announced to the table. The picker shows the
  // choice meanwhile and goes back to the stored style when the save is
  // refused, saying why.
  const saveStyle = async (encoded: string, failure: string) => {
    if (!campaign) return;
    setErrorMsg(null);
    try {
      await campaignService.updateCampaign(campaign.id, { spiritLayerStyle: encoded });
      updateCampaignSpiritLayer(enabledNow.current, encoded);
      socket?.emitSpiritLayerStyleChange(encoded);
    } catch (err) {
      const stored = parseStyle(campaign.spiritLayerStyle ?? 'wispy');
      setSelectedStyle(stored.styleId);
      setCustomColor(stored.customColor);
      setCustomEffect(stored.customEffect);
      setErrorMsg(apiErrorMessage(err) || failure);
    }
  };

  const handleStyleSelect = (styleId: SpiritStyleId) => {
    setSelectedStyle(styleId);
    void saveStyle(encodeStyle(styleId, customColor, customEffect), 'Failed to save style.');
  };

  // The picker reports every move: shown at once, saved once it rests.
  const colourSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (colourSave.current) clearTimeout(colourSave.current); }, []);
  const handleCustomColorChange = (color: string) => {
    setCustomColor(color);
    if (colourSave.current) clearTimeout(colourSave.current);
    colourSave.current = setTimeout(() => { void saveStyle(encodeStyle('custom', color, customEffect), 'Could not save the color.'); }, 400);
  };

  const handleCustomEffectChange = (effect: CustomEffectId) => {
    setCustomEffect(effect);
    void saveStyle(encodeStyle('custom', customColor, effect), 'Failed to save effect.');
  };

  // ============================================
  // Per-Token Visibility Toggle
  // ============================================

  const handleTokenVisibilityToggle = useCallback(
    async (token: Token) => {
      if (!socket || !viewedMap) return;
      setTokenTogglingIds((prev) => new Set(prev).add(token.id));
      setErrorMsg(null);

      try {
        socket.emitSpiritLayerTokenToggle(viewedMap.id, token.id, !token.visible);
      } catch {
        setErrorMsg('Failed to toggle token visibility.');
      } finally {
        setTokenTogglingIds((prev) => {
          const next = new Set(prev);
          next.delete(token.id);
          return next;
        });
      }
    },
    [socket, viewedMap]
  );

  // ============================================
  // Render
  // ============================================

  const style = SPIRIT_STYLES.find((st) => st.id === selectedStyle) ?? SPIRIT_STYLES[0];

  return (
    <>
      {errorMsg && <p role="alert" className="m-0 rounded-xl border border-danger/20 bg-danger/10 px-3 py-2 text-sm text-danger-ink">{errorMsg}</p>}

      <GroupHeading>Only on your screen</GroupHeading>
      <Binary label="Planes" off="Active" on="Both" choices value={gmViewBothPlanes} onChange={setGmViewBothPlanes} />
      <BlockRows>
        <BlockRow label="Spirit tokens" hint={spiritTokensShown ? 'Shown on your screen.' : 'Hidden on your screen.'}>
          <OnOff label="Spirit tokens" checked={spiritTokensShown} onChange={onSpiritTokensShownChange} />
        </BlockRow>
      </BlockRows>

      <GroupHeading>For everyone in this campaign</GroupHeading>
      <BlockRows>
        <BlockRow label="Spirit layer" hint="A second map layer for ghosts and other planes. While it is open, players may cross into it.">
          {/* The server opens or closes the veil; the switch waits for its answer. */}
          <OnOff label="Spirit layer" checked={enabled} disabled={isTogglingLayer} onChange={handleToggleLayer} />
        </BlockRow>
        <CardSelect label="Atmosphere" title={`${style.description}.`} value={selectedStyle} onChange={(v) => handleStyleSelect(v as SpiritStyleId)}>
          {SPIRIT_STYLES.map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
        </CardSelect>
      </BlockRows>
      {selectedStyle === 'custom' && (<>
        <ColourGrid label="Hue" swatches={[]} value={customColor} onChange={handleCustomColorChange} />
        <Seg
          label="Effect"
          options={CUSTOM_EFFECTS.map((eff) => ({ value: eff.id, label: eff.label }))}
          value={customEffect}
          onChange={(v) => v && handleCustomEffectChange(v)}
          columns={2}
        />
      </>)}

      <BlockHeader as="div" tone="sub" count={spiritTokens.length || undefined}>On the spirit layer</BlockHeader>
      {!viewedMap ? (
        <Hint>No scene is loaded.</Hint>
      ) : spiritTokens.length === 0 ? (
        <Hint>No tokens are on the spirit layer of this scene.</Hint>
      ) : (
        <BlockRows>
          {spiritTokens.map((token) => (
            <Row
              key={token.id}
              lead={<CombatantPicture entry={tokenPictureEntry(token)} token={token} down={false} slot decorative />}
              title={token.name}
              line={token.visible ? 'Players on the layer see it.' : 'Only you see it.'}
              trailing={<OnOff label={token.name} checked={token.visible} disabled={tokenTogglingIds.has(token.id)} onChange={() => void handleTokenVisibilityToggle(token)} />}
            />
          ))}
        </BlockRows>
      )}
      <Hint>Send a token here from its menu: More, then Spirit layer.</Hint>
    </>
  );
}
