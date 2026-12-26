// ============================================
// The Spell Library's spells, as the library, the AoE tool's From spell and
// a character sheet's Place area use them.
// ============================================

import { createContext } from 'react';
import type { AoEConfig } from '@/components/campaign/map/layers';
import type { AreaDamageWhen, AreaElement } from '@/constants/areaLimits';
import type { SpellArea, SpellSummary } from '@/types/spells';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import type { AbilityKey } from '@/utils/rules/fifthEdition';
import { joinedSpells } from '@/utils/rules/spellAbility';
import { materialOf } from '@/utils/rules/spellComponents';
import { damageParts, readHigherLevel } from './spellDice';
import { srdAreaPreset, type PresetEffect, type PresetWall, type SpellAreaPreset, type TokenLight } from './spellAreaPresets';

/**
 * Whose spell it is, from the most particular: a campaign's own, the
 * server's own, the server's imported from Markdown (source custom:<tag>),
 * the SRD's.
 */
export type SpellScopeName = 'campaign' | 'instance' | 'imported' | 'srd';

export const IMPORTED_SPELL_PREFIX = 'custom:';

export function spellScope(spell: Pick<SpellSummary, 'source' | 'campaignId'>): SpellScopeName {
  if (spell.campaignId) return 'campaign';
  if (spell.source === 'srd') return 'srd';
  return spell.source.startsWith(IMPORTED_SPELL_PREFIX) ? 'imported' : 'instance';
}

export const SPELL_SCOPE_LABELS: Record<SpellScopeName, string> = {
  campaign: 'Campaign',
  instance: 'Server',
  imported: 'Imported',
  srd: 'SRD 5.1',
};

/** A Library source filter's scopes before its imports (LibraryRow's ImportedSourceOptions), on Spells and Creatures. */
export const FILTER_SCOPES: SpellScopeName[] = ['campaign', 'instance', 'srd'];

const PRECEDENCE: Record<SpellScopeName, number> = { campaign: 0, instance: 1, imported: 2, srd: 3 };

type Resolvable = Pick<SpellSummary, 'name' | 'source' | 'campaignId'> & Partial<Pick<SpellSummary, 'area' | 'element'>>;

const nameKey = (name: string) => String(name ?? '').trim().toLowerCase();
const rank = (spell: Resolvable) => PRECEDENCE[spellScope(spell)];

/**
 * The spell a name means, matched in any case and ignoring spaces at
 * either end: where several share it, the campaign's own, then the
 * server's, then the server's imported, then the SRD's; among equals the
 * first listed (the server lists by name, source, id). Null when none has it.
 * With no area of its own it takes one from below (withFallbackArea).
 */
export function resolveSpellByName<T extends Resolvable>(spells: readonly T[], name: string): T | null {
  const wanted = nameKey(name);
  if (!wanted) return null;
  let best: T | null = null;
  for (const spell of spells) {
    if (nameKey(spell.name) !== wanted) continue;
    if (!best || rank(spell) < rank(best)) best = spell;
  }
  return best && withFallbackArea(best, spells);
}

/**
 * The spell as it is placed: one with no area takes the area of the most
 * particular spell of its name below it that has one (an imported summary
 * that names none, over the SRD's that does), and that one's look where it
 * has none of its own. The stored spells stay as they are.
 */
export function withFallbackArea<T extends Resolvable>(spell: T, spells: readonly T[]): T {
  if (spell.area) return spell;
  let donor: T | null = null;
  for (const other of spells) {
    if (!other.area || nameKey(other.name) !== nameKey(spell.name) || rank(other) <= rank(spell)) continue;
    if (!donor || rank(other) < rank(donor)) donor = other;
  }
  if (!donor) return spell;
  return { ...spell, area: donor.area, element: spell.element && spell.element !== 'none' ? spell.element : donor.element };
}

/** "20 ft. sphere", "100 × 5 ft. line": an area in words. */
export function areaInWords(area: SpellArea): string {
  const shape = area.shape === 'sphere' ? 'radius' : area.shape === 'cylinder' ? 'radius cylinder' : area.shape;
  return area.shape === 'line' ? `${area.sizeFt} × ${area.widthFt ?? 5} ft. line` : `${area.sizeFt} ft. ${shape}`;
}

/**
 * The range filter's kind of a spell's range as stored ("Touch", "Self (15-foot cone)", "30 feet", "Sight"):
 * touch, self, or ranged for any other. A spell with no range is none of them.
 */
export function spellRangeKind(range: string | null | undefined): 'touch' | 'self' | 'ranged' | null {
  const r = range?.trim().toLowerCase();
  if (!r) return null;
  return r.startsWith('touch') ? 'touch' : r.startsWith('self') ? 'self' : 'ranged';
}

/** A spell's range in feet from the library's words ("500 feet", "1 mile"); undefined for "Self" and the like, which the server knows for its own spells. */
export function rangeInFeet(range: string | null | undefined): number | undefined {
  const feet = /(\d[\d,]*)\s*(?:feet|foot|ft)/i.exec(range ?? '');
  if (feet) return Number(feet[1].replace(/,/g, ''));
  const miles = /(\d+)\s*miles?/i.exec(range ?? '');
  return miles ? Number(miles[1]) * 5280 : undefined;
}

/** "Cantrip", "Level 3". */
export const levelInWords = (level: number) => (level === 0 ? 'Cantrip' : `Level ${level}`);

/** What the AoE panel takes from a spell: its template, its look, its name as the label, and the spell it came from. */
export interface SpellAoE {
  config: AoEConfig;
  element: AreaElement;
  label: string;
  /** The library spell; null for an item's own area (Caltrops). */
  spellId: string | null;
  /** What a placed area keeps of the spell, where the library says (Mistwarden p04). Left out by a caller that has only the area. */
  zone?: SpellZone;
  /** What the Spell area card's From spell field shows of it: its level, school, and short facts ("15 ft", "10 min"). */
  about?: { level: number; school: string | null; parts: string[] };
  /** Its squares are difficult terrain while it lasts (DIFFICULT_TERRAIN_SPELLS); the card's switch starts here. */
  difficult?: boolean;
  /** Feet each foot inside costs, more than difficult terrain's 2 (Plant Growth: 4; utils/spellAreaPresets.ts). */
  movementCost?: number;
  /** The spell needs concentration: the card asks whose concentration holds the area (backend services/areaConcentration.ts). */
  concentration?: boolean;
  /** A wall spell's wall (utils/spellAreaPresets.ts): the DM's line blocks what it blocks; Wall of Fire's burning side is a trigger beside it. */
  wall?: PresetWall;
  /** Placed from an inventory item (utils/itemAreas.ts): the card's From item shows its symbol, name, meta line and note. */
  fromItem?: { name: string; parts: string[]; symbol: { src: string; ring: string }; hint: string };
  /** A light the spell puts on each token in its area (Faerie Fire, utils/spellAreaPresets.ts), placed by the DM (map/spellLights.ts). */
  tokenLight?: TokenLight;
  /** Whose cast this is (a character id): their concentration holds the area (the target bar's Place area). */
  casterId?: string;
}

/**
 * The SRD 5.1 spells whose area is difficult terrain while it lasts: the Spell
 * area card's Difficult terrain starts on for them (services/movement.ts counts it).
 */
export const DIFFICULT_TERRAIN_SPELLS: ReadonlySet<string> = new Set(['spike growth', 'web', 'entangle', 'grease', 'plant growth']);

/** A placed area's clock, dice and save, from its spell. */
export interface SpellZone {
  /** Rounds it lasts on the round clock; null for a spell without a clock (instantaneous, until dispelled). */
  rounds: number | null;
  /** The first damage entry's dice ("3d8") and type, which the area deals to a creature in it. */
  damage: string | null;
  damageType: DamageType | null;
  saveAbility: AbilityKey | null;
  /** The DC, where the source has its own (a wand's); a spell's own is its caster's. */
  saveDc?: number;
  /**
   * What it does to the tokens inside or to sight, where the spell says (utils/spellAreaPresets.ts): Fog Cloud heavily
   * obscured, Darkness magical darkness, Light a light. Left out, its dice decide: damage where it has some.
   */
  effect?: PresetEffect;
  /** When the dice are dealt where not on entering and at a turn's start (utils/spellAreaPresets.ts): Spike Growth, Flaming Sphere. */
  damageWhen?: Exclude<AreaDamageWhen, 'enter'>;
}

const ROUNDS_PER: Record<string, number> = { round: 1, minute: 10, hour: 600, day: 14400 };

/** A spell's duration on the round clock ("Concentration, up to 10 minutes" is 100); null for one without a number (instantaneous, until dispelled). */
export function durationRounds(duration: string | null | undefined): number | null {
  const read = (duration ?? '').toLowerCase().match(/(\d+)\s*(round|minute|hour|day)s?/);
  return read ? Number(read[1]) * ROUNDS_PER[read[2]] : null;
}

/** A spell's duration, short for a meta line: "10 min", "8 hours", "1 round", "Until used", "Instant". */
export function durationInBrief(duration: string | null | undefined): string | null {
  const text = (duration ?? '').toLowerCase();
  const read = text.match(/(\d+)\s*(round|minute|hour|day)s?/);
  if (read) return read[2] === 'minute' ? `${read[1]} min` : `${read[1]} ${read[2]}${read[1] === '1' ? '' : 's'}`;
  if (text.includes('triggered')) return 'Until used';
  if (text.includes('until dispelled')) return 'Until ended';
  if (text.includes('instant')) return 'Instant';
  return null;
}

/** A spell's area short, for a meta line: "15 ft" (a radius), "60 ft cone", "100 ft line", "10 ft cube". */
export function areaInBrief(area: SpellArea): string {
  return area.shape === 'sphere' || area.shape === 'cylinder' ? `${area.sizeFt} ft` : `${area.sizeFt} ft ${area.shape}`;
}

/** A placed area's rounds in words for a meta line: "8 rounds", "9 min", "2 hours". */
export function roundsInWords(rounds: number): string {
  if (rounds >= 600 && rounds % 600 === 0) return `${rounds / 600} ${rounds === 600 ? 'hour' : 'hours'}`;
  if (rounds >= 10 && rounds % 10 === 0) return `${rounds / 10} min`;
  return `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
}

/** The area a spell is placed with: its own, else the one its SRD preset names (utils/spellAreaPresets.ts), else none. */
export function placedArea(spell: Pick<SpellSummary, 'name' | 'area'>): SpellArea | null {
  return spell.area ?? srdAreaPreset(spell.name)?.area ?? null;
}

/**
 * The AoE panel's settings for a spell with an area; null for one without. `preset` is what its area does
 * (utils/spellAreaPresets.ts): by default the SRD table's for its name; a stored text's reading where the table has none.
 */
export function spellAoE(
  spell: Pick<SpellSummary, 'id' | 'name' | 'area' | 'element'> & Partial<Pick<SpellSummary, 'level' | 'school' | 'duration' | 'damage' | 'saveAbility' | 'concentration'>>,
  preset: SpellAreaPreset | null = srdAreaPreset(spell.name),
): SpellAoE | null {
  const area = spell.area ?? preset?.area ?? null;
  if (!area) return null;
  const { shape, sizeFt, widthFt } = area;
  const [hit] = damageParts(spell.damage);
  const type = hit?.type.toLowerCase();
  // An instantaneous spell's dice are dealt by the cast: its area is a template and deals none to what walks in later or starts a turn there.
  const instant = durationInBrief(spell.duration) === 'Instant';
  // A preset's dice replace the spell's first roll; a preset's null means the area deals none.
  const dice = instant ? null : preset?.damage !== undefined
    ? preset.damage && { expression: preset.damage.dice, type: preset.damage.type as string }
    : hit && { expression: hit.expression, type: type ?? '' };
  // The library's "wisdom" is the rules' "wis".
  const save = instant ? null : preset?.damage !== undefined ? preset.damage?.save ?? null : spell.saveAbility ? spell.saveAbility.slice(0, 3) as AbilityKey : null;
  return {
    config: shape === 'line' ? { shape, sizeFt, widthFt: widthFt ?? 5 } : { shape, sizeFt },
    element: spell.element !== 'none' ? spell.element : preset?.element ?? 'none',
    label: spell.name,
    spellId: spell.id,
    difficult: DIFFICULT_TERRAIN_SPELLS.has(spell.name.trim().toLowerCase()) || preset?.difficult === true,
    ...(preset?.wall && { wall: preset.wall }),
    ...(preset?.movementCost && { movementCost: preset.movementCost }),
    ...(spell.concentration && { concentration: true }),
    ...(preset?.tokenLight && { tokenLight: preset.tokenLight }),
    zone: {
      rounds: durationRounds(spell.duration),
      damage: dice ? dice.expression : null,
      damageType: dice && (DAMAGE_TYPES as readonly string[]).includes(dice.type) ? dice.type as DamageType : null,
      saveAbility: save,
      ...(preset?.effect && { effect: preset.effect }),
      ...(preset?.damageWhen && { damageWhen: preset.damageWhen }),
    },
    ...(spell.level !== undefined && {
      about: { level: spell.level, school: spell.school ?? null, parts: [areaInBrief(area), durationInBrief(spell.duration)].filter((p): p is string => !!p) },
    }),
  };
}

/** Sent on `window` by a sheet's Place area: the map's AoE tool opens with it (detail: SpellAoE). */
export const PLACE_SPELL_AREA_EVENT = 'mistwarden:place-spell-area';

export function requestSpellArea(aoe: SpellAoE): void {
  window.dispatchEvent(new CustomEvent<SpellAoE>(PLACE_SPELL_AREA_EVENT, { detail: aoe }));
}

/**
 * The campaign whose map a sheet's Place area places on, while the campaign
 * page shows one; null anywhere else (the Characters page), where the button
 * is not shown.
 */
export const SpellAreaCampaign = createContext<string | null>(null);

/**
 * A spell's description without its higher-level paragraph, bold or not ("At Higher Levels." of SRD 5.1, "Using a Higher-Level Spell Slot."
 * or "Cantrip Upgrade." of 5.2): a sheet that says it in a line of its own shows the description without it. Capitals only, so prose that says
 * "at higher levels" in passing keeps its words (as the server's spellMechanics.ts reads them).
 */
export function withoutHigherLevels(description: string): string {
  const at = /[*_]*\s*(?:At Higher Levels|Using a Higher-Level Spell Slot|Cantrip Upgrade)\.?\s*[*_]*/.exec(description);
  return (at ? description.slice(0, at.index) : description).trimEnd();
}

/** The higher-level paragraph of a description (withoutHigherLevels' other half), without its heading and Markdown marks; null where it has none. */
export function higherLevelsText(description: string | null | undefined): string | null {
  const text = description ?? '';
  const at = /[*_]*\s*(?:At Higher Levels|Using a Higher-Level Spell Slot|Cantrip Upgrade)\.?\s*[*_]*/.exec(text);
  if (!at) return null;
  const rest = text.slice(at.index + at[0].length).replace(/[*_]+/g, '').replace(/\s+/g, ' ').trim();
  return rest || null;
}

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/**
 * Whether a sheet's own higher-levels line (the Upcast line, a cantrip's growth line) says everything the description's higher-level
 * `paragraph` does, so the description may leave the paragraph out. It does when the line is the paragraph's own words, or when the
 * paragraph states one change only (one sentence, nothing joined with "and", "or" or ";" after the SRD 5.1 lead-in "When you cast this
 * spell using a spell slot of 4th level or higher,") and names the `amount` the line was parsed from ("1d6", "10", 1 dart: "one").
 * Anything more (Hold Person's "within 30 feet of each other", Armor of Agathys' hit points and damage) keeps the paragraph.
 */
export function lineCoversHigherLevels(paragraph: string, line: string, amount: string | number | null): boolean {
  const words = (text: string) => text.replace(/[*_]+/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const said = words(paragraph);
  if (!said) return true;
  if (words(line).endsWith(said)) return true;
  if (amount === null || amount === '') return false;
  const change = said.replace(/^when you cast this spell using an? (?:spell )?slot of \w+ level or higher,\s*/, '');
  const sentences = change.split(/[.!?](?:\s|$)/).filter((part) => part.trim());
  // A cantrip's "levels 5 (2d10), 11 (3d10), and 17 (4d10)" is one change: its list and asides join nothing.
  const joins = change.replace(/\([^)]*\)/g, '').replace(/\b\d+(?:st|nd|rd|th)?(?:\s*,\s*(?:and\s+)?\d+(?:st|nd|rd|th)?)+/g, 'n');
  if (sentences.length !== 1 || /\b(?:and|or|also)\b|;/.test(joins)) return false;
  const named = String(amount).toLowerCase();
  const word = Object.entries(COUNT_WORDS).find(([, n]) => String(n) === named)?.[0];
  return [named, word].some((form) => !!form && new RegExp(String.raw`(?<!\w)${form}(?!\w)`).test(change));
}

/**
 * More creatures per slot level, read from a higher-level paragraph ("you can target one additional humanoid for each slot level above 2nd").
 * The server's spell parser (spellMechanics.ts) has no field for it; this reads the words the SRD uses.
 * shortcut: read from the text on the client; a parsed field replaces it once the server's parser has one.
 */
export function readTargetScaling(text: string | null | undefined): { per: number; kind: string } | null {
  const match = /\b(one|two|three|\d+)\s+(?:additional|more)\s+([a-z]+?)s?\s+for\s+each\s+(?:spell\s+)?slot\s+levels?\s+above/i.exec(text ?? '');
  if (!match) return null;
  const per = COUNT_WORDS[match[1].toLowerCase()] ?? Number(match[1]);
  return per > 0 ? { per, kind: match[2].toLowerCase() } : null;
}

/** Whether the spell is on this class's spell list ("Wizard", any case). A spell with no list recorded is on none: the lists come from the SRD seed and an import's Classes field. */
export const spellOnClassList = (spell: Pick<SpellSummary, 'classes'>, className: string): boolean =>
  (spell.classes ?? []).some((c) => c.toLowerCase() === className.trim().toLowerCase());

/** A spell a picker offers for a class; `feature` marks one a feature of the character adds to the class's list ("Expanded Spell List"). */
export interface ClassListSpell<S> { spell: S; feature?: string }

/**
 * The spells a character may learn or prepare for `className`: those on the class's list up to `maxLevel`, and those a feature of the
 * sheet adds to it (rules/spellAbility.ts joinedSpells), marked with the feature's name. For a level-up, `sheet` is the sheet after it,
 * so a subclass chosen now counts. Library order.
 */
export function classListSpells<S extends Pick<SpellSummary, 'name' | 'level' | 'classes'>>(spells: readonly S[], className: string, sheet: unknown, maxLevel = 9): ClassListSpell<S>[] {
  const lower = (s: string) => s.trim().toLowerCase();
  const joined = new Map(joinedSpells(sheet).filter((j) => j.classes.some((c) => lower(c) === lower(className))).map((j) => [lower(j.name), j.feature]));
  return spells.flatMap((spell): ClassListSpell<S>[] => {
    if (spell.level > maxLevel) return [];
    if (spellOnClassList(spell, className)) return [{ spell }];
    const feature = joined.get(lower(spell.name));
    return feature ? [{ spell, feature }] : [];
  });
}

/**
 * The spells a class's picker offers, by id: its list, what the sheet's features add to it, and the spells on no list.
 * Undefined, for everything, where no spell names the class (one of the player's own), whatever its features add.
 */
export function classPickerIds(spells: ReadonlyArray<{ id: string; name: string; level: number; classes?: string[] | null }>, className: string, sheet: unknown): Set<string> | undefined {
  const list = spells.map((s) => ({ ...s, classes: s.classes ?? [] }));
  if (!list.some((s) => spellOnClassList(s, className))) return undefined;
  return new Set([...classListSpells(list, className, sheet).map((x) => x.spell.id), ...list.filter((s) => !s.classes.length).map((s) => s.id)]);
}

/**
 * How many of `kind` a spell's own text (without its higher-level paragraph) starts with: "up to three creatures" (Bless) is 3, "a humanoid"
 * (Hold Person) 1; null where the text says neither, so a count is never guessed.
 */
export function readTargetBase(text: string | null | undefined, kind: string): number | null {
  if (!/^[a-z]+$/i.test(kind)) return null;
  const upTo = new RegExp(String.raw`\bup\s+to\s+(one|two|three|four|five|six|\d+)\s+${kind}s?\b`, 'i').exec(text ?? '');
  if (upTo) return COUNT_WORDS[upTo[1].toLowerCase()] ?? Number(upTo[1]);
  // Acid Splash: "one creature within range, or choose two creatures".
  if (new RegExp(String.raw`\bor\s+(?:choose\s+)?two\s+${kind}s\b`, 'i').test(text ?? '')) return 2;
  return new RegExp(String.raw`\ban?\s+${kind}\b`, 'i').test(text ?? '') ? 1 : null;
}

/** How many creatures a spell takes, for the target choice; null: one, or the text does not say. `innate` does not scale. */
export function spellAimTargets(description: string, innate?: boolean): { base: number; per: number } | null {
  const more = innate ? null : readTargetScaling(higherLevelsText(description));
  const count = readTargetBase(withoutHigherLevels(description), more?.kind ?? 'creature') ?? (more ? 1 : 0);
  return more || count > 1 ? { base: count, per: more?.per ?? 0 } : null;
}

/** A component line's letters and its material: "V, S, M (a feather)" is "V, S, M" and "a feather". The material is read as a cast reads it (rules/spellComponents.ts); a line it is not alone in stays whole. */
export function splitComponents(line: string | null | undefined): { components: string; material: string } {
  const whole = line ?? '';
  const open = whole.indexOf('(');
  const text = materialOf(whole)?.text;
  return text && whole.trimEnd().endsWith(')') ? { components: whole.slice(0, open).trim(), material: text } : { components: whole, material: '' };
}

/** The line the server stores: the material in parentheses after the letters, with the M it needs. */
export function joinComponents(components: string, material: string): string {
  const line = components.trim();
  const text = material.trim();
  if (!text) return line;
  // Parentheses typed into the letters' field are the material too.
  const typed = splitComponents(line);
  if (typed.material) return `${typed.components} (${typed.material}, ${text})`;
  return `${materialOf(line) ? line : [line, 'M'].filter(Boolean).join(', ')} (${text})`;
}

/** What the library says of a spell above its level or, for a cantrip, as the character grows: the dice, or its text when it is not dice. */
// The ordinal is written out below: importing sheetMechanics (levelName) here closes an import cycle.
export function higherLevelLine(spell: { level: number }, higherLevel: string | null | undefined): string | null {
  const text = (higherLevel ?? '').trim();
  if (!text) return null;
  const step = readHigherLevel(text);
  if (!step) return `At higher levels: ${text}`;
  if (step.kind === 'cantrip') return spell.level === 0 ? `Damage grows by ${step.dice === 'die' ? 'one die' : step.dice} at levels 5, 11 and 17` : null;
  // Uneven steps: the spell's own paragraph says them.
  if (step.kind === 'steps') return null;
  return spell.level > 0 ? `At higher levels: +${step.dice} per ${step.every === 2 ? 'two slot levels' : 'slot level'} above ${spell.level}${['th', 'st', 'nd', 'rd'][spell.level] ?? 'th'}` : null;
}
