// Added for Mistwarden on 2026-12-16 (descriptions, second round).
// ============================================
// The symbol of every fact in the head of a rules description (spell, item, creature, class). Only what the app already has: its own glyph sets
// (ActionIcon, StateIcon, AbilityIcon, DieIcon, the sheet's skill symbols) and lucide-react, with the meaning the app already gives a lucide glyph
// where there is one (Heart: hit points, Footprints: speed, Clock: duration). `FACT_SYMBOL_CHOICES` is the list the owner approves: the symbol chosen, the
// reason, one alternative (pages/dev/descriptions/symbolSheet.tsx draws it).
// ============================================

import type { ComponentType } from 'react';
import {
  CircleDashed, Clock, Eye, FlaskConical, Footprints, Gem, Heart, Hammer, Link, Medal, Radius, Ruler, ScrollText, Scale, Scaling, Shield, Star, Sword, Timer,
  Hourglass, Zap, Sparkles, ShieldHalf, ShieldCheck, ShieldAlert, Handshake, Expand, Compass, ChevronsUp, Swords, Wrench, MoveHorizontal, Binoculars, Package, Gauge,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { DieIcon } from '@/components/ui/DieButton';
import StateIcon from '@/components/ui/StateIcon';
import AbilityIcon from '@/components/ui/AbilityIcon';

/** What a fact's symbol component takes: a lucide glyph does, so do the app's own glyph sets once wrapped. */
export type SymbolComponent = ComponentType<{ className?: string; size?: number; 'aria-hidden'?: boolean | 'true' }>;

const lucide = (Icon: LucideIcon): SymbolComponent => function FactSymbolGlyph({ className, size }) {
  return <Icon aria-hidden="true" strokeWidth={1.6} className={className} size={size} />;
};
const die = (face: 4 | 6 | 8 | 10 | 12 | 20): SymbolComponent => function FactDie({ className, size = 14 }) {
  return <DieIcon face={face} size={size} className={className} />;
};
const concentrating: SymbolComponent = function FactConcentrating({ className, size = 14 }) {
  return <StateIcon name="concentrating" size={size} className={className} />;
};

export const FACT_SYMBOLS = {
  castingTime: lucide(Timer),
  components: lucide(FlaskConical),
  duration: lucide(Clock),
  concentration: concentrating,
  ritual: function FactRitual({ className, size = 14 }) { return <StateIcon name="ritual" size={size} className={className} />; },
  area: lucide(CircleDashed),
  distance: lucide(Ruler),
  rarity: lucide(Gem),
  attunement: lucide(Link),
  armorClass: lucide(Shield),
  hitPoints: lucide(Heart),
  speed: lucide(Footprints),
  skills: lucide(Medal),
  senses: lucide(Eye),
  size: lucide(Scaling),
  alignment: lucide(Scale),
  experience: lucide(Star),
  savingThrows: lucide(ShieldCheck),
  armor: lucide(Shield),
  weapons: lucide(Sword),
  tools: lucide(Hammer),
} as const satisfies Record<string, SymbolComponent>;

/**
 * The die of a Hit Dice value ("1d10 per fighter level", "4d10+4"): the first die it names, so a value with two dice shows the first; none, or a die the app has no glyph for
 * (d100), the plain d20 look. [C]
 */
export function hitDiceSymbol(text: string): SymbolComponent {
  const size = Number(/\d*d(\d+)/i.exec(text)?.[1]);
  return die(([4, 6, 8, 10, 12] as const).find((f) => f === size) ?? 20);
}

export type FactSymbolName = keyof typeof FACT_SYMBOLS;

/** The symbols of a fact: where it stands, what the app already says with it, the alternative looked at. [C] for every pick (the owner approves new symbols). */
export const FACT_SYMBOL_CHOICES: ReadonlyArray<{ name: FactSymbolName; fact: string; where: string; alt: { label: string; symbol: SymbolComponent }; note: string }> = [
  { name: 'castingTime', fact: 'Casting time', where: 'spell', alt: { label: 'Zap', symbol: lucide(Zap) }, note: 'Timer: the time a cast takes; Zap is the paralyzed state glyph' },
  { name: 'components', fact: 'Components', where: 'spell', alt: { label: 'Package', symbol: lucide(Package) }, note: 'Flask: what you speak, make and hold' },
  { name: 'duration', fact: 'Duration', where: 'spell', alt: { label: 'Hourglass', symbol: lucide(Hourglass) }, note: 'Clock is already the Duration of a session (End session)' },
  { name: 'concentration', fact: 'Concentration', where: 'spell', alt: { label: 'Eye', symbol: lucide(Eye) }, note: 'the app\'s own concentrating glyph' },
  { name: 'ritual', fact: 'Ritual', where: 'spell', alt: { label: 'ScrollText', symbol: lucide(ScrollText) }, note: 'a circle with a five-pointed star in one line (the ritual circle); the scroll was the first pick' },
  { name: 'area', fact: 'Area', where: 'spell, and an area in a text', alt: { label: 'Radius', symbol: lucide(Radius) }, note: 'a dashed circle: the ground a spell covers (radius, cone, line, cube alike); Radius reads as a magnifier at 14 px' },
  { name: 'distance', fact: 'Distance in a text', where: 'every text', alt: { label: 'MoveHorizontal', symbol: lucide(MoveHorizontal) }, note: 'Ruler: reach, range, blindsight 10 ft, a light radius' },
  { name: 'rarity', fact: 'Rarity', where: 'item', alt: { label: 'Sparkles', symbol: lucide(Sparkles) }, note: 'Gem: a thing of worth' },
  { name: 'attunement', fact: 'Attunement', where: 'item', alt: { label: 'Handshake', symbol: lucide(Handshake) }, note: 'Link: a bond to the wearer' },
  { name: 'armorClass', fact: 'Armor Class, Armor', where: 'creature, class', alt: { label: 'ShieldHalf', symbol: lucide(ShieldHalf) }, note: 'looks like the dodging and faith glyphs, the saving throw is ShieldAlert' },
  { name: 'hitPoints', fact: 'Hit Points', where: 'creature, class', alt: { label: 'Constitution', symbol: ({ className, size = 14 }) => <AbilityIcon ability="constitution" size={size} className={className} /> }, note: 'Heart: the level-up wizard\'s Hit points; close to the Constitution heart' },
  
  { name: 'speed', fact: 'Speed', where: 'creature', alt: { label: 'Gauge', symbol: lucide(Gauge) }, note: 'Footprints: the builder\'s Speed tile; climb, swim and fly use the movement glyphs' },
  { name: 'skills', fact: 'Skills', where: 'creature, class', alt: { label: 'Star', symbol: lucide(Star) }, note: 'Medal: the sheet\'s proficiency' },
  { name: 'senses', fact: 'Senses', where: 'creature', alt: { label: 'Binoculars', symbol: lucide(Binoculars) }, note: 'Eye (Radar is Perception)' },
  { name: 'size', fact: 'Size', where: 'creature (left out while the row says it)', alt: { label: 'Expand', symbol: lucide(Expand) }, note: 'Scaling' },
  { name: 'alignment', fact: 'Alignment', where: 'creature', alt: { label: 'Compass', symbol: lucide(Compass) }, note: 'Scale: law against chaos' },
  { name: 'experience', fact: 'Experience', where: 'creature', alt: { label: 'ChevronsUp', symbol: lucide(ChevronsUp) }, note: 'Star (Medal is proficiency)' },
  { name: 'savingThrows', fact: 'Saving Throws', where: 'class', alt: { label: 'ShieldAlert', symbol: lucide(ShieldAlert) }, note: 'ShieldCheck: the builder\'s and the level-up wizard\'s Saves; the sheet\'s own is ShieldAlert' },
  { name: 'weapons', fact: 'Weapons', where: 'class', alt: { label: 'Swords', symbol: lucide(Swords) }, note: 'Sword' },
  { name: 'tools', fact: 'Tools', where: 'class', alt: { label: 'Wrench', symbol: lucide(Wrench) }, note: 'Hammer' },
];
