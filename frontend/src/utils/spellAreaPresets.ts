// Added for Mistwarden on 2026-12-14.
// ============================================
// What a spell's area does on the map, filled into the Spell area card when
// the spell is picked: what it does to the tokens inside (slowed, damage),
// what it does to sight (heavily obscured, magical darkness, a light), its
// difficult terrain, and for a wall spell the wall it puts up.
//
// Two sources, as #303's difficult terrain had: a table of the SRD 5.1
// spells by name, and a reading of a stored spell's own text for any other
// (an imported book's, a GM's). The table wins where it names a spell. SRD
// names only: this is a public repository.
//
// The table also gives an area to the SRD spells whose text names one the
// seed's parser (backend services/spellAreaText.ts) leaves out: the walls,
// the auras around the caster, the light a spell sheds.
// ============================================

import type { AreaDamageWhen, AreaEffect, AreaElement } from '@/constants/areaLimits';
import type { SpellArea } from '@/types/spells';
import type { DamageType } from '@/utils/rules/effects/model';
import type { AbilityKey } from '@/utils/rules/fifthEdition';

/** What an area keeps for sight or for the tokens inside: AREA_EFFECTS less the ones only a hand sets (difficult, protection). */
export type PresetEffect = Extract<AreaEffect, 'none' | 'slowed' | 'damage' | 'heavilyObscured' | 'magicalDarkness' | 'light' | 'dimLight'>;

/** What a sight effect is called where the card names it. */
export const SIGHT_EFFECTS: ReadonlySet<PresetEffect> = new Set(['heavilyObscured', 'magicalDarkness', 'light', 'dimLight']);

/**
 * The damaging side of a wall (Wall of Fire): a trigger along the wall, `depthFt` deep, on the side to the right
 * of the direction the wall is aimed (map/spellWalls.ts burningSideArea).
 */
export interface BurningSide {
  depthFt: number;
  damage: string;
  damageType: DamageType;
  saveAbility: AbilityKey;
}

/** A wall spell's wall: the DM's line blocks sight, movement or both (areaGeometry.ts areaWalls). */
export interface PresetWall {
  blocksSight: boolean;
  blocksMovement: boolean;
  burningSide?: BurningSide;
}

export interface SpellAreaPreset {
  /** What it does: left out, the spell's dice decide (damage where it has some). */
  effect?: PresetEffect;
  /** Its squares cost double to move into. */
  difficult?: boolean;
  /** Feet each foot inside costs, more than difficult terrain's 2 (Plant Growth, Wall of Thorns: 4). Goes with `difficult`. */
  movementCost?: number;
  /** When its dice are dealt, where not on entering and at a turn's start: per 5 ft moved inside (Spike Growth), at a turn's end within reach (Flaming Sphere). */
  damageWhen?: Exclude<AreaDamageWhen, 'enter'>;
  /** The area, for a spell whose stored one is empty. */
  area?: SpellArea;
  /**
   * Dice the area deals, in place of the first the spell's text names; null: none, where that first roll is not the
   * area's (Web's burning, Wind Wall's gust as it appears).
   */
  damage?: { dice: string; type: DamageType; save: AbilityKey | null } | null;
  wall?: PresetWall;
  /** Its look, for a spell stored without an area, which the seed gives none (backend services/spellSeed.ts). */
  element?: AreaElement;
  /**
   * A light each token in the area sheds while it lasts (Faerie Fire's outline): placed by the DM's placement as an
   * area of this effect and radius following each token (map/spellLights.ts), on the area's clock.
   */
  tokenLight?: TokenLight;
}

/** A light a spell puts on the tokens in its area: `light` bright to `sizeFt` and dim as far again, `dimLight` dim to it. */
export interface TokenLight {
  effect: Extract<PresetEffect, 'light' | 'dimLight'>;
  sizeFt: number;
}

const line = (sizeFt: number): SpellArea => ({ shape: 'line', sizeFt, widthFt: 5 });
const sphere = (sizeFt: number): SpellArea => ({ shape: 'sphere', sizeFt });

/**
 * The SRD 5.1 spells by name in lower case. Each name is an SRD spell
 * (__tests__/spellAreaPresets.test.ts holds them to the seed's list).
 */
export const SRD_AREA_PRESETS: Readonly<Record<string, SpellAreaPreset>> = {
  // Difficult terrain (#303's list), with what else the area does.
  // "2d4 piercing damage for every 5 feet it travels" inside; no save.
  'spike growth': { difficult: true, damageWhen: 'moved', damage: { dice: '2d4', type: 'piercing', save: null } },
  // Its 2d4 fire is the web burning, not the area.
  web: { difficult: true, effect: 'none', damage: null },
  entangle: { difficult: true },
  grease: { difficult: true },
  // "A creature moving through the area must spend 4 feet of movement for every 1 foot it moves", in a 100-foot radius.
  'plant growth': { difficult: true, movementCost: 4, area: sphere(100), effect: 'none', damage: null },
  'black tentacles': { difficult: true },
  'insect plague': { difficult: true },
  earthquake: { difficult: true },
  // Slowed: half speed inside it, and its dice at the start of a turn.
  'spirit guardians': { effect: 'slowed', area: sphere(15), element: 'radiant' },
  // Heavily obscured.
  'fog cloud': { effect: 'heavilyObscured' },
  'stinking cloud': { effect: 'heavilyObscured' },
  cloudkill: { effect: 'heavilyObscured' },
  'incendiary cloud': { effect: 'heavilyObscured' },
  'sleet storm': { effect: 'heavilyObscured', difficult: true },
  // Magical darkness: darkvision does not see into or through it (utils/visibilityRule.ts).
  darkness: { effect: 'magicalDarkness' },
  // Light: bright to the radius, dim as far again (areaGeometry.ts areaLights).
  light: { effect: 'light', area: sphere(20), element: 'radiant' },
  daylight: { effect: 'light', area: sphere(60) },
  // "Equivalent in brightness to a torch": bright 20 ft, dim 20 ft more.
  'continual flame': { effect: 'light', area: sphere(20), element: 'fire' },
  // shortcut: one light of the four it may make, dim in a 10 ft radius; place it again for each other.
  'dancing lights': { effect: 'dimLight', area: sphere(10), element: 'radiant' },
  'produce flame': { effect: 'light', area: sphere(10), element: 'fire' },
  'flame blade': { effect: 'light', area: sphere(10), element: 'fire' },
  // "Dim light fills the cylinder": its 5-foot radius; the 2d10 radiant come from the spell's dice as before.
  moonbeam: { effect: 'dimLight' },
  // "Objects and affected creatures shed dim light in a 10-foot radius": each token in the cube; the DM erases the
  // light of a creature that made its save. The cube itself only marks where it was cast.
  'faerie fire': { effect: 'none', damage: null, tokenLight: { effect: 'dimLight', sizeFt: 10 } },
  // Walls: a line, the DM's, which blocks what the spell's wall blocks. Width 5 ft, the least a line has.
  // Opaque, and the side it burns on deals its dice to what ends a turn within 10 ft (backend areaZones.ts fireWalls).
  'wall of fire': { area: line(60), element: 'fire', wall: { blocksSight: true, blocksMovement: false, burningSide: { depthFt: 10, damage: '5d8', damageType: 'fire', saveAbility: 'dex' } } },
  // Ten 10-foot panels in a row.
  'wall of stone': { area: line(100), effect: 'none', damage: null, wall: { blocksSight: true, blocksMovement: true } },
  // Invisible: it stops movement, not sight.
  'wall of force': { area: line(100), element: 'force', effect: 'none', damage: null, wall: { blocksSight: false, blocksMovement: true } },
  // Creatures and sight pass; its gust deals its dice once, as it appears, not to what is inside.
  'wind wall': { area: line(50), element: 'thunder', effect: 'none', damage: null, wall: { blocksSight: false, blocksMovement: false } },
  // The frigid air left where it breaks: 5d6 cold to a creature moving through it.
  'wall of ice': { area: line(100), element: 'cold', damage: { dice: '5d6', type: 'cold', save: 'con' }, wall: { blocksSight: true, blocksMovement: true } },
  // "For every 1 foot a creature moves through the wall, it must spend 4 feet of movement."
  'wall of thorns': { area: line(60), difficult: true, movementCost: 4, wall: { blocksSight: true, blocksMovement: false } },
  // Three-quarters cover, not a wall to sight; its space is difficult terrain.
  'blade barrier': { area: line(100), difficult: true, wall: { blocksSight: false, blocksMovement: false } },
  'prismatic wall': { area: line(90), effect: 'none', damage: null, wall: { blocksSight: true, blocksMovement: true } },
  // The caster moves it 30 ft as a bonus action (backend services/areaMove.ts); its dice meet a creature that ends its
  // turn within 5 ft of it, or that it rams. The 5 ft is its reach from its square: the sphere is drawn in the square, its 3 x 3 reach round it.
  'flaming sphere': { area: sphere(5), element: 'fire', damageWhen: 'turnEnd', damage: { dice: '2d6', type: 'fire', save: 'dex' } },
  // Areas around the caster, or of a set size, the seed's reading leaves out.
  'holy aura': { area: sphere(30) },
  // No magic works in it (services/antimagic.ts reads the spell's name); it moves with its caster.
  'antimagic field': { effect: 'none', area: sphere(10), damage: null },
  'pass without trace': { area: sphere(30) },
  hallow: { area: sphere(60) },
  forcecage: { area: { shape: 'cube', sizeFt: 20 } },
  // shortcut: one of its ten 10-foot cubes; place it again for each other.
  'fire storm': { area: { shape: 'cube', sizeFt: 10 } },
};

const nameKey = (name: string) => name.trim().toLowerCase();

/** The table's preset for a spell's name, any case; null for one it does not name. */
export function srdAreaPreset(name: string): SpellAreaPreset | null {
  return SRD_AREA_PRESETS[nameKey(name)] ?? null;
}

const n = (s: string) => parseInt(s, 10);
const plain = (text: string) => text.replace(/­/g, '').replace(/-{2,}/g, '-');

/**
 * The areas a stored text names that the seed's reading (backend services/spellAreaText.ts) does not, most particular
 * first. A wrong area is worse than none: only these plain phrases, and only what the map can draw.
 */
const AREA_RULES: Array<{ pattern: RegExp; area: (m: RegExpExecArray) => SpellArea }> = [
  // "a wall of fire up to 60 feet long", "a wall ... up to 100 feet long, 20 feet high, and 5 feet thick"
  { pattern: /\bwall\b[^.]*?\bup to (\d+) feet long/i, area: (m) => line(n(m[1])) },
  // "a wall ... made up of ten 10-foot-by-10-foot panels" (Wall of Force, Wall of Stone, Wall of Ice)
  { pattern: /\bwall\b[^.]*?\b(?:made up of |composed of )?(ten|\d+) (\d+)-foot[- ]by[- ]\d+-foot panels/i, area: (m) => line((m[1].toLowerCase() === 'ten' ? 10 : n(m[1])) * n(m[2])) },
  // "a cube 5 feet on each side"
  { pattern: /\bcube (\d+) feet on (?:a|each) side/i, area: (m) => ({ shape: 'cube', sizeFt: n(m[1])}) },
  // "up to 60 feet in radius", "a radius of 30 feet"
  { pattern: /\b(\d+) feet in radius|\bradius of (\d+) feet/i, area: (m) => sphere(n(m[1] ?? m[2])) },
  // Spirit Guardians: "around you to a distance of 15 feet"
  { pattern: /\bto a distance of (\d+) feet/i, area: (m) => sphere(n(m[1])) },
  // A light the spell sheds, which the seed's reading leaves out on purpose: "sheds bright light in a 20-foot radius"
  { pattern: /\b(?:bright|dim) light in an? (\d+)-foot radius/i, area: (m) => sphere(n(m[1])) },
];

/** Whether the map can draw it (constants/areaLimits.ts): whole feet from 5 to 500. */
const drawable = (a: SpellArea) => Number.isInteger(a.sizeFt) && a.sizeFt >= 5 && a.sizeFt <= 500;

/** The area a spell's range and text name where the seed's reading found none, or null. */
export function areaFromText(range: string | null | undefined, description: string | null | undefined): SpellArea | null {
  const text = plain(`${range ?? ''}\n${description ?? ''}`);
  let best: { index: number; area: SpellArea } | null = null;
  for (const rule of AREA_RULES) {
    const m = rule.pattern.exec(text);
    if (!m) continue;
    const area = rule.area(m);
    if (drawable(area) && (!best || m.index < best.index)) best = { index: m.index, area };
  }
  return best?.area ?? null;
}

/**
 * What a stored spell's text says its area does, as a preset: its sight
 * effect, its difficult terrain, the light it sheds, and the area it names
 * where it had none. Null where the text says none of these. Plain phrases
 * only; the dice and the save come from the server's reading
 * (services/spellMechanics.ts), as for every spell.
 */
export function presetFromText(range: string | null | undefined, description: string | null | undefined): SpellAreaPreset | null {
  const text = plain(description ?? '').replace(/\s+/g, ' ');
  const preset: SpellAreaPreset = {};
  // Magical darkness before heavily obscured: Darkness says both ("can't see through it ... magical darkness").
  if (/\bmagical darkness\b/i.test(text)) preset.effect = 'magicalDarkness';
  else if (/\b(?:area|sphere|cloud|fog|cylinder|cube)\b[^.]*\bis heavily obscured\b|\bheavily obscured\b/i.test(text)) preset.effect = 'heavilyObscured';
  else if (/\bsheds? bright light\b/i.test(text)) preset.effect = 'light';
  else if (/\bsheds? dim light\b/i.test(text)) preset.effect = 'dimLight';
  else if (/\bspeed is halved\b/i.test(text)) preset.effect = 'slowed';
  if (/\bdifficult terrain\b/i.test(text)) preset.difficult = true;
  const area = areaFromText(range, description);
  if (area) preset.area = area;
  return Object.keys(preset).length > 0 ? preset : null;
}
