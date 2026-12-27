// ============================================
// Player Preview selection — whose eyes the GM's canvas is drawn through.
//
// A preview used to mean one player. A table that projects a single screen
// and moves every token itself has no player accounts to preview as, so the
// choice is now a player, one token, or every player-type token (the party),
// or Follow my selection, which looks through whichever token the GM has
// selected and is resolved to that token before anything else reads it.
// Pure: the predicate this produces is what MapCanvas feeds everywhere it
// already asks "is this token the viewer's".
// ============================================

import type { Campaign, CampaignMembership, Token, CampaignMap } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { controlsToken } from '@/utils/tokenOwnership';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { tokenCentre } from '@/utils/tokenCentre';
import { viewportFrame, type ViewportGrid } from './layers/types';
import { tokenSentTo, hiddenByInvisibility, isAllyToken } from '@/utils/tokenMask';
import type { Side } from '@/utils/rules/effects/aura';
import { collectModifiers, hpMaxBonus } from '@/utils/rules/effects/evaluate';
import type { EffectView } from '@/types/effects';

/** The plane a previewed viewer is on: what they are sent, and see through. */
export type PreviewPlane = 'material' | 'spirit';

/**
 * Whether a token is on the previewed viewer's plane and so can be shown or
 * supply sight at all. The GM's token list holds every token; a player is
 * sent only visible tokens on their own plane (the server's
 * filterTokensByRole), so a preview must not look through any other. Without
 * this a hidden player token still lit its surroundings on the projector.
 */
function onViewersPlane(t: Token, plane: PreviewPlane): boolean {
  return t.visible && t.layer === (plane === 'spirit' ? TokenLayer.SPIRIT : TokenLayer.TOKEN);
}

/**
 * Which plane the previewed viewer is on, by the server's rule
 * (getSpiritVisibility): the spirit plane for everyone while the GM has it
 * open to all, else for a player who controls a visible token on the spirit
 * layer. One token: its own plane. The party is several people, so it
 * crosses only while the plane is open to all.
 */
export function previewPlane(
  selection: ResolvedPreviewSelection | null,
  tokens: ReadonlyArray<Token>,
  spiritLayerEnabled: boolean
): PreviewPlane {
  if (!selection) return 'material';
  if (spiritLayerEnabled) return 'spirit';
  const crossedOver = (t: Token) => t.visible && t.layer === TokenLayer.SPIRIT;
  switch (selection.kind) {
    case 'player':
      return tokens.some((t) => crossedOver(t) && controlsToken(t, selection.userId, 'PLAYER')) ? 'spirit' : 'material';
    case 'token':
      return tokens.some((t) => t.id === selection.tokenId && crossedOver(t)) ? 'spirit' : 'material';
    case 'party':
      return 'material';
  }
}

/** Whose eyes a preview looks through: a player, one token, or the party. */
export type ResolvedPreviewSelection =
  | { kind: 'player'; userId: string }
  | { kind: 'token'; tokenId: string }
  | { kind: 'party' };

/**
 * What the picker holds: one of those, or Follow my selection, which
 * `resolvePreviewSelection` turns into the selected token before anything
 * else reads it.
 */
export type PreviewSelection = ResolvedPreviewSelection | { kind: 'selected' };

/** An id no token has: Follow my selection with nothing to follow looks through no token. */
const FOLLOWING_NOBODY = '';

/**
 * The viewer a preview looks through. Follow my selection is the selected
 * token, or with none the one `followedTokenId` names, the last followed; with
 * neither it is a token that matches nothing, a viewer with no tokens of its
 * own, which on a lit map sees nothing. Never null for a selection that is
 * not null: a preview that resolved to nothing would draw the GM's own view,
 * every hidden token and the whole fog, onto a projector.
 */
export function resolvePreviewSelection(
  selection: PreviewSelection | null,
  followedTokenId: string | null
): ResolvedPreviewSelection | null {
  if (!selection) return null;
  if (selection.kind !== 'selected') return selection;
  return { kind: 'token', tokenId: followedTokenId ?? FOLLOWING_NOBODY };
}

/** One entry in the preview picker. */
export interface PreviewOption {
  group: 'players' | 'tokens';
  value: string;
  label: string;
}

const PARTY = 'party';
const FOLLOW = 'selected';

/** The <select> value for a selection. */
export function encodePreviewSelection(selection: PreviewSelection): string {
  switch (selection.kind) {
    case 'player': return `player:${selection.userId}`;
    case 'token': return `token:${selection.tokenId}`;
    case 'party': return PARTY;
    case 'selected': return FOLLOW;
  }
}

/** The selection a <select> value names, or null for anything else. */
export function decodePreviewSelection(value: string): PreviewSelection | null {
  if (value === PARTY) return { kind: 'party' };
  if (value === FOLLOW) return { kind: 'selected' };
  const sep = value.indexOf(':');
  if (sep <= 0) return null;
  const kind = value.slice(0, sep);
  const id = value.slice(sep + 1);
  if (!id) return null;
  if (kind === 'player') return { kind, userId: id };
  if (kind === 'token') return { kind, tokenId: id };
  return null;
}

/**
 * Which tokens supply the previewed view.
 *
 * A player: the tokens they control, the same rule as a real player's own
 * view and the server's. One token: that token only. The party: every
 * player-type token on the party's side (`sides`), whoever controls it, which is
 * the union an in-person table wants on the projector.
 */
export function previewOwnFor(selection: ResolvedPreviewSelection | null, plane: PreviewPlane, sides?: ReadonlyMap<string, Side>): (t: Token) => boolean {
  if (!selection) return () => false;
  const chosen = ownByKind(selection, sides);
  return (t) => onViewersPlane(t, plane) && chosen(t);
}

/**
 * Which tokens the previewed viewer is sent whole. A player: the tokens they
 * control, as the server decides it. One token: itself. The party: none,
 * since the screen is shared by several people and the server sends no one
 * of them another's token unmasked. Sight and control differ only for the
 * party, but they are two questions, and the party is where conflating them
 * put a disguised character's name and art on the projector.
 */
export function previewControlsFor(selection: ResolvedPreviewSelection | null): (t: Token) => boolean {
  if (!selection || selection.kind === 'party') return () => false;
  return ownByKind(selection);
}

/**
 * Which obscured tokens the previewed viewer is sent unmasked because the GM
 * revealed them to that player (`revealedTo`). Only a player preview: a
 * token or the party is nobody the server reveals anything to.
 */
export function previewRevealsFor(selection: ResolvedPreviewSelection | null): (t: Token) => boolean {
  if (selection?.kind !== 'player') return () => false;
  const { userId } = selection;
  return (t) => t.revealedTo?.includes(userId) === true;
}

function ownByKind(selection: ResolvedPreviewSelection, sides?: ReadonlyMap<string, Side>): (t: Token) => boolean {
  switch (selection.kind) {
    case 'player': {
      // The previewed member is a player: previewOptions lists only those.
      const { userId } = selection;
      return (t) => controlsToken(t, userId, 'PLAYER');
    }
    case 'token': {
      const { tokenId } = selection;
      return (t) => t.id === tokenId;
    }
    case 'party':
      return (t) => t.type === TokenType.PLAYER && isAllyToken(t, sides);
  }
}

/**
 * The tokens a preview draws and lets the pointer find: the viewer's own,
 * plus whatever the visibility rule says the viewer can see, never one that
 * is hidden or off the viewer's plane. `canSee` is null when the map has no
 * dynamic lighting, in which case every such token shows. One function, so
 * the hover panel can never name a token the canvas does not draw.
 */
export function tokensShownInPreview(
  tokens: ReadonlyArray<Token>,
  viewerOwn: (t: Token) => boolean,
  canSee: ((cx: number, cy: number, invisible?: boolean) => boolean) | null,
  viewport: ViewportGrid,
  plane: PreviewPlane,
  sides?: ReadonlyMap<string, Side>
): Token[] {
  return tokens.filter((t) => {
    if (!onViewersPlane(t, plane)) return false;
    if (viewerOwn(t) || !canSee) return true;
    const centre = tokenCentre(t, viewportFrame(viewport));
    return canSee(centre.x, centre.y, hiddenByInvisibility(t, sides));
  });
}

/**
 * The tokens a preview draws and names, exactly as the server would send the
 * previewed viewer: what `tokensShownInPreview` keeps, each passed through
 * the same per-recipient rule the server applies before sending (hit points
 * only with the bar on or for the viewer's own, no darkvision for others, an
 * obscured token the viewer does not control masked). The hover card and the
 * downed fade read the result, so they show what the player is sent and not
 * what the GM holds.
 */
export function previewTokens(
  tokens: ReadonlyArray<Token>,
  viewerOwn: (t: Token) => boolean,
  viewerControls: (t: Token) => boolean,
  canSee: ((cx: number, cy: number, invisible?: boolean) => boolean) | null,
  viewport: ViewportGrid,
  plane: PreviewPlane,
  viewerRevealed: (t: Token) => boolean = () => false,
  sheets: PreviewSheets | null = null
): Token[] {
  const shown = tokensShownInPreview(tokens, viewerOwn, canSee, viewport, plane, sheets?.sides);
  // A rider names its mount only where the mount is shown too, as the server sends it.
  const shownIds = new Set(shown.map((t) => t.id));
  const named = previewSheetNamed(sheets, shown, viewerControls);
  return shown.map((t) => {
    const own = viewerControls(t);
    const sheet = !!t.characterId && named(t.characterId);
    // A hidden name goes without the link to its sheet, so the hit points the viewer is shown go with the token (backend spirit-layer.ts tokenForRecipient).
    const hp = !own && sheet !== 'owner' && t.nameHidden === true && t.characterId && (sheet || t.showHpBar === true) ? sheets?.hp?.[t.characterId] : undefined;
    return tokenSentTo(hp ? { ...t, hp, showHpBar: true } : t, own, !!t.mountedOn && shownIds.has(t.mountedOn), viewerRevealed(t), sheet, sheets?.sides);
  });
}

/** What the preview knows of the campaign's sheets: whose each is, the members' roles, and the previewed player, if one is. */
export interface PreviewSheets {
  characters: ReadonlyArray<{ id: string; userId: string; npc?: boolean }>;
  memberships: ReadonlyArray<Pick<CampaignMembership, 'userId' | 'role'>>;
  /** The previewed player; none for a token or the party. */
  viewerUserId: string | null;
  /** The hit points of the sheets, by character id. */
  hp?: Record<string, CharacterHpInfo>;
  /** The tokens' sides (utils/tokenSides.ts). */
  sides?: ReadonlyMap<string, Side>;
}

/**
 * Which sheets a token may name to the previewed viewer (its `characterId`), as
 * the server's rule has it (services/sheetHp.ts sheetIdsSentTo): a player
 * character's, the previewed player's own, and one a shown token is bound to
 * that they control or whose bar is on, unless its name or its identity is kept; `'owner'` for the previewed player's own. A sheet not among the campaign's names
 * itself to nobody. The DM's campaign payload says of each whether it is an
 * NPC's; without that a player character is one a PLAYER member owns.
 */
export function previewSheetNamed(
  sheets: PreviewSheets | null,
  shown: ReadonlyArray<Token>,
  viewerControls: (t: Token) => boolean
): (characterId: string) => boolean | 'owner' {
  if (!sheets) return () => false;
  const players = new Set(sheets.memberships.filter((m) => m.role === 'PLAYER').map((m) => m.userId));
  const viaToken = new Set(shown.filter((t) => t.characterId && (viewerControls(t) || (t.showHpBar === true && !t.nameHidden && !t.obscured))).map((t) => t.characterId as string));
  const owners = new Map(sheets.characters.map((c) => [c.id, c.userId]));
  const marks = new Map(sheets.characters.map((c) => [c.id, c.npc]));
  return (characterId) => {
    const owner = owners.get(characterId);
    if (owner === undefined) return false;
    if (owner === sheets.viewerUserId) return 'owner';
    const npc = marks.get(characterId);
    return (npc === undefined ? players.has(owner) : !npc) || viaToken.has(characterId);
  };
}

/**
 * The sheets' hit points as the previewed viewer is sent them, from the GM's
 * own: without what an effect hidden from the players gives the maximum, and
 * current ones no higher (backend services/sheetHp.ts hitPointsSent). Whose
 * hit points they see at all is the token's `characterId` (previewSheetNamed).
 *
 * shortcut: a hidden effect's share counts by itself, so beside an exhaustion
 * that halves the maximum it is off by half; have the server send the preview
 * its numbers if that matters.
 */
export function previewHp(cache: Record<string, CharacterHpInfo>, effects: readonly EffectView[]): Record<string, CharacterHpInfo> {
  const out = { ...cache };
  for (const id of new Set(effects.flatMap((e) => (e.hidden && !e.pending && e.targetCharacterId ? [e.targetCharacterId] : [])))) {
    const hp = cache[id];
    if (!hp) continue;
    const hidden = effects.filter((e) => e.hidden && !e.pending && e.targetCharacterId === id).map((e) => e.effect);
    const bonus = hpMaxBonus({}, collectModifiers({ applied: hidden }));
    const max = Math.max(1, hp.max - bonus);
    out[id] = { ...hp, max, current: bonus > 0 ? Math.min(hp.current, max) : hp.current };
  }
  return out;
}

/**
 * Whose explored memory the preview shows.
 *
 * Memory belongs to a person, so a player preview shows theirs and a token
 * preview shows its controller's: previewing one character is the in-person
 * table's way of asking what that character knows, and the ground they have
 * already walked is part of the answer. A token nobody controls has no
 * memory to show. The party is several people at once, whose memories laid
 * over each other would describe nobody, so it shows none.
 */
export function previewMemoryUser(
  selection: ResolvedPreviewSelection | null,
  tokens: ReadonlyArray<Token>,
  memberships: ReadonlyArray<Pick<CampaignMembership, 'userId' | 'role'>>
): string | null {
  if (!selection) return null;
  switch (selection.kind) {
    case 'player':
      return selection.userId;
    case 'token': {
      // Only a player of the campaign has memory to show or write: a token
      // still names whoever controlled it after they leave or stop playing,
      // and the server refuses to write memory for someone not in it.
      const controller = tokens.find((t) => t.id === selection.tokenId)?.controlledBy ?? null;
      return controller && memberships.some((m) => m.userId === controller && m.role === 'PLAYER') ? controller : null;
    }
    case 'party':
      return null;
  }
}

/**
 * The picker's entries: players first, then the tokens a preview may look
 * through (visible, on either plane, a spirit one named as such) with
 * player-type tokens ahead of the rest, each group by name, and the party
 * entry whenever there is a player-type token to make one of.
 */
export function previewOptions(
  memberships: ReadonlyArray<Pick<CampaignMembership, 'userId' | 'role' | 'user'>>,
  tokens: ReadonlyArray<Token>
): PreviewOption[] {
  const players: PreviewOption[] = memberships
    .filter((m) => (m.role as string) === 'PLAYER')
    .map((m) => ({ group: 'players', value: `player:${m.userId}`, label: m.user?.displayName ?? 'Player' }));

  const seeing = tokens.filter((t) => onViewersPlane(t, 'material') || onViewersPlane(t, 'spirit'));
  const byName = (a: Token, b: Token) => a.name.localeCompare(b.name);
  const pcs = seeing.filter((t) => t.type === TokenType.PLAYER).sort(byName);
  const others = seeing.filter((t) => t.type !== TokenType.PLAYER).sort(byName);

  const tokenEntries: PreviewOption[] = [];
  if (pcs.length > 0) tokenEntries.push({ group: 'tokens', value: PARTY, label: 'All player tokens' });
  for (const t of [...pcs, ...others]) {
    const label = t.layer === TokenLayer.SPIRIT ? `${t.name} (spirit)` : t.name;
    tokenEntries.push({ group: 'tokens', value: `token:${t.id}`, label });
  }
  return [...players, ...tokenEntries];
}

/**
 * The selection to keep: the current one while the picker still offers it,
 * else the default. A token that left the map (a switch, a deletion) would
 * otherwise leave a preview with no viewer and a picker showing a value it
 * does not hold. Follow my selection is always offered, so it is kept.
 */
export function reconcilePreviewSelection(
  selection: PreviewSelection | null,
  memberships: ReadonlyArray<Pick<CampaignMembership, 'userId' | 'role' | 'user'>>,
  tokens: ReadonlyArray<Token>
): PreviewSelection | null {
  if (!selection) return null;
  if (selection.kind === 'selected') return selection;
  const value = encodePreviewSelection(selection);
  if (previewOptions(memberships, tokens).some((o) => o.value === value)) return selection;
  return defaultPreviewSelection(memberships, tokens);
}

/**
 * What the preview starts on: the first player if there is one, else the
 * party, else the first token, else nothing to preview.
 */
export function defaultPreviewSelection(
  memberships: ReadonlyArray<Pick<CampaignMembership, 'userId' | 'role' | 'user'>>,
  tokens: ReadonlyArray<Token>
): PreviewSelection | null {
  const first = previewOptions(memberships, tokens)[0];
  return first ? decodePreviewSelection(first.value) : null;
}

/**
 * What `,` and `.` step through while the preview follows the selection:
 * whatever the preview draws, and every visible party token on the plane it
 * is on, wherever that token stands. Stepping by what the followed token
 * sees alone left a split party out of reach, and found nothing at all on a
 * lit map before a first selection. A hidden token is never among them, nor
 * a creature the current view does not draw.
 */
export function followStepTokens(
  tokens: ReadonlyArray<Token>,
  drawn: ReadonlyArray<Token>,
  plane: PreviewPlane
): Token[] {
  const drawnIds = new Set(drawn.map((t) => t.id));
  const party = tokens.filter((t) => t.type === TokenType.PLAYER && onViewersPlane(t, plane) && !drawnIds.has(t.id));
  return [...drawn, ...party];
}

/** Whether the GM is offered the Spirit Layer's tools: by the campaign's switch, while players see the layer, or while the open map has a spirit layer picture or a token on it. */
export function spiritToolsOffered(campaign: Pick<Campaign, 'spiritLayerTool' | 'spiritLayerEnabled'> | null | undefined, tokens: readonly Pick<Token, 'layer'>[], map: Partial<Pick<CampaignMap, 'spiritLayerUrl'>> | null | undefined): boolean {
  return !!(campaign?.spiritLayerTool || campaign?.spiritLayerEnabled) || !!map?.spiritLayerUrl || tokens.some((t) => t.layer === TokenLayer.SPIRIT);
}
