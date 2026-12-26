// Added for Mistwarden on 2026-12-25.
/** Symbols and separated parts on the printed sheet (styles/print.css). */

import { Fragment, createElement, type ReactNode } from 'react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import { weaponFactIcon } from '@/components/ui/TermParts';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { readDamageType } from '@/utils/rules/effects/res';

// The library drawings, inline: they print black and stay vectors, which a CSS mask (the screen's SymbolGlyph) or an <img> filter would not.
const RAW = import.meta.glob(['../../../../assets/library-icons/*.svg', '../../../../assets/dice/d20-20.svg', '../../../sheet/tab-sheet/fight/sword.svg'], { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const URLS = import.meta.glob(['../../../../assets/library-icons/*.svg', '../../../../assets/dice/d20-20.svg', '../../../sheet/tab-sheet/fight/sword.svg'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const BY_URL = new Map(Object.entries(URLS).map(([path, url]) => [url, RAW[path]!.replace(/#fff\b/g, 'currentColor').replace(/>\s+</g, '><').trim()]));
const BY_NAME = new Map(Object.entries(URLS).map(([path, url]) => [path.split('/').pop()!.replace('.svg', ''), BY_URL.get(url)!]));

/** A drawing by its file name, placed at x/y with a side of `size`, to stand inside another SVG (PrintArt). */
export function placedDrawing(name: string, x: number, y: number, size: number): string {
  return (BY_NAME.get(name) ?? '').replace(/^.*?(<svg)([^>]*>)/s, (_, svg: string, rest: string) => `${svg} x="${x}" y="${y}" width="${size}" height="${size}"${rest.replace(/ (width|height)="[^"]*"/g, '')}`);
}

/** A symbol before its word; hidden from screen readers, which read the word. */
export function Ico({ children }: { children: ReactNode }) {
  return <span className="pp-ico" aria-hidden="true">{children}</span>;
}

/** How much of its box a symbol's ink takes, on its larger side. */
const INK_SHARE = 0.9;

/**
 * Every symbol under `root` at one size by eye: the drawings leave unlike air in
 * their boxes, so each view box is set round its ink. A stroke keeps its width.
 */
export function evenSymbols(root: ParentNode): void {
  for (const svg of root.querySelectorAll<SVGSVGElement>('.pp-ico svg:not([data-even]), svg.lucide:not([data-even])')) {
    const ink = typeof svg.getBBox === 'function' ? svg.getBBox() : undefined;
    const width = svg.viewBox?.baseVal?.width;
    if (!ink || !width || !(ink.width || ink.height)) continue;
    const { stroke, strokeWidth } = getComputedStyle(svg);
    const pen = stroke && stroke !== 'none' ? parseFloat(strokeWidth) || 0 : 0;
    const side = (Math.max(ink.width, ink.height) + pen) / INK_SHARE;
    if (pen) svg.style.strokeWidth = String((pen * side) / width);
    svg.setAttribute('viewBox', `${ink.x + (ink.width - side) / 2} ${ink.y + (ink.height - side) / 2} ${side} ${side}`);
    svg.setAttribute('data-even', '');
  }
}

/** A library drawing by the URL the app's symbol helpers give (utils/libraryRowContent). */
export function PrintPicture({ src }: { src: string | undefined }) {
  const svg = src ? BY_URL.get(src) : undefined;
  return svg ? <span className="pp-ico" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} /> : null;
}

/** Parts of one line, set apart by short vertical hairlines; what is false or empty is left out. */
export function Parts({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <span className="pp-parts">
      {parts.filter(Boolean).map((part, i) => <Fragment key={i}><span>{part}</span>{' '}</Fragment>)}
    </span>
  );
}

const ABILITY_KEYS = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const;

/** An ability as the app writes it: its symbol and three letters; a word that names none stays as it is. */
export function Ability({ name }: { name: string }) {
  const short = name.trim().slice(0, 3).toLowerCase();
  const key = ABILITY_KEYS[short as keyof typeof ABILITY_KEYS];
  return key ? <><Ico><AbilityIcon ability={key} /></Ico>{short.toUpperCase()}</> : <>{name || '—'}</>;
}

/** Empty circles to tick by hand, one per use, slot or save; `label` says what they count. */
export function Circles({ count, label }: { count: number; label: string }) {
  return (
    <span className="pp-circles" role="img" aria-label={`${count} ${label}`}>
      {Array.from({ length: count }, (_, i) => <i key={i} />)}
    </span>
  );
}

/** The type whose symbol says it all behind the dice; undefined where the word has to stand: a damage typed as words, or a type of the table's own. */
export const symbolType = (roll?: string, type?: string) => (roll && diceExpressionProblem(roll) === null ? readDamageType(type) ?? undefined : undefined);

/** The dice as the app writes them, the damage type's symbol behind them; on paper its word stays, a tooltip does not print. */
export function Damage({ roll, type, named = false }: { roll?: string; type?: string; /** The type's word beside its symbol too, for a list with no legend. */ named?: boolean }) {
  const dice = !!roll && diceExpressionProblem(roll) === null;
  return (
    <span className={dice || !roll ? 'pp-one' : undefined}>
      {/* A damage typed as words ("1d8 (1d10 two-handed)") prints as it stands, and may break. */}
      {roll && (dice ? <DiceTerm groups={[{ expression: roll, type: readDamageType(type) }]} size={12} tap={false} /> : roll)}
      {type && (named || !symbolType(roll, type)) && <>{roll && ' '}{type}</>}
    </span>
  );
}

/** A weapon property's symbol, the app's own (ui/TermParts WEAPON_FACTS). */
export function FactIcon({ word }: { word: string }) {
  const icon = weaponFactIcon(word);
  return typeof icon === 'string' ? <PrintPicture src={icon} /> : icon ? <Ico>{createElement(icon)}</Ico> : null;
}
