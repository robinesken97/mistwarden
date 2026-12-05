// ============================================
// TokenRoster
// GM-only compact list of tokens on the current map
// Grouped by type (Player / NPC / Object)
// Actions: Edit (NPC/Object), Duplicate, Remove
// ============================================

import { hpTier, tokenKind, type TokenKind } from '@/utils/tokenColours';
import { TokenSymbolAvatar } from './TokenSymbol';
import { useState, useCallback } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Trash2,
  Edit2,
  Ellipsis,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore, useTokenListIgnoringMovement } from '@/stores/gameStore';
import api from '@/services/api';
import { setTokenFlag } from '@/utils/tokenFlags';
import type { Token } from '@/types';
import { TokenType } from '@/types';
import { tokenCopyRequest, clampTokenPosition, copyController } from '@/utils/tokenCopy';
import { apiErrorMessage } from '@/utils/errors';
import RemoveTokenDialog from './RemoveTokenDialog';
import FramedPicture from '@/components/assets/FramedPicture';
import ScenesMenu from './ScenesMenu';
import type { MenuItem } from '@/components/ui/menu';
import { useCoarsePointer } from '@/hooks/useMediaQuery';

// ============================================
// Props
// ============================================

interface TokenRosterProps {
  onEditToken?: (token: Token) => void;
}

// ============================================
// Helpers
// ============================================

function getEffectiveType(token: Token): TokenType {
  if (token.type) return token.type;
  return token.characterId ? TokenType.PLAYER : TokenType.NPC;
}

function hpLabel(token: Token): string {
  if (!token.hp || token.hp.max === 0) return '';
  const pct = token.hp.current / token.hp.max;
  const color = { full: '🟢', good: '🟡', low: '🟠', critical: '🔴' }[hpTier(pct)];
  return `${color} ${token.hp.current}/${token.hp.max}`;
}

// ============================================
// Sub-component: Token Row
// ============================================

interface TokenRowProps {
  token: Token;
  campaignId: string;
  mapId: string;
  onEditToken?: (token: Token) => void;
}

function TokenRow({ token, campaignId, mapId, onEditToken }: TokenRowProps) {
  const { campaign, viewedMap } = useCampaign();
  const memberships = campaign?.memberships;
  const { showToast } = useToast();
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  // Set while the Remove confirmation is open.
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  // On a touch screen five 44-pixel actions do not fit beside the name: they go into one ⋯ menu.
  const coarse = useCoarsePointer();


  const handleDuplicate = useCallback(async () => {
    if (!viewedMap) return;
    setIsDuplicating(true);
    try {
      // The roster subscribes ignoring movement, so this row's `token` prop
      // can hold a stale position — read the live one at action time.
      const livePosition = useGameStore.getState().tokens[token.id]?.position ?? token.position;
      const position = clampTokenPosition(
        { x: livePosition.x + 1, y: livePosition.y + 1 },
        token.size,
        viewedMap
      );
      const result = await api.addToken(campaignId, mapId, {
        ...tokenCopyRequest(token, position),
        // A copy starts fresh and belongs to nobody's character; see MapCanvas.
        characterId: null,
        controlledBy: copyController(token.controlledBy, memberships),
        hp: token.hp ? { current: token.hp.max, max: token.hp.max, temp: 0 } : null,
        conditions: [],
      });
      useGameStore.getState().addToken(result.token, mapId);
    } catch (err) {
      // A copy is a new token, so an older one whose fields predate validation
      // is refused: say which, so the GM can fix it in Edit Token.
      showToast(apiErrorMessage(err) || 'Failed to duplicate the token', 'error');
    } finally {
      setIsDuplicating(false);
    }
  }, [token, campaignId, mapId, viewedMap, showToast, memberships]);

  const handleToggleVisible = useCallback(async () => {
    try {
      await setTokenFlag(campaignId, mapId, token, 'visible', !token.visible);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to change whether players can see the token', 'error');
    }
  }, [token, campaignId, mapId, showToast]);

  const handleToggleObscured = useCallback(async () => {
    try {
      await setTokenFlag(campaignId, mapId, token, 'obscured', !token.obscured);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to change whether the token\'s identity is hidden', 'error');
    }
  }, [token, campaignId, mapId, showToast]);

  const handleDelete = useCallback(async () => {
    if (isDeleting) return;
    setConfirmingRemove(false);
    setIsDeleting(true);
    try {
      await api.deleteToken(campaignId, mapId, token.id);
      useGameStore.getState().removeToken(token.id, mapId);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to remove the token', 'error');
      setIsDeleting(false);
    }
  }, [token, campaignId, mapId, isDeleting, showToast]);

  const hp = hpLabel(token);

  const menuItems: MenuItem[] = [
    ...(onEditToken ? [{ kind: 'command' as const, id: 'edit', label: 'Edit token', icon: Edit2, strong: true, run: () => onEditToken(token) }] : []),
    { kind: 'command', id: 'visible', label: token.visible ? 'Hide from players' : 'Show to players', icon: token.visible ? EyeOff : Eye, run: () => void handleToggleVisible() },
    { kind: 'command', id: 'obscured', label: token.obscured ? 'Reveal identity' : 'Obscure identity', icon: HelpCircle, run: () => void handleToggleObscured() },
    { kind: 'command', id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => void handleDuplicate(), busy: { active: isDuplicating, label: 'Duplicating…' } },
    { kind: 'separator', id: 'sep' },
    { kind: 'command', id: 'remove', label: 'Remove from map', icon: Trash2, tone: 'danger', run: () => setConfirmingRemove(true), busy: { active: isDeleting, label: 'Removing…' } },
  ];

  return (
    <div className="flex items-center gap-u8 pr-u16 pl-[2.125rem] py-1.5 rounded-ui hover:bg-moss-green/5 group">
      {/* Token image */}
      {token.imageUrl ? (
        <FramedPicture
          src={token.imageUrl}
          alt={token.name}
          className={`w-7 h-7 rounded-full object-cover border border-moss-green/20 shrink-0 ${
            !token.visible ? 'opacity-40' : ''
          }`}
        />
      ) : (
        <TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} className={`w-7 h-7 ${!token.visible ? 'opacity-40' : ''}`} />
      )}

      {/* Name + HP */}
      <div className="flex-1 min-w-0">
        <p title={token.name} className={`text-xs font-medium truncate ${!token.visible ? 'text-stone-gray' : 'text-charcoal'}`}>
          {token.name}
          {!token.visible && <span className="ml-u4 text-xs text-stone-gray">(hidden)</span>}
          {token.obscured && <span className="ml-u4 text-xs text-stone-gray">(obscured)</span>}
        </p>
        {hp && (
          <p className="text-xs text-stone-gray">{hp}</p>
        )}
      </div>

      {coarse ? (
        <ScenesMenu
          label={`Actions for ${token.name}`}
          sheetTitle={token.name}
          title={`Actions for ${token.name}`}
          items={menuItems}
          buttonClassName="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink"
        >
          {isDeleting || isDuplicating ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Ellipsis className="w-5 h-5" aria-hidden="true" />}
        </ScenesMenu>
      ) : (
        <>
      {/* Actions — shown on hover, while one has keyboard focus, and always on a
          screen with no hover (touch), where they would otherwise be tappable
          before they could be seen. */}
      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity shrink-0">
        {/* Edit — every token type */}
        {onEditToken && (
          <button
            onClick={() => onEditToken(token)}
            title="Edit token"
            aria-label={`Edit ${token.name}`}
            className="p-1.5 touch-target inline-flex items-center justify-center rounded-sm hover:bg-moss-green/10 text-brand-ink transition-colors"
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Toggle visibility */}
        <button
          onClick={handleToggleVisible}
          title={token.visible ? 'Hide from players' : 'Show to players'}
          aria-label={token.visible ? `Hide ${token.name} from players` : `Show ${token.name} to players`}
          className="p-1.5 touch-target inline-flex items-center justify-center rounded-sm hover:bg-moss-green/10 text-stone-gray transition-colors"
        >
          {token.visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>

        {/* Obscure / reveal identity */}
        <button
          onClick={handleToggleObscured}
          title={token.obscured ? 'Reveal identity' : 'Obscure identity'}
          aria-label={token.obscured ? `Reveal identity of ${token.name}` : `Obscure identity of ${token.name}`}
          className={`p-1.5 touch-target inline-flex items-center justify-center rounded-sm hover:bg-moss-green/10 transition-colors ${token.obscured ? 'text-brand-ink' : 'text-stone-gray'}`}
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>

        {/* Duplicate */}
        <button
          onClick={handleDuplicate}
          disabled={isDuplicating}
          title="Duplicate token"
          aria-label={`Duplicate ${token.name}`}
          className="p-1.5 touch-target inline-flex items-center justify-center rounded-sm hover:bg-moss-green/10 text-stone-gray transition-colors disabled:opacity-40"
        >
          {isDuplicating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Remove */}
        <button
          onClick={() => setConfirmingRemove(true)}
          disabled={isDeleting}
          title="Remove from map"
          aria-label={`Remove ${token.name} from map`}
          className="p-1.5 touch-target inline-flex items-center justify-center rounded-sm hover:bg-danger/10 text-danger-ink hover:text-danger-ink transition-colors disabled:opacity-40"
        >
          {isDeleting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Trash2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
        </>
      )}

      <RemoveTokenDialog
        token={confirmingRemove ? token : null}
        onConfirm={handleDelete}
        onCancel={() => setConfirmingRemove(false)}
      />
    </div>
  );
}

// ============================================
// Sub-component: Type Group
// ============================================

interface TokenGroupProps {
  label: string;
  kind: TokenKind;
  tokens: Token[];
  campaignId: string;
  mapId: string;
  onEditToken?: (token: Token) => void;
  defaultOpen?: boolean;
}

/** Each group's dot, in its kind's ring colour; its name says the kind too. */
const KIND_DOT: Record<TokenKind, string> = {
  player: 'bg-token-player', friendly: 'bg-token-friendly', neutral: 'bg-token-neutral', hostile: 'bg-token-hostile', object: 'bg-token-object',
};

function TokenGroup({ label, kind, tokens, campaignId, mapId, onEditToken, defaultOpen = true }: TokenGroupProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  if (tokens.length === 0) return null;

  return (
    <div>
      <button
        onClick={() => setIsOpen(!isOpen)}
        // Rounded as the card is, so its focus ring stays inside the card's corners (Objects, the last, sits on them).
        className="touch-target w-full flex items-center gap-1.5 rounded-ui px-u16 py-u4 text-xs font-semibold text-stone-gray tracking-wide hover:text-stone-gray transition-colors"
      >
        {isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        <span className={`size-2.5 shrink-0 rounded-full ${KIND_DOT[kind]}`} aria-hidden="true" />
        {label} ({tokens.length})
      </button>
      {isOpen && (
        <div>
          {tokens.map((t) => (
            <TokenRow
              key={t.id}
              token={t}
              campaignId={campaignId}
              mapId={mapId}
              onEditToken={onEditToken}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** The roster's groups, in order; an empty one is not shown. */
const GROUPS: ReadonlyArray<{ kind: TokenKind; label: string; open: boolean }> = [
  { kind: 'player', label: 'Players', open: true },
  { kind: 'friendly', label: 'Allies', open: true },
  { kind: 'neutral', label: 'NPCs', open: true },
  { kind: 'hostile', label: 'Enemies', open: true },
  { kind: 'object', label: 'Objects', open: false },
];

// ============================================
// Main Component
// ============================================

export default function TokenRoster({ onEditToken }: TokenRosterProps) {
  const { campaign, viewedMap } = useCampaign();
  // Movement-ignoring subscription: the roster renders names/flags/HP, not
  // coordinates, so it stays static while tokens are dragged around the map.
  const tokens = useTokenListIgnoringMovement();
  const [isCollapsed, setIsCollapsed] = useState(false);

  if (!viewedMap || !campaign) return null;

  // Grouped as the map's rings colour them (utils/tokenColours.ts tokenKind), but for a
  // creature with no disposition yet (a grey ring), which stays with the NPCs, not the folded Objects.
  const groupOf = (t: Token): TokenKind => {
    const type = getEffectiveType(t);
    return type === TokenType.NPC && !t.disposition ? 'neutral' : tokenKind(type, t.disposition);
  };
  const ofKind = (kind: TokenKind) => tokens.filter((t) => groupOf(t) === kind);

  if (tokens.length === 0) return null;

  return (
    // Not overflow-hidden, which cut off the focus rings of the full-width buttons: the
    // header rounds its own hover tint to the card's corners instead.
    <div data-tour="token-roster" className="glass-panel">
      {/* Header */}
      <button
        onClick={() => setIsCollapsed(!isCollapsed)}
        className={`touch-target w-full flex items-center justify-between px-u16 py-2.5 hover:bg-moss-green/5 transition-colors ${isCollapsed ? 'rounded-[inherit]' : 'rounded-t-[inherit]'}`}
      >
        <div className="flex items-center gap-u8">
          <span className="text-sm font-semibold text-brand-ink">Token Roster</span>
          <span className="text-xs text-stone-gray">({tokens.length})</span>
        </div>
        {isCollapsed ? (
          <ChevronRight className="w-4 h-4 text-stone-gray" />
        ) : (
          <ChevronDown className="w-4 h-4 text-stone-gray" />
        )}
      </button>

      {/* Token list */}
      {!isCollapsed && (
        <div className="border-t border-moss-green/10 py-1 space-y-0.5">
          {GROUPS.map(({ kind, label, open }) => (
            <TokenGroup
              key={kind}
              label={label}
              kind={kind}
              tokens={ofKind(kind)}
              campaignId={campaign.id}
              mapId={viewedMap.id}
              onEditToken={onEditToken}
              defaultOpen={open}
            />
          ))}
        </div>
      )}
    </div>
  );
}
