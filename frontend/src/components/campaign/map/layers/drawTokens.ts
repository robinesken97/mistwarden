// ============================================
// Token layer — token images/placeholders, the disposition border,
// turn highlight, the selection ring, HP bars, name plates, the marks of a
// hidden, spirit-layer or pointed-at token, the state badges (map/stateBadges.ts), a selected
// caster's links to its targets, and the drag ghost.
// Pure: no React, no component closures. Ownership checks arrive as a
// predicate; animation progress uses the caller-provided `now`.
// ============================================

import { TOKEN_RING_HUES, dispositionCue, hueColour, tokenKind } from '@/utils/tokenColours';
import type { Token } from '@/types';
import { TokenLayer, TokenType, TokenDisposition } from '@/types';
import { hpInPlay, type CharacterHpInfo } from '@/utils/characterHp';
import { viewportFrame, type TokenAnimation, type Viewport } from './types';
import { tokenCentre, type GridFrame } from '@/utils/tokenCentre';
import type { EffectView } from '@/types/effects';
import { effectOnToken, stateBadges, tokenStates, type StateBadge } from '@/utils/tokenStates';
import { badgeLayout, badgeReach, drawStateBadge, drawTokenMarks, markReach, stateTone, type TokenMark } from '../stateBadges';
import { isTokenDowned, isTokenVisibleTo, visibleTokenHp } from '../tokenHitTest';
import { facing } from '@/utils/tokenRotation';
import { isInvisibleToken } from '@/utils/tokenMask';
import type { TokenIcon } from '@/utils/tokenIcons';
import { fillSymbolDisc, SYMBOL_INK, tokenIcon, tokenLetter } from '../tokenSymbols';
import { mapRgb } from '../themeRgb';
import { wayPoints, waySide } from '@/utils/travelRoute';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import { drawTargetBadge, drawTargetShade, TARGET_DIM_ALPHA, type TargetLook } from './drawTargets';
import { AIM_RING_REACH, drawHpBar, drawNamePlate, NAME_PLATE_HEIGHT, furnitureScale, hpBarHeight, hpFillColour, OVER_TOKEN_GAP, TEMP_HP_PILL, UNDER_FLYING_TOKEN_GAP, UNDER_TOKEN_GAP, PLATE_INK, plateAside, clearest, coveredBy, type Obstacles, type MapBox, type NamePlateMarks, type TokenNameMode } from '../namePlates';
import { framingSourceRect, isDefaultFraming, type Framing } from '@/utils/framing';

/** How much of its opacity a token at zero hit points keeps. */
export const DOWNED_TOKEN_ALPHA = 0.45;

/** The held token's picture is drawn this faded, on its square or carried. */
const HELD_TOKEN_ALPHA = 0.6;

/** Whether the held token is drawn on the square it stands on. */
function heldOnOwnSquare(token: Token, drawnAt: { x: number; y: number } | null): boolean {
  return drawnAt !== null && drawnAt.x === token.position.x && drawnAt.y === token.position.y;
}

/** The party's marker on a travel map is at least so wide on screen. */
const PARTY_MIN = 16;
/** From a place's rim to its name on a travel map: the ring of a route's end (drawTravelTip) runs between. */
const TRAVEL_PLATE_GAP = 8;

export interface TokenDrawState {
  /**
   * A travel map, and the cells of the ways on it. It has a handful of places on many cells: their names stay readable however
   * far the map is zoomed out, on the side away from the way, and the party's marker stands beside the place it has reached (`partyAt`).
   */
  travelWay?: readonly { x: number; y: number }[];
  /** What lies on that way beside the tokens (map units): the marks of the nights. */
  travelMarks?: ReadonlyArray<{ x: number; y: number; r: number }>;
  partyAt?: { x: number; y: number };
  /** Takes the boxes of the name plates, in map units: a tip drawn over the tokens keeps off them. */
  plateBoxes?: MapBox[];
  /** On a travel map, in canvas pixels: the part of it nothing lies over, and the card and rail in it, which the names keep clear of. */
  nameRoom?: { view: MapBox; covered: readonly MapBox[] };
  tokens: readonly Token[];
  tokenImages: ReadonlyMap<string, HTMLImageElement>;
  animatingTokens: ReadonlyMap<string, TokenAnimation>;
  /**
   * Where a token someone else is carrying is drawn (the store's `heldAt`).
   * Only its picture moves; everything else reads `token.position`.
   */
  heldAt: Readonly<Record<string, { x: number; y: number }>>;
  /** Timestamp for tween progress (Date.now() at frame time). */
  now: number;
  /** The token this page holds, drawn faded at `heldDrawnAt` and nowhere else. */
  draggedToken: Token | null;
  /**
   * The square the held token is drawn on (map/tokenHold.ts): under the
   * pointer carrying it, or its own square while none does.
   */
  heldDrawnAt: { x: number; y: number } | null;
  hoverTokenId: string | null;
  /**
   * What the mouse does over a token that is already selected (variants for the dev harness, unset in the app):
   * the default draws the blue outline over the lilac ring; 'unselected-only' draws nothing extra there,
   * 'lighter' lightens the lilac ring instead.
   */
  hoverOnSelected?: 'unselected-only' | 'lighter';
  /**
   * Variant for the dev harness, unset in the app: every HP bar stands at one height above its token, as if each carried
   * the tallest top badge (the upper-right neutral one), instead of clearing only what this token carries.
   */
  barsLevel?: boolean;
  /** Player fog cells — tokens centered in unrevealed cells are hidden. */
  revealedCells: Set<number> | null;
  isGM: boolean;
  gmShowSpiritTokens: boolean;
  gmViewBothPlanes: boolean;
  spiritAccentColor: string;
  characterHpCache: Record<string, CharacterHpInfo>;
  /** True when the viewing user owns/controls this token (fog exemption). */
  isOwnToken: (token: Token) => boolean;
  /**
   * Token whose turn it is, from `initiative.state`. Null when combat is
   * inactive. An id matching no drawn token (map switched, token deleted,
   * token hidden from this viewer) simply draws nothing.
   */
  currentTurnTokenId: string | null;
  /** Turn-ring breath. Unused since the ring stands still (Robin 18.12.); kept so callers need no change. */
  pulsePhase: number;
  /** A creature's disposition as a glyph disc on its name plate, beside the rim's colour (colour alone fails colour blindness). Only the dev page sets it until Robin picks. */
  dispositionCue?: boolean;
  /**
   * Token the user is pointing at from the initiative tracker: a light wash over it and a small pointer
   * mark at its upper left, no ring (a ring would be a third kind beside the selection and the turn).
   */
  peekTokenId: string | null;
  /**
   * The token this page has selected (the store's `selectedTokenId`), which
   * the keyboard acts on. Ringed only where the token is drawn, so a token
   * this viewer cannot see shows nothing.
   */
  selectedTokenId: string | null;
  /** Every selected token (the Select tool, Shift-click), each ringed as the selected one is. */
  selectedTokenIds?: ReadonlySet<string> | null;
  /** Tokens the aimed template rings (drawAoEOverlay): their bar and name plate stand clear of that ring. */
  aimed?: ReadonlySet<string> | null;
  /** Tokens this page carries along with the held one, drawn faded where they would land (`heldAt`). */
  heldFaded?: ReadonlySet<string> | null;
  /** Targets are being chosen: who can be taken, is marked or out of reach. The selection is not ringed meanwhile. */
  targets?: TargetLook | null;
  // Mistwarden, 2026-11-27: the look of a token with no picture, and the name plates.
  /** The symbols' sprites made so far (map/tokenSymbols.ts). */
  symbolSprites: ReadonlyMap<TokenIcon, HTMLCanvasElement>;
  /** The symbol each character's class gives, by character id, from the roster. */
  classIcons: Readonly<Record<string, TokenIcon>>;
  /** This device's name plate choice (map/namePlates.ts). */
  nameMode: TokenNameMode;
  /** This device's choice: the current and maximum HP written in the bar (map/namePlates.ts). */
  hpNumbers: boolean;
  /** A token picture's framing by its address (hooks/useAssetFraming.ts); the whole picture when none. */
  framingFor?: (address: string | null | undefined) => Framing | undefined;
  /** The table's effects this viewer is sent (`effects.state`), for the state badges and a caster's links. */
  effects?: readonly EffectView[];
}

/**
 * Each token's badges, worked out once per token object and effects list
 * rather than every frame: the store replaces a token it changes, and the
 * effects list as a whole.
 */
let badgeMemo: { effects: readonly EffectView[]; byToken: WeakMap<Token, StateBadge[]> } = { effects: [], byToken: new WeakMap() };
function badgesOf(token: Token, effects: readonly EffectView[]): StateBadge[] {
  if (badgeMemo.effects !== effects) badgeMemo = { effects, byToken: new WeakMap() };
  let badges = badgeMemo.byToken.get(token);
  if (!badges) {
    badges = stateBadges(tokenStates(token, effects));
    badgeMemo.byToken.set(token, badges);
  }
  return badges;
}

/** A token smaller than one cell (Tiny): drawn compact until pointed at or selected. */
export const isCompactSize = (token: Pick<Token, 'size'>): boolean => Math.min(token.size.width, token.size.height) < 1;

/** A selected caster's line to its target: a light dash, 2 px, in screen pixels. */
const LINK_INK = '#e8e2ff';
const LINK_DASH = [5, 4];

type Placed = { x: number; y: number; r: number; characterId: string | null };

/**
 * The line from a source token to a target, rim to rim: a straight one where
 * it passes no other token, else bent to one side just far enough, as a
 * quadratic curve. Ends `rs` and `rt` out from the two centres, on the side
 * the curve leaves by. Returns the start, the control point and the end.
 */
export function linkPath(S: { x: number; y: number }, T: { x: number; y: number }, rs: number, rt: number, others: ReadonlyArray<{ x: number; y: number; r: number }>): [number, number, number, number, number, number] {
  const dx = T.x - S.x;
  const dy = T.y - S.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const at = (k: number) => {
    const cx = (S.x + T.x) / 2 + nx * k * d * 0.25;
    const cy = (S.y + T.y) / 2 + ny * k * d * 0.25;
    const us = Math.hypot(cx - S.x, cy - S.y) || 1;
    const ut = Math.hypot(cx - T.x, cy - T.y) || 1;
    return [S.x + ((cx - S.x) / us) * rs, S.y + ((cy - S.y) / us) * rs, cx, cy, T.x + ((cx - T.x) / ut) * rt, T.y + ((cy - T.y) / ut) * rt] as [number, number, number, number, number, number];
  };
  const clear = ([ax, ay, cx, cy, bx, by]: number[]) => {
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const u = 1 - t;
      const px = u * u * ax + 2 * u * t * cx + t * t * bx;
      const py = u * u * ay + 2 * u * t * cy + t * t * by;
      if (others.some((o) => Math.hypot(px - o.x, py - o.y) < o.r)) return false;
    }
    return true;
  };
  for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
    const path = at(k);
    if (clear(path)) return path;
  }
  return at(0);
}

// ── Turn highlight ──────────────────────────────────────────────────────────
// The acting combatant (Robin 18.12., sketch r4-ring): a gold ring tight round
// the token, in the palette's warning gold, with the map's dark colour between
// it and the token and a thin dark edge outside it, so it reads on any map
// image, dark or light. Static, it marks whose turn it is and does not move.
// When the token is also selected, the lilac selection ring sits inside it;
// the token itself never grows. Its name plate turns gold and stands under it.
//
// All ring widths are screen pixels measured outward from `base`: the token's
// outer ink, or what the selection ring takes. State badges hang over the rings (drawn last), they do not push them out.
/** Ring thickness in screen px (Robin 19.12., thicker): dark `turnGap` between the token (or the ring inside) and the gold, `turn` gold, then `TURN_RING_EDGE`; the selection ring's `selectGap` and `select`. */
const RING = { turnGap: 3, turn: 5, selectGap: 2, select: 4, targetGap: 3, target: 3 } as const;
/** Dark edge outside the gold. */
const TURN_RING_EDGE = 1;
/** Dark edge outside the lilac selection ring, where nothing else lies outside it. */
const SELECTION_RING_EDGE = 1;
/** What a target's ring takes, its dark edge aside. */
const TARGET_REACH = RING.targetGap + RING.target;
const TURN_REACH = RING.turnGap + RING.turn + TURN_RING_EDGE;

// ── Pointed-at highlight ────────────────────────────────────────────────────
// The token the initiative tracker points at: a light wash over its art and a small pointer mark at its upper left
// (stateBadges.ts), not a ring. The mouse hover keeps its thin blue outline (it never shows on a touch screen).
// Ring count: lilac when selected, gold when acting, and the hover outline while a mouse is over it.
const PEEK_WASH = 'rgba(255, 255, 255, 0.18)';

/** The map's dark colour, behind every ring so it reads on a light map image. */
const ringDark = (): string => mapRgb('bg-base', '9 9 8');
/** Screen px between the outermost ring's dark edge and the name plate under it. */
const PLATE_BELOW_RING = 2;
/** The turn ring's gold: the acting token's name plate is filled with it too. */
export const turnGold = (): string => mapRgb('warning-ink', '232 156 24');

/**
 * A ring round a token's outline: a dark `band` and over it a `core` in `colour`, both given as screen px
 * [from, to] out from `base` (map units past the token's outline).
 */
function drawRingBand(
  ctx: CanvasRenderingContext2D, displayMode: string, zoom: number, geom: TokenGeometry, base: number,
  band: readonly [number, number], core: readonly [number, number], dark: string, colour: string,
): void {
  ctx.save();
  ctx.setLineDash([]);
  for (const [[from, to], style] of [[band, dark], [core, colour]] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = (to - from) / zoom;
    traceTokenOutline(ctx, displayMode, base + (from + to) / 2 / zoom, zoom, geom);
    ctx.stroke();
  }
  ctx.restore();
}

// ── Selection ring ──────────────────────────────────────────────────────────
// The token the keyboard acts on (Robin 18.12., Z6 variant A): a solid ring in
// the palette's accent (lilac), 2 px of the map's background between it and
// the token's outer ink (its disposition ring included), close to the token so
// it never reaches the name plate, which is drawn later and covers only its
// lowest arc. The turn and tracker rings move out by its width while a token is
// selected, so a token that is acting, pointed at and selected shows three
// distinct rings. Static: it marks a choice, not something happening.
/** Screen px round a token that every ring stays inside (turn, tracker, selection): the action bar and effect links start past it. */
export const TOKEN_RINGS_CLEARANCE = 23;
/** How opaque a token hidden from the players is drawn for the GM. */
export const HIDDEN_TOKEN_ALPHA = 0.75;
/**
 * The cross over a token that is down: a light core over a dark casing, in
 * screen pixels, so it reads on any picture and stays calm beside the rings.
 */
export const DOWN_MARKER_STROKES = [['rgba(20, 16, 28, 0.8)', 4], ['rgba(244, 240, 232, 0.9)', 2]] as const;

/**
 * Trace a token's outline, optionally inflated by `gap`: a circle for
 * pog/top-down, a rounded rect for full-art. `gap: 0` gives the token's own
 * shape, for clipping. Mirrors the hover-border branch below.
 */
function traceTokenOutline(
  ctx: CanvasRenderingContext2D,
  displayMode: string,
  gap: number,
  zoom: number,
  geom: TokenGeometry
): void {
  ctx.beginPath();
  if (displayMode === 'full-art') {
    const cornerRadius = Math.max(3, 3 / zoom) + gap;
    const x = geom.tokenX - gap;
    const y = geom.tokenY - gap;
    const w = geom.tokenWidth + gap * 2;
    const h = geom.tokenHeight + gap * 2;
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, cornerRadius);
    } else {
      ctx.rect(x, y, w, h);
    }
  } else {
    ctx.arc(geom.centerX, geom.centerY, geom.radius + gap, 0, Math.PI * 2);
  }
}

type TokenGeometry = { tokenX: number; tokenY: number; tokenWidth: number; tokenHeight: number; centerX: number; centerY: number; radius: number };

/** A cross across the middle of a token that is down, half its width. */
function drawDownMarker(ctx: CanvasRenderingContext2D, zoom: number, geom: TokenGeometry): void {
  const arm = Math.min(geom.tokenWidth, geom.tokenHeight) / 4;
  ctx.lineCap = 'round';
  for (const [colour, width] of DOWN_MARKER_STROKES) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width / zoom;
    ctx.beginPath();
    ctx.moveTo(geom.centerX - arm, geom.centerY - arm);
    ctx.lineTo(geom.centerX + arm, geom.centerY + arm);
    ctx.moveTo(geom.centerX + arm, geom.centerY - arm);
    ctx.lineTo(geom.centerX - arm, geom.centerY + arm);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/** Map units the disposition ring adds round a token's outline (drawn further down): pog 3, top-down 1.5, full-art none (a stripe inside). */
function dispositionRingWidth(token: Token, pictureless: boolean, displayMode: string, zoom: number): number {
  if (pictureless || effectiveTypeOf(token) !== TokenType.NPC || !token.disposition || displayMode === 'full-art') return 0;
  return displayMode === 'pog' ? Math.max(3, 3 / zoom) : Math.max(1.5, 1.5 / zoom);
}

/** How far out the selection ring reaches past the token's outline, in map units: the turn and tracker rings start beyond it. */
const selectionReach = (outer: number, zoom: number) => outer + (RING.selectGap + RING.select) / zoom;

/**
 * The selection ring: the background band, then the accent ring, outside `outer` (the disposition ring's width), in screen pixels at any zoom.
 * `edge` adds the 1 px dark edge the gold ring has, so lilac reads on a light map too; it stays off where the gold ring's dark band lies outside it.
 */
function drawSelectionRing(ctx: CanvasRenderingContext2D, displayMode: string, zoom: number, geom: TokenGeometry, outer = 0, edge = true, lighter = false): void {
  const { selectGap: SELECT_RING_GAP_PX, select: SELECT_RING_WIDTH_PX } = RING;
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = mapRgb('bg-base', '9 9 8');
  ctx.lineWidth = SELECT_RING_GAP_PX / zoom;
  traceTokenOutline(ctx, displayMode, outer + SELECT_RING_GAP_PX / 2 / zoom, zoom, geom);
  ctx.stroke();
  ctx.strokeStyle = mapRgb('brand', '186 175 230');
  ctx.lineWidth = SELECT_RING_WIDTH_PX / zoom;
  traceTokenOutline(ctx, displayMode, outer + (SELECT_RING_GAP_PX + SELECT_RING_WIDTH_PX / 2) / zoom, zoom, geom);
  ctx.stroke();
  if (lighter) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.stroke();
  }
  if (edge) {
    ctx.strokeStyle = mapRgb('bg-base', '9 9 8');
    ctx.lineWidth = SELECTION_RING_EDGE / zoom;
    traceTokenOutline(ctx, displayMode, outer + (SELECT_RING_GAP_PX + SELECT_RING_WIDTH_PX + SELECTION_RING_EDGE / 2) / zoom, zoom, geom);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Colour of the lettered circle drawn for a token with no art.
 *
 * Exported because the hover panel shows the same placeholder, and a second
 * copy of this would drift into showing a different colour for the same token.
 */
/**
 * The cached art for a token, if the token has an address for it.
 *
 * The cache is keyed by token id, and the GM's holds the real art of every
 * token. A masked token arrives with no address under the same id, so the
 * address decides, not the cache; otherwise the GM's preview, the hover card
 * and the drag ghost would show the table a picture the player is not sent.
 */
export function cachedTokenImage(
  token: Pick<Token, 'id' | 'imageUrl'>,
  images: ReadonlyMap<string, HTMLImageElement>
): HTMLImageElement | undefined {
  return token.imageUrl ? images.get(token.id) : undefined;
}

/**
 * A token's picture in its box, cut as its framing says (utils/framing.ts):
 * the same image, only a part of it drawn, so no picture is made for it.
 */
function drawFramedPicture(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  framing: Framing | undefined,
  x: number, y: number, w: number, h: number
): void {
  if (isDefaultFraming(framing)) {
    ctx.drawImage(img, x, y, w, h);
    return;
  }
  const r = framingSourceRect(framing, img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, x, y, w, h);
}

/** Turn what is drawn next to face `rotation` degrees, about a centre point. */
function turnAboutCentre(ctx: CanvasRenderingContext2D, rotation: number | undefined, centerX: number, centerY: number): void {
  const degrees = facing(rotation);
  if (degrees === 0) return;
  ctx.translate(centerX, centerY);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.translate(-centerX, -centerY);
}

export function placeholderColor(token: Token): string {
  // An obscured token reaches a player with no kind and no disposition, so it
  // lands on the neutral stone below by itself; the GM, who holds the real
  // fields, keeps seeing its own colour.
  const effectiveTypeForColor = token.type ?? (token.characterId ? TokenType.PLAYER : TokenType.NPC);
  return hueColour(TOKEN_RING_HUES[tokenKind(effectiveTypeForColor, token.disposition)]);
}

/**
 * A token with no picture (Mistwarden, 2026-11-27): its symbol's sprite,
 * or without one (no symbol, not made yet, identity masked) its letter on the
 * same dark disc; ringed in the colour its kind or disposition gives.
 */
function drawPictureless(
  ctx: CanvasRenderingContext2D,
  token: Token,
  sprite: HTMLCanvasElement | undefined,
  centerX: number,
  centerY: number,
  radius: number
): void {
  if (sprite) {
    ctx.drawImage(sprite, centerX - radius, centerY - radius, radius * 2, radius * 2);
  } else {
    fillSymbolDisc(ctx, centerX, centerY, radius);
    // The sketch (app-rahmen): a 16 px letter and a 3 px ring on a 36 px disc.
    const fontSize = Math.max(12, radius * (16 / 18));
    ctx.font = `bold ${fontSize}px 'Inter', system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = SYMBOL_INK;
    ctx.fillText(tokenLetter(token.name), centerX, centerY + fontSize * 0.04);
  }
  const ring = radius / 6;
  ctx.lineWidth = ring;
  ctx.strokeStyle = placeholderColor(token);
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius - ring / 2, 0, Math.PI * 2);
  ctx.stroke();
  // A dark edge outside the ring, so a red ring holds on a red map. Outside, as the sketch draws it: inside, it takes the ring's outer half pixel.
  ctx.lineWidth = radius * 0.025;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius + ctx.lineWidth / 2, 0, Math.PI * 2);
  ctx.stroke();
}

/**
 * The links from the selected token to the targets of the effects it is the
 * source of (fragen 4a: only while the caster is selected): rim to rim, bent
 * round any token in between (linkPath). Only between tokens this viewer is
 * drawn, so a line never points at one they cannot see.
 */
function drawLinks(ctx: CanvasRenderingContext2D, selectedId: string | null, placed: ReadonlyMap<string, Placed>, effects: readonly EffectView[], zoom: number): void {
  const source = selectedId ? placed.get(selectedId) : undefined;
  if (!selectedId || !source) return;
  const targets = new Set<string>();
  for (const view of effects) {
    if (view.pending) continue;
    const fromSource = view.sourceTokenId === selectedId || (!!source.characterId && view.sourceCharacterId === source.characterId);
    if (!fromSource) continue;
    for (const [id, at] of placed) if (id !== selectedId && effectOnToken(view, { id, characterId: at.characterId })) targets.add(id);
  }
  if (targets.size === 0) return;
  ctx.save();
  ctx.strokeStyle = LINK_INK;
  ctx.lineWidth = 2 / zoom;
  ctx.lineCap = 'round';
  ctx.setLineDash(LINK_DASH.map((d) => d / zoom));
  for (const id of targets) {
    const target = placed.get(id)!;
    const others = [...placed].filter(([other]) => other !== id && other !== selectedId).map(([, o]) => ({ x: o.x, y: o.y, r: o.r + 4 / zoom }));
    // Out past the selection ring round the caster, and a little off the target's rim.
    const [ax, ay, cx, cy, bx, by] = linkPath(source, target, source.r + (TOKEN_RINGS_CLEARANCE + 4) / zoom, target.r + 6 / zoom, others);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(cx, cy, bx, by);
    ctx.stroke();
  }
  ctx.restore();
}

const effectiveTypeOf = (token: Token) => token.type ?? (token.characterId ? TokenType.PLAYER : TokenType.NPC);

/** Where a gliding token is drawn at `now` (the clock its animation started by). */
export function glideCentre(animation: TokenAnimation, size: Token['size'], now: number, frame: GridFrame): { x: number; y: number } {
  const progress = Math.min((now - animation.startTime) / animation.duration, 1);
  const eased = 1 - Math.pow(1 - progress, 3);
  const from = tokenCentre({ position: { x: animation.fromX, y: animation.fromY }, size }, frame);
  const to = tokenCentre({ position: { x: animation.toX, y: animation.toY }, size }, frame);
  return { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
}

/**
 * A Tiny token's compact display (mock card 9): its hit points as a thin ring
 * round the disc, the fill clockwise from the top and temporary hit points in
 * blue after it, and one dot at its lower right in the colour of the kind that
 * leads (harmful, then beneficial, then neutral) with the count of all its states.
 */
function drawCompact(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, zoom: number, scale: number,
  hp: { current: number; max: number; temp: number } | null, fill: string, badges: readonly StateBadge[],
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 / zoom, 1 / zoom);
  const r = radius * zoom;
  if (hp && hp.max > 0) {
    const w = 3 * scale;
    const ring = r - w / 2;
    const top = -Math.PI / 2;
    const a = Math.max(0, Math.min(1, hp.current / hp.max));
    const b = Math.min(1, a + Math.max(0, hp.temp) / hp.max);
    ctx.lineWidth = w;
    for (const [from, to, colour] of [[0, 1, '#17161b'], [0, a, fill], [a, b, TEMP_HP_PILL]] as const) {
      if (to <= from) continue;
      ctx.strokeStyle = colour;
      ctx.beginPath();
      ctx.arc(0, 0, ring, top + from * Math.PI * 2, top + to * Math.PI * 2);
      ctx.stroke();
    }
  }
  if (badges.length > 0) {
    const tone = stateTone(badges[0].ring);
    const total = badges.reduce((n, b) => n + b.count, 0);
    const dot = 7 * scale;
    const at = r - 2 * scale;
    ctx.beginPath(); ctx.arc(at, at, dot + 2 * scale, 0, Math.PI * 2); ctx.fillStyle = tone.edge; ctx.fill();
    ctx.beginPath(); ctx.arc(at, at, dot, 0, Math.PI * 2); ctx.fillStyle = tone.fill; ctx.fill();
    if (total > 1) {
      ctx.font = `800 ${10 * scale}px 'Inter', system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const cap = ctx.measureText('8').actualBoundingBoxAscent || 7.2 * scale;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(total), at, at + cap / 2);
    }
  }
  ctx.restore();
}

export function drawTokens(
  ctx: CanvasRenderingContext2D,
  state: TokenDrawState,
  viewport: Viewport
): void {
  const { zoom, gridSize, mapWidth, mapHeight } = viewport;
  const frame = viewportFrame(viewport);
  const { isGM } = state;
  /** The bar, plate and badges' size: the mock's at a full-size cell, smaller zoomed out. */
  const scale = state.travelWay ? 1 : furnitureScale(gridSize * zoom);
  const effects = state.effects ?? [];

  // Who can see what — shared with hit testing, so the lower-left panel can no
  // longer name a token this viewer cannot see.
  const view = {
    isGM,
    revealedCells: state.revealedCells,
    isOwnToken: state.isOwnToken,
    gmShowSpiritTokens: state.gmShowSpiritTokens,
    mapWidth,
    mapHeight,
    grid: frame,
  };

  /** Whether the loop drew the held token, on its own square. */
  let heldDrawn = false;
  /** The name plates, drawn after every token so none is covered by a neighbour. */
  const plates: Array<{ of: { x: number; y: number }; up: boolean; r: number; x: number; y: number; name: string; marks: NamePlateMarks }> = [];
  /** On a travel map, what the names keep off, where everything stands once it has come to rest (screen px). */
  const roundOf = (t: Token) => {
    const at = (t.party && state.partyAt) || tokenCentre(t, frame);
    return { x: at.x * zoom, y: at.y * zoom, r: Math.max(t.size.width * gridSize * zoom, t.party ? PARTY_MIN : 0) / 2 };
  };
  const seen = state.travelWay ? state.tokens.filter((t) => isTokenVisibleTo(t, view)) : [];
  const party = seen.filter((t) => t.party).map(roundOf)[0];
  const clearOf: Obstacles | null = state.travelWay ? {
    way: wayPoints(state.travelWay, frame).map((p) => ({ x: p.x * zoom, y: p.y * zoom })),
    round: [
      ...seen.map(roundOf),
      ...(state.travelMarks ?? []).map((m) => ({ x: m.x * zoom, y: m.y * zoom, r: m.r * zoom })),
    ],
  } : null;
  /** HP bars, drawn after every token as the plates are, so a token below never covers one. */
  const bars: Array<{ x: number; y: number; discPx: number; hp: { current: number; max: number; temp: number }; fill: string; alpha: number; playersSee?: boolean }> = [];
  /** The state badges, over the bars and plates as the mock layers them. */
  const badgeRows: Array<{ x: number; y: number; box: number; radius: number; square: boolean; alpha: number; badges: StateBadge[]; marks: TokenMark[] }> = [];
  /** Where each token this viewer is drawn stands, for the links between them. */
  const placed = new Map<string, Placed>();
  /**
   * The symbol sprite a token with no picture is drawn from. Not for a token
   * whose identity this viewer is sent masked: an obscured token they do not
   * control, which is drawn with a question mark.
   */
  const spriteFor = (token: Token, hasPicture: boolean): HTMLCanvasElement | undefined => {
    if (hasPicture || (token.obscured === true && !isGM && !state.isOwnToken(token))) return undefined;
    const icon = tokenIcon(token, state.classIcons);
    return icon ? state.symbolSprites.get(icon) : undefined;
  };
  const targets = state.targets ?? null;
  if (targets?.shade) drawTargetShade(ctx, viewport);
  const targetBadges: Array<{ x: number; y: number; r: number; rays: number | null }> = [];
  const selectedTokenId = targets ? null : state.selectedTokenId;
  const isSelected = (id: string) => !targets && (state.selectedTokenId === id || state.selectedTokenIds?.has(id) === true);
  const pointedAt = (id: string) => state.hoverTokenId === id || isSelected(id);
  // A Tiny token pointed at or selected shows its whole display over every other token: drawn in a pass of its own, last.
  const hot = (t: Token) => isCompactSize(t) && pointedAt(t.id);
  const passes = state.tokens.some(hot) ? [state.tokens.filter((t) => !hot(t)), state.tokens.filter(hot)] : [state.tokens];
  for (const [pass, passTokens] of passes.entries()) {
  for (const token of passTokens) {
    if (!isTokenVisibleTo(token, view)) continue;

    // The cache is keyed by id, so it can hold art for a token this view
    // receives without an address: the GM's preview of an obscured token. The
    // address decides whether art is drawn, not the cache.
    const tokenImg = cachedTokenImage(token, state.tokenImages);

    // The held token is drawn here while it sits on its own square, faded,
    // with its rings, bar and badges; carried elsewhere it is the ghost below.
    const heldHere = state.draggedToken?.id === token.id && heldOnOwnSquare(token, state.heldDrawnAt);
    if (state.draggedToken?.id === token.id && !heldHere) continue;
    if (heldHere) heldDrawn = true;

    // Check if token is animating
    const animation = state.animatingTokens.get(token.id);
    const at = state.heldAt[token.id] ?? token.position;
    // Grid coordinates → world coordinates: the centre of its box, or of its
    // hex (utils/tokenCentre.ts). A tween runs between the two centres, so on
    // a hex map it slides rather than passing between rows.
    const stands = animation ? glideCentre(animation, token.size, state.now, frame) : tokenCentre({ position: at, size: token.size }, frame);

    const side = state.travelWay ? waySide(token.position, state.travelWay, frame) : null;
    const own = token.party && state.partyAt && tokenCentre(token, frame);
    const centre = own ? { x: stands.x + state.partyAt!.x - own.x, y: stands.y + state.partyAt!.y - own.y } : stands;

    const least = state.travelWay && token.party ? PARTY_MIN / zoom : 0;
    const tokenWidth = Math.max(token.size.width * gridSize, least);
    const tokenHeight = Math.max(token.size.height * gridSize, least);
    const tokenX = centre.x - tokenWidth / 2;
    const tokenY = centre.y - tokenHeight / 2;

    const displayMode = token.displayMode || 'pog';
    const centerX = centre.x;
    const centerY = centre.y;
    const radius = Math.min(tokenWidth, tokenHeight) / 2;
    const sprite = spriteFor(token, !!tokenImg);
    placed.set(token.id, { x: centerX, y: centerY, r: radius, characterId: token.characterId ?? null });
    const target = targets?.marks.get(token.id);
    const compact = isCompactSize(token) && !pointedAt(token.id) && !target;
    const flying = (token.elevation ?? 0) > 0;

    // Hidden tokens shown to the GM faded, and ringed with a dash below
    const isHiddenFromPlayers = !token.visible;

    ctx.save();
    if (isHiddenFromPlayers && isGM) {
      ctx.globalAlpha = HIDDEN_TOKEN_ALPHA;
    }
    // Spirit tokens seen by GM get reduced alpha so they don't overwhelm material tokens
    if (isGM && token.layer === TokenLayer.SPIRIT) {
      ctx.globalAlpha = state.gmViewBothPlanes ? 0.80 : 1.0;
    }
    // A token at zero hit points is drawn faded. It still marks where the body
    // fell, but reads as scenery rather than a combatant — which matches what
    // movement allows, since a downed token no longer holds its square.
    // Multiplied in rather than assigned, so a hidden or spirit-layer token
    // keeps its own reduction as well.
    const downed = isTokenDowned(token, state.characterHpCache);
    if (downed) {
      ctx.globalAlpha *= DOWNED_TOKEN_ALPHA;
    }
    if (heldHere || state.heldFaded?.has(token.id)) ctx.globalAlpha *= HELD_TOKEN_ALPHA;
    // An invisible creature a player is sent (an ally, or one a sense perceives) is drawn faded, as the GM sees a hidden one.
    if (!isGM && isInvisibleToken(token)) ctx.globalAlpha *= HIDDEN_TOKEN_ALPHA;
    // Out of reach: never fainter than that for a token already faded.
    if (target === 'dim') ctx.globalAlpha = Math.min(ctx.globalAlpha, TARGET_DIM_ALPHA);
    // A flying token is lifted: a shadow under its disc, outside it only (the
    // mock's drop-shadow 0 7px 3px), as two offset discs: shadowBlur costs a
    // slow iPad on every frame.
    if (flying && displayMode !== 'full-art') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(centerX - radius * 3, centerY - radius * 3, radius * 6, radius * 6);
      ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
      ctx.clip('evenodd');
      const drop = (7 * scale) / zoom;
      const soft = (1.5 * scale) / zoom;
      for (const [grow, alpha] of [[soft, 0.3], [0, 0.45]] as const) {
        ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
        ctx.beginPath();
        ctx.arc(centerX, centerY + drop, radius + grow, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // Which way the token faces: its picture, or its letter, turns about its
    // centre. The restore below undoes it, so the rings, the hit point bar
    // and the badges drawn after stay upright. An obscured token reaches a
    // player facing up (utils/tokenMask).
    turnAboutCentre(ctx, token.rotation, centerX, centerY);

    if (tokenImg) {
      // === DRAW TOKEN IMAGE ===
      if (displayMode === 'full-art') {
        // Full-art: rectangular, no clipping — full image with alpha transparency
        const cornerRadius = Math.max(3, 3 / zoom);
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(tokenX, tokenY, tokenWidth, tokenHeight, cornerRadius);
        } else {
          ctx.rect(tokenX, tokenY, tokenWidth, tokenHeight);
        }
        ctx.clip();
        drawFramedPicture(ctx, tokenImg, state.framingFor?.(token.imageUrl), tokenX, tokenY, tokenWidth, tokenHeight);
      } else {
        // Pog and Top-down: circular clip
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.clip();
        drawFramedPicture(ctx, tokenImg, state.framingFor?.(token.imageUrl), tokenX, tokenY, tokenWidth, tokenHeight);
      }
    } else {
      drawPictureless(ctx, token, sprite, centerX, centerY, radius);
    }
    ctx.restore();

    const geom = { tokenX, tokenY, tokenWidth, tokenHeight, centerX, centerY, radius };
    const isPeeked = state.peekTokenId === token.id;

    // Down: crossed out over the faded picture, upright and at full strength,
    // for the GM from its hit points and for a player from `down` alike.
    if (downed) drawDownMarker(ctx, zoom, geom);

    // Tracker-hover wash — lifts the token art itself. Filled on the token's
    // own outline, so it never bleeds onto the map or a neighbouring token.
    if (isPeeked) {
      traceTokenOutline(ctx, displayMode, 0, zoom, geom);
      ctx.fillStyle = PEEK_WASH;
      ctx.fill();
    }

    // Turn highlight — the acting combatant during initiative.
    // Drawn FIRST among the decorations so the disposition ring, HP bar and
    // condition badges all layer over it, and drawn INSIDE this loop so it
    // inherits the visibility guards above: a token hidden or fogged from
    // this viewer is skipped before reaching here, so the ring can never
    // betray the position of an NPC the players cannot see.
    // Two state rings only (Robin 18.12., round 2): lilac when selected, gold when acting, outside the token's own border
    // (its disposition ring), each only as wide as it is, so a token with neither stays tight.
    const selected = isSelected(token.id);
    const active = state.currentTurnTokenId === token.id;
    // Only the token's own border (its disposition ring) lies inside the rings; the GM's marks and the badges hang over them.
    const rimWidth = dispositionRingWidth(token, !tokenImg, displayMode, zoom);
    const targeted = target === 'can' || target === 'picked';
    const turnBase = selected ? selectionReach(rimWidth, zoom) : targeted ? rimWidth + TARGET_REACH / zoom : rimWidth;
    const reach = TURN_REACH / zoom;
    if (active) {
      drawRingBand(ctx, displayMode, zoom, geom, turnBase, [0, TURN_REACH], [RING.turnGap, RING.turnGap + RING.turn], ringDark(), turnGold());
    }

    // Selection ring, inside the turn ring, drawn inside the loop for the same
    // reason as the turn ring: only a token this viewer can see is ringed.
    if (selected) {
      drawSelectionRing(ctx, displayMode, zoom, geom, rimWidth, !active, state.hoverOnSelected === 'lighter' && state.hoverTokenId === token.id);
    }

    // A target that can be taken in the map's light ink, a marked one in the accent (sketch bogen-final, "ablauf").
    if (targeted) {
      drawRingBand(ctx, displayMode, zoom, geom, rimWidth, [0, TARGET_REACH + (active ? 0 : SELECTION_RING_EDGE)], [RING.targetGap, TARGET_REACH], ringDark(), target === 'picked' ? mapRgb('brand', '186 175 230') : PLATE_INK);
    }

    // Disposition ring (NPC tokens) — pog: solid ring; top-down: subtle ring;
    // full-art: bottom border stripe
    // A token with no picture carries its ring already (drawPictureless).
    const effectiveType = token.type ?? (token.characterId ? TokenType.PLAYER : TokenType.NPC);
    if (tokenImg && effectiveType === TokenType.NPC && token.disposition) {
      ctx.save();
      if (target === 'dim') ctx.globalAlpha = TARGET_DIM_ALPHA;
      const ringColor = hueColour(
        token.disposition === TokenDisposition.HOSTILE  ? TOKEN_RING_HUES.hostile :
        token.disposition === TokenDisposition.FRIENDLY ? TOKEN_RING_HUES.friendly :
                                                          TOKEN_RING_HUES.neutral
      );
      if (displayMode === 'full-art') {
        const stripeH = Math.max(3, 3 / zoom);
        ctx.fillStyle = ringColor;
        ctx.fillRect(tokenX, tokenY + tokenHeight - stripeH, tokenWidth, stripeH);
      } else if (displayMode === 'pog') {
        const ringWidth = Math.max(3, 3 / zoom);
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = ringWidth;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius + ringWidth / 2, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const ringWidth = Math.max(1.5, 1.5 / zoom);
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = ringWidth;
        ctx.globalAlpha *= 0.6;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius + ringWidth / 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Name plate. A masked token's name arrives blank: it gets a question
    // mark. A name the GM hides arrives blank too, and gets none; the GM sees
    // it marked.
    const masked = token.obscured === true && !isGM && !state.isOwnToken(token);
    // While targets are chosen a nameless one is said in words, as in the bar.
    const plateName = targets ? (masked ? UNKNOWN_CREATURE : token.name.trim() || UNKNOWN_CREATURE) : masked ? '?' : token.name.trim();
    // The primary selected token only: names under a whole selection would crowd each other.
    const named = state.hoverTokenId === token.id || selectedTokenId === token.id;
    // The one party marker needs no name, which would lie over the place's it has reached.
    const nameShown = !!plateName && !token.party && (state.nameMode === 'always' || (state.nameMode === 'hover' && named));

    // What the GM's screen and the tracker add to a token, small discs at its upper left and not rings: hidden from the
    // players, on the spirit layer, shown to the table as a shape only, pointed at from the tracker. Inside the loop, so a
    // token this viewer cannot see shows nothing.
    const marks: TokenMark[] = [];
    // On a travel map a hidden place says so on its plate: a badge would cover it.
    const saidOnPlate = !!state.travelWay && nameShown;
    if (isGM && isHiddenFromPlayers && !saidOnPlate) marks.push('hidden');
    if (isGM && token.layer === TokenLayer.SPIRIT) marks.push('spirit');
    if (isGM && token.obscured) marks.push('obscured');
    if (isPeeked) marks.push('pointer');

    const badges = badgesOf(token, effects);
    const square = displayMode === 'full-art';
    const box = Math.min(tokenWidth, tokenHeight) * zoom;
    // Badges and marks hang over the rim: the HP bar and the name plate stand clear of them (screen px).
    const hang = compact ? { above: 0, below: 0 } : badgeReach(box, radius * zoom, scale, badges, square);
    const markAbove = marks.length === 0 ? 0 : markReach(box, radius * zoom, scale, square);
    const barSlot = state.barsLevel && !compact ? badgeReach(box, radius * zoom, scale, [{ kind: 'neutral', icon: 'neutral', count: 1 }], square).above : 0;

    // HP bar — NPC tokens use token.hp (GM-controlled visibility); player
    // tokens follow the character sheet. Shared with the hover panel so the
    // two cannot disagree about what a viewer may see.
    // In a form (Wild Shape, Polymorph) the form's hit points are the ones in play: the bar and its numbers show those.
    const visibleHp = visibleTokenHp(token, state.characterHpCache, isGM);
    const hpSource = visibleHp && hpInPlay(visibleHp);
    // The HP bar sits just above the token, its name plate just under it
    // (both 3 px, the plate's 12 when it flies), as the approved mock places them.
    const tokenTop = displayMode === 'full-art' ? tokenY : centerY - radius;
    const tokenBottom = displayMode === 'full-art' ? tokenY + tokenHeight : centerY + radius;
    /** Where a name plate starts: under the token. */
    // Every plate hangs under its outermost ring (disposition, selection or turn, with the dark edge the outermost one has), 2 px clear of it.
    // The gold and lilac rings carry a 1 px dark edge that counts as air; the disposition rim has none, so it is counted with one: every plate reads 3 px of visible gap.
    const aimed = state.aimed?.has(token.id) ?? false;
    const ownRing = active ? turnBase + reach : selected ? selectionReach(rimWidth, zoom) + SELECTION_RING_EDGE / zoom : targeted ? turnBase + SELECTION_RING_EDGE / zoom : rimWidth > 0 ? rimWidth + SELECTION_RING_EDGE / zoom : 0;
    const outerRing = aimed ? Math.max(ownRing, AIM_RING_REACH / zoom) : ownRing;
    const underneath = tokenBottom + Math.max(
      ((flying ? UNDER_FLYING_TOKEN_GAP : UNDER_TOKEN_GAP) * scale) / zoom,
      hang.below > 0 ? (hang.below + 2) / zoom : 0,
      outerRing > 0 ? outerRing + PLATE_BELOW_RING / zoom : 0,
    );
    const hpFill = hpSource ? hpFillColour(Math.max(0, Math.min(1, hpSource.current / hpSource.max))) : '';
    if (hpSource && !compact) {
      const discPx = (displayMode === 'full-art' ? tokenWidth : radius * 2) * zoom;
      // As the plate stands under the token: 2 px clear of a badge or mark, and above the outermost ring a selected or acting token carries (the lilac edge or the gold).
      const barRoom = Math.max(
        Math.max(OVER_TOKEN_GAP * scale, hang.above + 2, markAbove + 2, barSlot > 0 ? barSlot + 2 : 0) / zoom,
        active || selected || targeted || aimed ? outerRing + PLATE_BELOW_RING / zoom : 0,
      );
      const barTop = tokenTop - barRoom - (hpBarHeight(state.hpNumbers) * scale) / zoom;
      // The mock fades a fallen creature's bar with it.
      // The GM is shown whether the players see a creature's hit points (Robin, 2026-12-13: real HP or nothing).
      const playersSee = isGM && effectiveTypeOf(token) !== TokenType.PLAYER ? visibleTokenHp(token, state.characterHpCache, false) !== null : undefined;
      bars.push({ x: centerX, y: barTop, discPx, hp: hpSource, fill: hpFill, alpha: ctx.globalAlpha * (target === 'dim' ? TARGET_DIM_ALPHA : downed ? 0.6 : 1), playersSee });
    }
    // A Tiny token's compact display keeps its own dot for the states (drawCompact) and still shows its marks.
    if (compact) drawCompact(ctx, centerX, centerY, radius, zoom, scale, hpSource, hpFill, badges);
    if (marks.length > 0 || (!compact && badges.length > 0)) badgeRows.push({ x: centerX, y: centerY, box, radius: radius * zoom, square, alpha: target === 'dim' ? TARGET_DIM_ALPHA : 1, badges: compact ? [] : badges, marks });

    // Hover border: the mouse is over the token (a wash alone did not show on a pale picture, so the outline stays).
    if (state.hoverTokenId === token.id && !(selected && state.hoverOnSelected)) {
      // Outside a target's ring, which it would cover.
      const out = (targeted ? outerRing * zoom + 1.5 : 2) / zoom;
      ctx.strokeStyle = '#4a90e2';
      ctx.lineWidth = 3 / zoom;
      ctx.beginPath();
      if (displayMode === 'full-art') {
        const cornerRadius = Math.max(3, 3 / zoom);
        if (ctx.roundRect) {
          ctx.roundRect(tokenX - out, tokenY - out, tokenWidth + 2 * out, tokenHeight + 2 * out, cornerRadius);
        } else {
          ctx.rect(tokenX - out, tokenY - out, tokenWidth + 2 * out, tokenHeight + 2 * out);
        }
      } else {
        ctx.arc(centerX, centerY, radius + out, 0, Math.PI * 2);
      }
      ctx.stroke();
    }

    // The disposition cue rides on the plate; where the name is not shown the plate is the disc alone.
    const cue = state.dispositionCue ? dispositionCue(effectiveType, token.disposition) : null;
    if (target === 'picked') targetBadges.push({ x: centerX, y: centerY, r: radius * zoom, rays: targets?.rays?.get(token.id) ?? null });
    if (!compact && (nameShown || cue || target === 'dim')) {
      plates.push({
        of: { x: centerX, y: centerY }, up: !!side && side.y > 0.2, r: radius, x: centerX, y: underneath, name: nameShown ? plateName : '',
        marks: {
          nameHidden: nameShown && isGM && token.nameHidden === true, tokenHidden: isGM && isHiddenFromPlayers, eye: saidOnPlate && isGM && isHiddenFromPlayers,
          elevation: nameShown && !masked ? token.elevation : undefined, active, disposition: cue ?? undefined, outOfReach: target === 'dim' && !targets!.barred.has(token.id), notFor: target === 'dim' && targets!.barred.has(token.id),
        },
      });
    }
  }

  // A selected caster's links to the targets of its effects, drawn under the
  // bars, plates and badges, once every token's place is known.
  if (pass === passes.length - 1) drawLinks(ctx, selectedTokenId, placed, effects, zoom);
  for (const bar of bars) {
    ctx.save();
    // A hidden, downed or held token's bar stays as faded as the token.
    ctx.globalAlpha = bar.alpha;
    drawHpBar(ctx, bar.x, bar.y, zoom, bar.discPx, bar.hp, bar.fill, state.hpNumbers, scale, bar.playersSee);
    ctx.restore();
  }
  const names: MapBox[] = [];
  for (const plate of plates) {
    const { nameRoom } = state, { panOffset: pan } = viewport, h = NAME_PLATE_HEIGHT * scale;
    let moved: { x: number; y: number } | null = { x: 0, y: 0 };
    const of = { x: plate.of.x * zoom, y: plate.of.y * zoom }, from = { x: plate.x * zoom, y: plate.y * zoom };
    /** To the side as far as the view, the card and the rail ask (canvas px, so the pan is added). */
    const roomFor = (box: MapBox) => (nameRoom ? plateAside({ ...box, x: box.x + pan.x, y: box.y + pan.y }, { x: of.x + pan.x, y: of.y + pan.y }, nameRoom.view, nameRoom.covered) : 0);
    const w = drawNamePlate(ctx, plate.x, plate.y, zoom, plate.name, plate.marks, scale, clearOf && ((wide) => {
      const gap = plate.r * zoom + TRAVEL_PLATE_GAP;
      const upright = (away: number, x = of.x - wide / 2) => (plate.up ? [-away - h, away] : [away, -away - h]).map((y) => ({ x, y: of.y + y }));
      const beside = [{ x: of.x + gap, y: of.y - h / 2 }, { x: of.x - gap - wide, y: of.y - h / 2 }];
      const places = [...upright(gap), ...beside, ...upright(gap - TRAVEL_PLATE_GAP / 2), ...upright(gap, of.x - gap), ...upright(gap, of.x + gap - wide)].flatMap((at) => {
        const box = { ...at, w: wide, h }, aside = roomFor(box);
        return aside === null ? [] : [{ ...box, x: box.x + aside }];
      });
      // Another name weighs more than the way, less than another place. Never on the party.
      const best = clearest(places, (box) => party && coveredBy(box, { way: [], round: [party] }, 0) ? Infinity : coveredBy(box, clearOf, TRAVEL_PLATE_GAP / 2 - 0.5) + 100 * names.filter((n) => box.x < n.x + n.w && box.x + box.w > n.x && box.y < n.y + n.h && box.y + box.h > n.y).length);
      if (best) names.push(best);
      return (moved = best && { x: best.x + wide / 2 - from.x, y: best.y - from.y });
    }) || undefined);
    if (w > 0) state.plateBoxes?.push({ x: plate.x + (moved?.x ?? 0) / zoom - w / 2, y: plate.y + (moved?.y ?? 0) / zoom, w, h: h / zoom });
  }
  for (const row of badgeRows) {
    ctx.save();
    ctx.globalAlpha = row.alpha;
    ctx.translate(row.x, row.y);
    ctx.scale(1 / zoom, 1 / zoom);
    const layout = badgeLayout(row.box, row.radius, scale, row.square);
    for (const badge of row.badges) drawStateBadge(ctx, badge, layout.at[badge.kind].x, layout.at[badge.kind].y, layout.size, scale);
    drawTokenMarks(ctx, row.marks, row.box, row.radius, scale, state.spiritAccentColor, row.square);
    ctx.restore();
  }
  for (const badge of targetBadges) {
    ctx.save();
    ctx.translate(badge.x, badge.y);
    ctx.scale(1 / zoom, 1 / zoom);
    drawTargetBadge(ctx, badge.r, scale, badge.rays);
    ctx.restore();
  }
  targetBadges.length = 0;
  bars.length = 0;
  plates.length = 0;
  badgeRows.length = 0;
  }

  // The held token as a faded ghost under the pointer carrying it, with the
  // square it was taken by under the pointer. On its own square (nothing
  // carries it: a finger has lifted, a pen is out of range; or the pointer
  // is over that square) the loop above drew it, decorations and all.
  if (state.draggedToken && state.heldDrawnAt && !heldDrawn) {
    const draggedToken = state.draggedToken;
    const tokenImg = cachedTokenImage(draggedToken, state.tokenImages);
    const ghostW = draggedToken.size.width * gridSize;
    const ghostH = draggedToken.size.height * gridSize;
    const { x: ghostCX, y: ghostCY } = tokenCentre({ position: state.heldDrawnAt, size: draggedToken.size }, frame);
    const ghostX = ghostCX - ghostW / 2;
    const ghostY = ghostCY - ghostH / 2;
    const ghostR = Math.min(ghostW, ghostH) / 2;
    const ghostDisplayMode = draggedToken.displayMode || 'pog';

    ctx.save();
    ctx.globalAlpha = HELD_TOKEN_ALPHA;
    // Carried facing the way it faces now: the token as the store has it, so
    // a turn while it is held shows on the ghost. The held copy is the token
    // as it was picked up.
    const live = state.tokens.find((t) => t.id === draggedToken.id) ?? draggedToken;
    turnAboutCentre(ctx, live.rotation, ghostCX, ghostCY);

    if (tokenImg) {
      if (ghostDisplayMode === 'full-art') {
        const cr = Math.max(3, 3 / zoom);
        ctx.beginPath();
        if (ctx.roundRect) { ctx.roundRect(ghostX, ghostY, ghostW, ghostH, cr); } else { ctx.rect(ghostX, ghostY, ghostW, ghostH); }
        ctx.clip();
        drawFramedPicture(ctx, tokenImg, state.framingFor?.(draggedToken.imageUrl), ghostX, ghostY, ghostW, ghostH);
      } else {
        ctx.beginPath();
        ctx.arc(ghostCX, ghostCY, ghostR, 0, Math.PI * 2);
        ctx.clip();
        drawFramedPicture(ctx, tokenImg, state.framingFor?.(draggedToken.imageUrl), ghostX, ghostY, ghostW, ghostH);
      }
    } else {
      drawPictureless(ctx, draggedToken, spriteFor(draggedToken, false), ghostCX, ghostCY, ghostR);
    }

    ctx.restore();

    if (isSelected(draggedToken.id)) {
      drawSelectionRing(ctx, ghostDisplayMode, zoom, {
        tokenX: ghostX, tokenY: ghostY, tokenWidth: ghostW, tokenHeight: ghostH, centerX: ghostCX, centerY: ghostCY, radius: ghostR,
      }, 0);
    }
  }
}
