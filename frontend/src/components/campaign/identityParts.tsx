// Added for Mistwarden on 2026-12-26.
// The parts of a "who" line with their symbols (rules §5): a character's species and each class with its level, a creature's
// size and type and its challenge rating. The sheet's head and every list of characters draw them from here. The parts go into
// a `.parts-line > .library-row-parts`, which puts the hairlines between them.

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { InlineGlyph, OriginGlyph } from '@/components/campaign/OptionIcon';
import { ELEMENT_SYMBOLS } from '@/components/ui/nameSymbol';
import Tooltip from '@/components/ui/Tooltip';
import { useOriginSymbol } from '@/hooks/useOriginSymbol';
import { optionSymbol } from '@/utils/optionIcons';

export interface Identity {
  species?: string;
  classes: ReadonlyArray<{ name?: string; level?: number; subclass?: string }>;
  alignment?: string;
  /** Where the library's species pick their drawing. */
  campaignId?: string | null;
}

/** "Fighter 3 / Wizard 2" typed by hand is one class line: its symbol is the first one's. */
const symbolName = (name: string) => name.replace(/\d+/g, '').split('/')[0]!.trim();

function ClassMark({ name, children }: { name: string; children: string }) {
  return <OriginGlyph kind="class" name={symbolName(name)}>{children}</OriginGlyph>;
}

function Species({ name, campaignId }: { name: string; campaignId: string | null }) {
  const origin = useOriginSymbol(campaignId);
  return <OriginGlyph kind="species" name={name} symbol={origin('species', name)}>{name}</OriginGlyph>;
}

/** Many classes: symbol and level only, the highest first. A hover or a press says the names; lifted over a row's covering control. */
function ManyClasses({ classes }: { classes: Array<{ name: string; level?: number }> }) {
  const sorted = [...classes].sort((a, b) => (b.level ?? 0) - (a.level ?? 0));
  return (
    // In a row's label the press must not choose the row.
    <span onClick={(e) => e.preventDefault()} className="contents">
    <Tooltip
      tap
      float
      side="bottom"
      className="relative z-10 flex! cursor-pointer flex-wrap gap-x-3 gap-y-2.5 pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:-inset-y-[1.0625rem] pointer-coarse:before:content-['']"
      content={sorted.map((c) => <span key={c.name} className="block py-0.5 leading-5"><ClassMark name={c.name}>{[c.name, c.level].filter(Boolean).join(' ')}</ClassMark></span>)}
    >
      <span className="sr-only">{sorted.map((c) => [c.name, c.level].filter(Boolean).join(' ')).join(', ')}</span>
      {sorted.map((c) => <span key={c.name} aria-hidden="true" className="[text-box:trim-both_cap_alphabetic]"><ClassMark name={c.name}>{String(c.level ?? '')}</ClassMark></span>)}
    </Tooltip>
    </span>
  );
}

/** A character's parts. From `compactFrom` classes on they are symbol and level only (4 in the head, 3 in a list's one line). */
export function identityParts({ species, classes, alignment, campaignId = null }: Identity, compactFrom = 4): ReactNode[] {
  const named = (classes ?? []).filter((c): c is { name: string; level?: number; subclass?: string } => !!c.name?.trim());
  return [
    species?.trim() && <Species name={species} campaignId={campaignId} />,
    ...(named.length >= compactFrom
      ? [<ManyClasses classes={named} />]
      : (classes ?? []).map((c) => (c.name
        ? <><ClassMark name={c.name}>{[c.name, c.level].filter(Boolean).join('\u00a0')}</ClassMark>{c.subclass && ` (${c.subclass})`}</>
        : c.level))),
    alignment?.trim(),
  ].filter(Boolean);
}

const TYPES: Readonly<Record<string, string>> = {
  aberration: 'aberrations', beast: 'beasts', celestial: 'celestials', construct: 'constructs', dragon: 'dragons', elemental: 'elementals',
  fey: 'fey', fiend: 'fiends', giant: 'giants', humanoid: 'humanoids', monstrosity: 'monstrosities', ooze: 'oozes', plant: 'plants', undead: 'undead',
};
// The size word first, or the type alone: a creature's name ("Giant Ape") is no type.
const SIZED = new RegExp(`^(?:(?:swarm of )?(?:tiny|small|medium|large|huge|gargantuan)\\s+(${Object.keys(TYPES).join('|')})|(${Object.keys(TYPES).join('|')})$)`, 'i');

/** How far each type drawing's ink stands inside its box, left and right, as fractions of its width (measured from the files). */
const TYPE_INK: Record<string, [number, number]> = {
  aberrations: [0.039, 0.042], beasts: [0.033, 0.031], celestials: [0.05, 0.033], constructs: [0.038, 0.036], dragons: [0.037, 0.037], elementals: [0.038, 0.032], fey: [0.057, 0.056],
  fiends: [0.083, 0.076], giants: [0.089, 0.089], monstrosities: [0.048, 0.044], oozes: [0.041, 0.041], plants: [0.066, 0.079], undead: [0.039, 0.044], humanoids: [0.134, 0.134],
};

/** The drawing of the creature type in "Huge dragon", the Ranger's Favored Enemy ones. */
export function creatureTypeSymbol(text: string): { src: string; ink: [number, number] } | undefined {
  const found = SIZED.exec(text.trim());
  const type = (found?.[1] ?? found?.[2])?.toLowerCase();
  const src = type ? optionSymbol('favored enemy', TYPES[type]!)?.src : undefined;
  return src ? { src, ink: TYPE_INK[TYPES[type!]!]! } : undefined;
}

/** A creature's parts: its type behind the type's symbol, the challenge rating behind the gauge. */
export function creatureParts(parts: readonly string[]): ReactNode[] {
  return parts.map((part) => {
    const type = creatureTypeSymbol(part);
    if (type) return <InlineGlyph {...type}>{part}</InlineGlyph>;
    return /^CR /.test(part) ? <InlineGlyph icon={ELEMENT_SYMBOLS.challenge as LucideIcon}>{part}</InlineGlyph> : part;
  });
}
