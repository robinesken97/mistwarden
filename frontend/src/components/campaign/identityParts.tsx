// Added for Mistwarden on 2026-12-26.
// The parts of a "who" line with their symbols (rules §5): a character's species and each class with its level, a creature's
// size and type and its challenge rating. The sheet's head and every list of characters draw them from here. The parts go into
// a `.parts-line > .library-row-parts`, which puts the hairlines between them.

import type { ReactNode } from 'react';
import { OriginGlyph } from '@/components/campaign/OptionIcon';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { elementSymbol } from '@/components/ui/nameSymbol';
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

/** Many classes: symbol and level only, the highest first. A hover or a press says the names. */
function ManyClasses({ classes }: { classes: Array<{ name: string; level?: number }> }) {
  const sorted = [...classes].sort((a, b) => (b.level ?? 0) - (a.level ?? 0));
  return (
    <Tooltip
      tap
      side="bottom"
      className="flex! flex-wrap gap-x-3 gap-y-2.5"
      content={sorted.map((c) => <span key={c.name} className="block py-0.5 leading-5"><ClassMark name={c.name}>{[c.name, c.level].filter(Boolean).join(' ')}</ClassMark></span>)}
    >
      <span className="sr-only">{sorted.map((c) => [c.name, c.level].filter(Boolean).join(' ')).join(', ')}</span>
      {sorted.map((c) => <span key={c.name} aria-hidden="true" className="[text-box:trim-both_cap_alphabetic]"><ClassMark name={c.name}>{String(c.level ?? '')}</ClassMark></span>)}
    </Tooltip>
  );
}

/** A character's parts. From `compactFrom` classes on they are symbol and level only (4 in the head, 3 in a list's one line). */
export function identityParts({ species, classes, alignment, campaignId = null }: Identity, compactFrom = 4): ReactNode[] {
  const named = classes.filter((c): c is { name: string; level?: number; subclass?: string } => !!c.name?.trim());
  return [
    species?.trim() && <Species name={species} campaignId={campaignId} />,
    ...(named.length >= compactFrom
      ? [<ManyClasses classes={named} />]
      : classes.map((c) => (c.name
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

/** The drawing of the creature type in "Huge dragon", the Ranger's Favored Enemy ones. */
export function creatureTypeSymbol(text: string): string | undefined {
  const found = SIZED.exec(text.trim());
  const type = (found?.[1] ?? found?.[2])?.toLowerCase();
  return type ? optionSymbol('favored enemy', TYPES[type]!)?.src : undefined;
}

/** A creature's parts: its type behind the type's symbol, the challenge rating behind the gauge. */
export function creatureParts(parts: readonly string[]): ReactNode[] {
  return parts.map((part) => {
    const src = creatureTypeSymbol(part);
    const mark = src ? <SymbolGlyph src={src} className="inline-block size-4.5 align-[calc(.5cap-.5625rem)]" /> : /^CR /.test(part) ? <span className="inline-block align-[calc(.5cap-.5625rem)]">{elementSymbol('challenge', 18, 'block')}</span> : null;
    return mark ? <><span className="mr-1.5">{mark}</span>{part}</> : part;
  });
}
