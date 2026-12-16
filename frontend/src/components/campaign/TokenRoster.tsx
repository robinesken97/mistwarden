// ============================================
// TokenRoster
// GM-only compact list of tokens on the current map
// Grouped by type (Player / NPC / Object)
// Actions: Edit (NPC/Object), Duplicate, Remove
// ============================================

import { HP_HUES, hpTier, hueColour, tokenKind, type TokenKind } from '@/utils/tokenColours';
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
import { CONDITION_PILL } from './TokenDetailsCard';
import ScenesMenu from './ScenesMenu';
import type { MenuItem } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { StaticLibraryRow } from './LibraryRow';

/** The ⋯ button in a row's 44 px action slot, its 8 px overhang above and below given back: the same as CampaignSettings' members rows have (one shared token is a follow-up). */
const MORE_BUTTON = '-my-2 inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink';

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

/** The hit points with their tier's dot, in the colours of the map's bars; the dot is as tall as the digits, so it does not pull the row's text block down. */
function hpLabel(token: Token): React.ReactNode {
  if (!token.hp || token.hp.max === 0) return null;
  const hue = HP_HUES[hpTier(token.hp.current / token.hp.max)];
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: hueColour(hue) }} />
      <span className="[text-box:trim-both_cap_alphabetic]">{token.hp.current}/{token.hp.max}</span>
    </span>
  );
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
  const conditions = token.conditions ?? [];

  const menuItems: MenuItem[] = [
    ...(onEditToken ? [{ kind: 'command' as const, id: 'edit', label: 'Edit token', icon: Edit2, strong: true, run: () => onEditToken(token) }] : []),
    { kind: 'command', id: 'visible', label: token.visible ? 'Hide from players' : 'Show to players', icon: token.visible ? EyeOff : Eye, run: () => void handleToggleVisible() },
    { kind: 'command', id: 'obscured', label: token.obscured ? 'Reveal identity' : 'Obscure identity', icon: HelpCircle, run: () => void handleToggleObscured() },
    { kind: 'command', id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => void handleDuplicate(), busy: { active: isDuplicating, label: 'Duplicating…' } },
    { kind: 'separator', id: 'sep' },
    { kind: 'command', id: 'remove', label: 'Remove from map', icon: Trash2, tone: 'danger', run: () => setConfirmingRemove(true), busy: { active: isDeleting, label: 'Removing…' } },
  ];

  // What the row says under the name: the hit points, and who cannot see the token (the hide and obscure flags).
  const parts = [hp, !token.visible && 'Hidden', token.obscured && 'Obscured'].filter(Boolean) as React.ReactNode[];

  return (
    <StaticLibraryRow
      symbol={token.imageUrl ? (
        <FramedPicture
          src={token.imageUrl}
          alt={token.name}
          className={cn('size-full rounded-full object-cover border border-ink/20', !token.visible && 'opacity-55')}
        />
      ) : (
        <TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} className={cn('size-full', !token.visible && 'opacity-55')} />
      )}
      name={<span className={cn(!token.visible && 'text-ink-muted')}>{token.name}</span>}
      parts={parts}
      // Written out, as on the selected token's card: the map's two-letter badges are not for learning.
      extra={conditions.length > 0 && (
        <div className="flex min-w-0 flex-wrap gap-1.5" aria-label={`Conditions of ${token.name}`}>
          {conditions.map((condition) => <span key={condition} className={CONDITION_PILL}>{condition}</span>)}
        </div>
      )}
      // Every action in one framed ⋯, as a popover with a mouse and a sheet on a touch screen: five icons
      // beside the name cut it short, and wrapped under it they made a second, sparse row per token.
      slots={[{
        width: 44,
        node: (
          <ScenesMenu
            label={`Actions for ${token.name}`}
            sheetTitle={token.name}
            title={`Actions for ${token.name}`}
            items={menuItems}
            buttonClassName={MORE_BUTTON}
          >
            {isDeleting || isDuplicating ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Ellipsis className="size-5" aria-hidden="true" />}
          </ScenesMenu>
        ),
      }]}
    >
      <RemoveTokenDialog
        token={confirmingRemove ? token : null}
        onConfirm={handleDelete}
        onCancel={() => setConfirmingRemove(false)}
      />
    </StaticLibraryRow>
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
    <RowGroup as="div">
      {/* The group's sub-header, as RowGroup draws its own, but a button: it folds the group. */}
      <BlockHeader as="h3" tone="sub" size={16} count={tokens.length} className={cn(!isOpen && 'mb-0!')}>
        <button type="button" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen} className="hit-44 flex items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand after:[clip-path:inset(.28rem_0_0_0)]">
          {isOpen ? <ChevronDown className="-my-1 size-4 shrink-0 text-ink-muted" /> : <ChevronRight className="-my-1 size-4 shrink-0 text-ink-muted" />}
          <span className={`size-2.5 shrink-0 rounded-full ${KIND_DOT[kind]}`} aria-hidden="true" />
          {label}
        </button>
      </BlockHeader>
      {isOpen && (
        <ul>
          {tokens.map((t) => (
            <TokenRow
              key={t.id}
              token={t}
              campaignId={campaignId}
              mapId={mapId}
              onEditToken={onEditToken}
            />
          ))}
        </ul>
      )}
    </RowGroup>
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
    <div data-tour="token-roster" className="glass-panel p-4">
      {/* The head is the title line; its 44 px button overhangs it (hit-44) and adds no height. The clip on this area and on the first group head's cuts the overlap at the middle between the two titles' ink (the nearest head takes the press). */}
      <button
        type="button"
        onClick={() => setIsCollapsed(!isCollapsed)}
        aria-expanded={!isCollapsed}
        className="hit-44 flex w-full items-center justify-between gap-3 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand after:[clip-path:inset(0_0_.25rem_0)]"
      >
        <BlockHeader as="div" count={tokens.length}>Token roster</BlockHeader>
        {isCollapsed ? <ChevronRight className="-my-1 size-5 shrink-0 text-ink-muted" /> : <ChevronDown className="-my-1 size-5 shrink-0 text-ink-muted" />}
      </button>

      {!isCollapsed && (
        <div className="card-body">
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
