// ============================================
// TokenRoster
// GM-only compact list of tokens on the current map
// Grouped by type (Player / NPC / Object)
// Actions: Edit (NPC/Object), Duplicate, Remove
// ============================================

import { HP_HUES, hpTier, hueColour, tokenKind, type TokenKind } from '@/utils/tokenColours';
import { TokenSymbolAvatar } from './TokenSymbol';
import { useState, useCallback, Fragment } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Trash2,
  Edit2,
  Eye,
  EyeOff,
  Ghost,
  HelpCircle,
  Loader2,
  LogOut,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore, useTokenListIgnoringMovement } from '@/stores/gameStore';
import api from '@/services/api';
import { setTokenFlag } from '@/utils/tokenFlags';
import type { CampaignMap, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { tokenCopyRequest, clampTokenPosition, copyController, tokenControllerStanding } from '@/utils/tokenCopy';
import { gmTokenControls } from '@/utils/gmTokenMenu';
import { conditionState } from '@/utils/tokenStates';
import { matchesSearch } from '@/utils/folders';
import { apiErrorMessage } from '@/utils/errors';
import RemoveTokenDialog from './RemoveTokenDialog';
import FramedPicture from '@/components/assets/FramedPicture';
import ScenesMenu from './ScenesMenu';
import SceneThumb from './SceneThumb';
import { FolderHead, NONE, RowMore, useRowMenu, type RowMenuAt } from './panelList';
import type { MenuItem } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import StateIcon from '@/components/ui/StateIcon';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { LIBRARY_ICONS } from './libraryIcons';

// ============================================
// Props
// ============================================

interface TokenRosterProps {
  onEditToken?: (token: Token) => void;
  /** As the Scenes panel's Tokens tab: no collapsible head of its own, and a word where nothing is listed. */
  bare?: boolean;
  /** The names shown; every group stands open while something is searched. */
  query?: string;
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
      <span className="[text-box:trim-both_cap_alphabetic]">{token.hp.current} / {token.hp.max}</span>
    </span>
  );
}

/** A symbol before a word of the second line. */
const marked = (symbol: React.ReactNode, word: string) => (
  <span className="flex items-center gap-1.5">{symbol}<span className="[text-box:trim-both_cap_alphabetic]">{word}</span></span>
);

// ============================================
// Sub-component: Token Row
// ============================================

interface TokenRowProps {
  token: Token;
  campaignId: string;
  mapId: string;
  onEditToken?: (token: Token) => void;
  menu: RowMenuAt | null;
  onMenu: ReturnType<typeof useRowMenu>['toggleMenu'];
  onMenuClose: () => void;
}

function TokenRow({ token, campaignId, mapId, onEditToken, menu, onMenu, onMenuClose }: TokenRowProps) {
  const { campaign, viewedMap } = useCampaign();
  const memberships = campaign?.memberships;
  const { showToast } = useToast();
  const [busy, setBusy] = useState<'remove' | 'duplicate' | 'layer' | 'move' | null>(null);
  // Set while the Remove confirmation or the choice of a map is open.
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [moving, setMoving] = useState(false);
  const otherMaps: CampaignMap[] = (campaign?.maps ?? []).filter((m) => m.id !== mapId && !m.isTemplate);
  const spirit = token.layer === TokenLayer.SPIRIT;

  const handleDuplicate = useCallback(async () => {
    if (!viewedMap) return;
    setBusy('duplicate');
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
      showToast(apiErrorMessage(err) || 'Failed to duplicate the token.', 'error');
    } finally {
      setBusy(null);
    }
  }, [token, campaignId, mapId, viewedMap, showToast, memberships]);

  const handleToggleVisible = async () => {
    try {
      await setTokenFlag(campaignId, mapId, token, 'visible', !token.visible);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to change whether players can see the token.', 'error');
    }
  };

  const handleToggleObscured = async () => {
    try {
      await setTokenFlag(campaignId, mapId, token, 'obscured', !token.obscured);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to change whether the token\'s identity is hidden.', 'error');
    }
  };

  const handleToggleLayer = async () => {
    const layer = spirit ? TokenLayer.TOKEN : TokenLayer.SPIRIT;
    setBusy('layer');
    try {
      await api.updateToken(campaignId, mapId, token.id, { layer });
      useGameStore.getState().patchToken(token.id, { layer }, mapId);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to move token between layers.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /** One request: the server moves the token as it is, clamped onto the target map, and tells everyone on this one. */
  const handleMove = async (targetMapId: string) => {
    setMoving(false);
    setBusy('move');
    try {
      await api.moveTokens(campaignId, mapId, [token.id], targetMapId);
      useGameStore.getState().removeToken(token.id, mapId);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to move token to map.', 'error');
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (busy === 'remove') return;
    setConfirmingRemove(false);
    setBusy('remove');
    try {
      await api.deleteToken(campaignId, mapId, token.id);
      useGameStore.getState().removeToken(token.id, mapId);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to remove the token.', 'error');
      setBusy(null);
    }
  };

  const menuItems: MenuItem[] = [
    ...(onEditToken ? [{ kind: 'command' as const, id: 'edit', label: 'Edit token', icon: Edit2, strong: true, run: () => onEditToken(token) }] : []),
    { kind: 'command', id: 'visible', label: token.visible ? 'Hide from players' : 'Show to players', icon: token.visible ? EyeOff : Eye, run: () => void handleToggleVisible() },
    { kind: 'command', id: 'obscured', label: token.obscured ? 'Reveal identity' : 'Obscure identity', icon: HelpCircle, run: () => void handleToggleObscured() },
    // An object keeps to the material plane, as on the map; one already in the Spirit Realm is offered the way back.
    ...(gmTokenControls(token.type).crossPlanes || spirit
      ? [{ kind: 'command' as const, id: 'layer', label: spirit ? 'Return to Material Plane' : 'Send to Spirit Realm', icon: Ghost, run: () => void handleToggleLayer(), busy: { active: busy === 'layer', label: 'Moving…' } }]
      : []),
    { kind: 'command', id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => void handleDuplicate(), busy: { active: busy === 'duplicate', label: 'Duplicating…' } },
    ...(otherMaps.length > 0
      ? [{ kind: 'command' as const, id: 'move', label: 'Move to another map', icon: LogOut, run: () => setMoving(true), busy: { active: busy === 'move', label: 'Moving…' } }]
      : []),
    { kind: 'separator', id: 'sep' },
    { kind: 'command', id: 'remove', label: 'Remove from map', icon: Trash2, tone: 'danger', run: () => setConfirmingRemove(true), busy: { active: busy === 'remove', label: 'Removing…' } },
  ];

  const down = !!token.hp && token.hp.max > 0 && token.hp.current <= 0;
  const controller = tokenControllerStanding(token.controlledBy, memberships);
  // What the row says under the name: hit points, conditions, who cannot see it, its plane, and a player who moves another's token.
  const parts = [
    hpLabel(token),
    token.conditions?.length ? (
      <span aria-label={`Conditions of ${token.name}`} role="group" className="flex flex-wrap items-center gap-x-2 gap-y-3">
        {token.conditions.map((c) => <Fragment key={c}>{marked(<StateIcon name={conditionState(c).icon} size={18} className="-my-1 shrink-0" />, c)}</Fragment>)}
      </span>
    ) : null,
    !token.visible && marked(<EyeOff className="-my-1 size-4.5 shrink-0" aria-hidden="true" />, 'Hidden'),
    token.obscured && marked(<HelpCircle className="-my-1 size-4.5 shrink-0" aria-hidden="true" />, 'Obscured'),
    spirit && marked(<Ghost className="-my-1 size-4.5 shrink-0" aria-hidden="true" />, 'Spirit Realm'),
    getEffectiveType(token) !== TokenType.PLAYER && controller.kind === 'player' && <span>Player: {controller.name}</span>,
  ].filter(Boolean) as React.ReactNode[];
  const dim = !token.visible || down;
  const open = menu?.key === token.id;

  return (
    <>
      <Row
        data-menu={token.id}
        lead={token.imageUrl ? (
          <FramedPicture src={token.imageUrl} alt={token.name} className={cn('size-10 shrink-0 rounded-full border border-ink/20 object-cover', dim && 'opacity-55')} />
        ) : (
          <TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} className={cn('size-10', dim && 'opacity-55')} />
        )}
        title={(
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className={cn(!token.visible && 'text-ink-muted')}>{token.name}</span>
            {down && <span className="text-sm font-semibold text-danger-ink">Down</span>}
          </span>
        )}
        line={parts.length > 0 ? <span className="library-row-parts text-sm">{parts.map((part, i) => <span key={i}>{part}</span>)}</span> : undefined}
        fill={open ? 'before:bg-fill' : 'hover:before:bg-ink/[.06]'}
        trailing={(
          <span className="relative z-10 -my-0.5 -mr-3 flex">
            {busy ? <span className="grid size-11 place-items-center"><Loader2 className="size-5 animate-spin" aria-label="Working" /></span>
              : <RowMore name={token.name} menuKey={token.id} open={open} onPress={onMenu} />}
          </span>
        )}
      />
      {menu && open && (
        <ScenesMenu key={`${menu.rect.left}:${menu.rect.top}`} label={`More for ${token.name}`} sheetTitle={token.name} asPanel items={menuItems} opened={menu} align={menu.align} onClose={onMenuClose} />
      )}
      {moving && (
        <Modal open onClose={() => setMoving(false)} size="sm" title="Move to another map" icon={LogOut} subtitle={token.name} footer={<Button variant="soft" onClick={() => setMoving(false)}>Cancel</Button>}>
          <div className="row-list">
            {otherMaps.map((m) => (
              <Row
                key={m.id}
                as="button"
                onClick={() => void handleMove(m.id)}
                lead={<SceneThumb map={m} className="size-10 rounded-lg" />}
                title={m.name}
                line={<span className="library-row-parts text-sm"><span>{m.width} × {m.height}</span></span>}
                fill="hover:before:bg-ink/[.06]"
              />
            ))}
          </div>
        </Modal>
      )}
      <RemoveTokenDialog
        token={confirmingRemove ? token : null}
        onConfirm={handleDelete}
        onCancel={() => setConfirmingRemove(false)}
      />
    </>
  );
}

/** The roster's groups, in order, as the map's rings colour them; an empty one is not shown. */
const GROUPS: ReadonlyArray<{ kind: TokenKind; label: string; open: boolean }> = [
  { kind: 'player', label: 'Party', open: true },
  { kind: 'friendly', label: 'Friendly', open: true },
  { kind: 'neutral', label: 'Neutral', open: true },
  { kind: 'hostile', label: 'Hostile', open: true },
  { kind: 'object', label: 'Objects', open: false },
];

// ============================================
// Main Component
// ============================================

export default function TokenRoster({ onEditToken, bare, query = '' }: TokenRosterProps) {
  const { campaign, viewedMap } = useCampaign();
  // Movement-ignoring subscription: the roster renders names/flags/HP, not
  // coordinates, so it stays static while tokens are dragged around the map.
  const tokens = useTokenListIgnoringMovement();
  const [isCollapsed, setIsCollapsed] = useState(false);
  // The groups whose fold the GM has turned over.
  const [turned, setTurned] = useState<ReadonlySet<TokenKind>>(new Set());
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu();

  if (!viewedMap || !campaign) return bare ? <p className={NONE}>No map on screen.</p> : null;
  if (tokens.length === 0) return bare ? <p className={NONE}>No tokens on this map yet.</p> : null;

  // Grouped as the map's rings colour them (utils/tokenColours.ts tokenKind), but for a
  // creature with no disposition yet (a grey ring), which stays with the neutral ones, not the folded Objects.
  const groupOf = (t: Token): TokenKind => {
    const type = getEffectiveType(t);
    return type === TokenType.NPC && !t.disposition ? 'neutral' : tokenKind(type, t.disposition);
  };
  const searched = query.trim();
  const shown = searched ? tokens.filter((t) => matchesSearch(t.name, searched)) : tokens;

  const groups = (
    <div {...handlers}>
      {shown.length === 0 && <p className={NONE}>No token is named like that.</p>}
      {GROUPS.map(({ kind, label, open: atFirst }) => {
        const list = shown.filter((t) => groupOf(t) === kind);
        if (list.length === 0) return null;
        const open = !!searched || atFirst !== turned.has(kind);
        return (
          <RowGroup as="div" key={kind}>
            <FolderHead
              title={label}
              count={list.length}
              unit="token"
              open={open}
              menuOpen={false}
              onToggle={() => setTurned((old) => { const next = new Set(old); if (!next.delete(kind)) next.add(kind); return next; })}
            />
            {open && (
              <div className="row-list">
                {list.map((t) => (
                  <TokenRow key={t.id} token={t} campaignId={campaign.id} mapId={viewedMap.id} onEditToken={onEditToken} menu={menu} onMenu={toggleMenu} onMenuClose={() => setMenu(null)} />
                ))}
              </div>
            )}
          </RowGroup>
        );
      })}
    </div>
  );

  if (bare) return groups;

  return (
    <div data-tour="token-roster">
      {/* The head is the title line; its 44 px button overhangs it (hit-44) and adds no height. The clip on this area and on the first group head's cuts the overlap at the middle between the two titles' ink (the nearest head takes the press). */}
      <button
        type="button"
        onClick={() => setIsCollapsed(!isCollapsed)}
        aria-expanded={!isCollapsed}
        className="hit-44 flex w-full items-center justify-between gap-3 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand after:[clip-path:inset(0_0_.25rem_0)]"
      >
        <BlockHeader as="div" icon={LIBRARY_ICONS.tokens} size={16} bold count={tokens.length}>Token roster</BlockHeader>
        {isCollapsed ? <ChevronRight className="-my-1 size-5 shrink-0 text-ink-muted" /> : <ChevronDown className="-my-1 size-5 shrink-0 text-ink-muted" />}
      </button>

      {!isCollapsed && <div className="card-body">{groups}</div>}
    </div>
  );
}
