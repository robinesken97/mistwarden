// Added for Mistwarden on 2026-12-12.
// ============================================
// Which line icon an Options row gets (components/campaign/OptionIcon.tsx draws
// it) and the colour of its ring. The nine SRD species have an icon each,
// found by name whatever the row's source (an imported book's "Elf" too); every
// other name has its tab's generic one. Classes keep the Library's class
// symbols (utils/libraryRowContent.ts, classPicture). The symbols of a class
// feature's options (Fighting Style, Invocations, Metamagic, ...) are below
// (choiceSymbol, 19.12.).
// ============================================

import type { ComponentType } from 'react';
import { CopyPlus, type LucideIcon } from 'lucide-react';
import { classSymbol, spellSymbol, type OptionKind } from '@/utils/libraryRowContent';
import { KIND_RING, stateRingKind } from '@/utils/spellKinds';
import { conditionState } from '@/utils/tokenStates';
import type { DamageType } from '@/utils/rules/effects/model';
import { ancestryDamageType } from '@/utils/rules/effects/res';

export const SRD_SPECIES_NAMES = ['dragonborn', 'dwarf', 'elf', 'gnome', 'half-elf', 'half-orc', 'halfling', 'human', 'tiefling'] as const;

/** The SRD's four subraces, which a sheet's race names on their own: each takes its species' icon. */
const SUBRACES: Record<string, string> = { 'high-elf': 'elf', 'hill-dwarf': 'dwarf', 'lightfoot-halfling': 'halfling', 'rock-gnome': 'gnome' };

/** An icon's key: "species:elf" for an SRD species or subrace by name, case and source aside, else the generic "species". */
export function optionIconKey(kind: OptionKind, name: string): string {
  const typed = name.trim().toLowerCase().replace(/\s+/g, '-');
  const slug = SUBRACES[typed] ?? typed;
  return kind === 'species' && (SRD_SPECIES_NAMES as readonly string[]).includes(slug) ? `${kind}:${slug}` : kind;
}

/** The ring of a tab's row: a condition's says what it does (Invisible is neither), every other kind's is grey. */
export const optionRing = (kind: OptionKind, name: string) => KIND_RING[kind === 'condition' ? stateRingKind(conditionState(name)) : 'plain'];

/** The ring of a choice's symbol: a class feature's grey, the sheet's feature rows' (FeatureGroups), so a feature's row and its picker's rows are one look. */
export const CHOICE_RING = KIND_RING.plain;


/** What the disc of a choice's option draws (components/campaign/TokenSymbol SymbolDisc): a picture, or a line icon or damage symbol in the current colour. `tint` fills the disc (a dragon's). */
export interface DiscSymbol {
  src?: string;
  /** A creature's own picture, filling the disc inside its ring; `src` stands where there is none. */
  picture?: string;
  ring: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  damage?: DamageType;
  tint?: { centre: string; edge: string; ink: string };
}

// ── The 80 options' own symbols (Robin's picks, 19.12.) ──
// A plain name is a game-icons drawing in assets/library-icons/choice-<name>.svg; `school(s)` a school's symbol, `glyph(name, s)` a spell's own drawing
// (glyph-<name>.svg, the spell-icon set) in its school's ring; `{ icon }` a line icon. Names are SRD 5.1 names; any other name keeps its class's symbol.

const PICTURES: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/library-icons/{choice,glyph}-*.svg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length), url as string]),
);

type Spec = string | { school: string } | { glyph: string; school: string } | { icon: LucideIcon };
type Own = Record<string, Spec>;
const school = (name: string): Spec => ({ school: name });
const glyph = (name: string, ring: string): Spec => ({ glyph: name, school: ring });

const FIGHTING_STYLE: Own = {
  archery: 'archery-target',
  defense: 'armor-vest',
  dueling: 'sword-brandish',
  'great weapon fighting': 'warhammer',
  protection: 'shield-opposition',
  'two-weapon fighting': 'crossed-sabres',
};

const INVOCATIONS: Own = {
  'agonizing blast': 'screaming',
  'armor of shadows': glyph('robe', 'abjuration'),
  'ascendant step': 'feather',
  'beast speech': 'parrot-head',
  'beguiling influence': 'drama-masks',
  'bewitching whispers': 'psychic-waves',
  'book of ancient secrets': 'secret-book',
  'chains of carceri': glyph('imprisoned', 'enchantment'),
  "devil's sight": 'burning-eye',
  'dreadful word': 'shouting',
  'eldritch sight': 'all-seeing-eye',
  'eldritch spear': 'barbed-spear',
  'eyes of the rune keeper': 'spectacles',
  'fiendish vigor': 'heart-bottle',
  'gaze of two minds': 'face-to-face',
  lifedrinker: 'blade-bite',
  'mask of many faces': 'carnival-mask',
  'master of myriad forms': 'chameleon-glyph',
  'minions of chaos': school('conjuration'),
  'mire the mind': 'snail',
  'misty visions': 'mirror-mirror',
  'one with shadows': 'shadow-follower',
  'otherworldly leap': 'jump-across',
  'repelling blast': 'spiky-explosion',
  'sculptor of flesh': 'chisel',
  'sign of ill omen': 'cursed-star',
  'thief of five fates': school('enchantment'),
  'thirsting blade': 'sword-spin',
  'visions of distant realms': school('divination'),
  'voice of the chain master': 'chat-bubble',
  'whispers of the grave': 'tombstone',
  'witch sight': 'warlock-eye',
};

const PACT_BOONS: Own = {
  'pact of the chain': 'imp',
  'pact of the blade': 'relic-blade',
  'pact of the tome': 'spell-book',
};

const METAMAGIC: Own = {
  'careful spell': 'heart-shield',
  'distant spell': 'telescope',
  'empowered spell': 'dice-fire',
  'extended spell': 'hourglass',
  'heightened spell': 'broken-shield',
  'quickened spell': 'stopwatch',
  'subtle spell': 'speaker-off',
  'twinned spell': { icon: CopyPlus },
};

const FAVORED_ENEMY: Own = {
  aberrations: 'eyestalk',
  beasts: 'wolf-head',
  celestials: 'angel-outfit',
  constructs: 'robot-golem',
  dragons: 'spiked-dragon-head',
  elementals: 'fire-ring',
  fey: 'fairy',
  fiends: 'imp-laugh',
  giants: 'giant',
  monstrosities: 'spiked-tentacle',
  oozes: 'slime',
  plants: 'venus-flytrap',
  undead: 'skull-crossed-bones',
  humanoids: 'cowled',
};

const NATURAL_EXPLORER: Own = {
  arctic: 'snowflake-1',
  coast: 'lighthouse',
  desert: 'desert',
  forest: 'pine-tree',
  grassland: 'high-grass',
  mountain: 'mountains',
  swamp: 'frog',
};

// Draconic Ancestry (Dragonborn) and Dragon Ancestor (Draconic Bloodline): the same ten dragons, the damage symbol (res.ts ancestryDamageType) on a disc in the dragon's colour.
const DRAGON_COLOURS: Record<string, string> = {
  black: '#7d7d88', blue: '#4f8fe0', brass: '#c9a33a', bronze: '#b07a3a', copper: '#c8754a', gold: '#e0b84f', green: '#5bbf7a', red: '#e0604f', silver: '#c0c4cc', white: '#f0efe8',
};
const DISC_BASE = '#15141c';
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (hex: string, t: number) => `#${rgb(hex).map((v, i) => Math.round(v * t + rgb(DISC_BASE)[i] * (1 - t)).toString(16).padStart(2, '0')).join('')}`;
const luminance = (hex: string) => { const [r, g, b] = rgb(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };

/** The disc of a dragon: its colour as the ring and, mixed with the disc's dark, as the fill; a dark symbol on a light fill, else white. */
function dragon(option: string): DiscSymbol | undefined {
  const colour = DRAGON_COLOURS[option];
  const damage = colour && ancestryDamageType(option);
  if (!colour || !damage) return undefined;
  const centre = mix(colour, 0.95);
  return { ring: colour, damage, tint: { centre, edge: mix(colour, 0.62), ink: luminance(centre) > 0.55 ? DISC_BASE : '#fff' } };
}

/** A choice's feature (the last part of its key: "class:ranger:favored enemy") to its options' symbols. */
const FEATURES: Record<string, Own | ((option: string) => DiscSymbol | undefined)> = {
  'fighting style': FIGHTING_STYLE, 'additional fighting style': FIGHTING_STYLE,
  'eldritch invocations': INVOCATIONS, 'pact boon': PACT_BOONS, metamagic: METAMAGIC,
  'favored enemy': FAVORED_ENEMY, 'natural explorer': NATURAL_EXPLORER, 'circle spells': NATURAL_EXPLORER,
  'draconic ancestry': dragon, 'dragon ancestor': dragon,
};

const own = (spec: Spec): DiscSymbol | undefined => {
  if (typeof spec === 'string') return PICTURES[`choice-${spec}`] ? { src: PICTURES[`choice-${spec}`], ring: CHOICE_RING } : undefined;
  if ('icon' in spec) return { icon: spec.icon, ring: CHOICE_RING };
  const ring = spellSymbol(spec.school).ring;
  return 'glyph' in spec ? (PICTURES[`glyph-${spec.glyph}`] ? { src: PICTURES[`glyph-${spec.glyph}`], ring } : undefined) : { src: spellSymbol(spec.school).src, ring };
};

/** The option's own symbol of the choice `feature` (its key, "class:warlock:eldritch invocations"), or undefined for any option of another name or another feature. */
export function optionSymbol(feature: string | undefined, option: string): DiscSymbol | undefined {
  const list = FEATURES[(feature ?? '').slice((feature ?? '').lastIndexOf(':') + 1).trim().toLowerCase()];
  const name = option.trim().toLowerCase();
  if (!list) return undefined;
  if (typeof list === 'function') return list(name);
  return Object.prototype.hasOwnProperty.call(list, name) ? own(list[name]) : undefined;
}

/** The symbol of a choice's option: its own where it has one (`optionSymbol`), else its class's (the generic class symbol where the class has none). Without an option, for the picker's title tile and the sheet's choice row: the class's. `src` is always a picture, the class's where the option's is an icon. */
export const choiceSymbol = (className: string | undefined, feature?: string, option = ''): DiscSymbol & { src: string } => ({
  src: classSymbol({ name: className ?? '' }).src, ring: CHOICE_RING, ...(option && optionSymbol(feature, option)),
});
