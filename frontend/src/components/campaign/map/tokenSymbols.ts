// Added for Mistwarden on 2026-11-27.
// ============================================
// The look of a token with no picture: a dark disc with a white symbol for
// its creature type or class (utils/tokenIcons.ts), else with the first letter
// of its name, ringed in the colour of its disposition. The map draws each symbol from a picture of the disc and
// symbol made once (a sprite) and kept for every token that shows it; the
// ring is drawn over it, in the token's own colour.
// ============================================

import { useEffect, useMemo, useState } from 'react';
import type { Token } from '@/types';
import { isTokenIcon, statBlockIcon, type TokenIcon } from '@/utils/tokenIcons';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';

/** Each symbol's file as the build serves it, by name. */
const ICON_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../../../assets/token-icons/*.svg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length), url as string]),
);

export function tokenIconUrl(icon: TokenIcon): string {
  return ICON_URLS[icon];
}

/**
 * The symbol a token is drawn with: its own, the creature type its stat block
 * gives, or its character's class (`classIcons`, from the roster); null with
 * none of these, and the token shows its letter (tokenLetter). A player is sent
 * the first two worked out, as `icon`.
 */
export function tokenIcon(
  token: Pick<Token, 'icon' | 'statBlock' | 'characterId'>,
  classIcons: Readonly<Record<string, TokenIcon>>,
): TokenIcon | null {
  return (isTokenIcon(token.icon) ? token.icon : null)
    ?? statBlockIcon(token.statBlock)
    ?? (token.characterId ? classIcons[token.characterId] : undefined)
    ?? null;
}

/** The letter of a token with no symbol: the first of the name it is sent with, "?" without one. */
export function tokenLetter(name: string | null | undefined): string {
  const sent = name?.trim();
  if (!sent || sent === UNKNOWN_CREATURE) return '?';
  return String.fromCodePoint(sent.codePointAt(0)!).toUpperCase();
}

/** The disc's fill and the ink of its letter or symbol, as the approved sketch draws them; the map does not follow the theme. */
export const SYMBOL_DISC_FILL = 'rgb(32, 32, 30)';
export const SYMBOL_INK = 'rgb(236, 235, 232)';
/** How much of the disc's width the symbol takes. */
const SYMBOL_SHARE = 0.66;
/** A sprite's side in pixels: sharp on a token about 120 screen pixels wide at twice the pixel density. */
const SPRITE_PX = 256;

/** The dark disc under a symbol or a letter. */
export function fillSymbolDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.fillStyle = SYMBOL_DISC_FILL;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** The sprites made so far, null while one is loading or after it failed. */
const sprites = new Map<TokenIcon, HTMLCanvasElement | null>();
/** Bumped as each sprite is made, so a map drawing them draws again. */
let made = 0;
const listeners = new Set<() => void>();

function makeSprite(icon: TokenIcon): void {
  if (sprites.has(icon)) return;
  sprites.set(icon, null);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SPRITE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const r = SPRITE_PX / 2;
    fillSymbolDisc(ctx, r, r, r);
    const side = Math.round(SPRITE_PX * SYMBOL_SHARE);
    // The files are white: painted in the ink on a canvas of their own.
    const symbol = document.createElement('canvas');
    symbol.width = symbol.height = side;
    const ink = symbol.getContext('2d');
    if (!ink) return;
    ink.drawImage(img, 0, 0, side, side);
    ink.globalCompositeOperation = 'source-in';
    ink.fillStyle = SYMBOL_INK;
    ink.fillRect(0, 0, side, side);
    ctx.drawImage(symbol, r - side / 2, r - side / 2);
    sprites.set(icon, canvas);
    made++;
    for (const listener of listeners) listener();
  };
  // Left null: the token keeps its lettered circle.
  img.onerror = () => console.error('[MapCanvas] Token symbol could not be loaded:', icon);
  img.src = tokenIconUrl(icon);
}

/**
 * The sprites for `icons`, made on first use and kept for the page's life:
 * at most 27, each 256 pixels square. A symbol not made yet is missing from
 * the map, and its token is drawn as a lettered circle meanwhile.
 */
export function useTokenSymbolSprites(icons: readonly (TokenIcon | null)[]): ReadonlyMap<TokenIcon, HTMLCanvasElement> {
  const [version, setVersion] = useState(made);
  const wanted = [...new Set(icons)].sort().join(',');
  useEffect(() => {
    const listener = () => setVersion(made);
    listeners.add(listener);
    for (const icon of wanted.split(',')) if (isTokenIcon(icon)) makeSprite(icon);
    return () => { listeners.delete(listener); };
  }, [wanted]);
  return useMemo(() => {
    const ready = new Map<TokenIcon, HTMLCanvasElement>();
    for (const [icon, sprite] of sprites) if (sprite) ready.set(icon, sprite);
    return ready;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version is bumped as a sprite is made; the sprites are module state
  }, [version]);
}
