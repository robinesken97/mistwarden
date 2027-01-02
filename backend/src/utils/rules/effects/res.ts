// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * Resistance, immunity and vulnerability: what a creature's `resist`
 * modifiers do to one typed hit. Pure, on both sides.
 *
 * SRD 5.1, Damage Resistance and Vulnerability: resistance halves the damage
 * (rounded down), vulnerability doubles it, immunity takes it all. They are
 * applied after every other change to the damage and before temporary hit
 * points, and several instances of one kind count as one. Resistance, then
 * vulnerability, in that order: a creature with both takes half, rounded
 * down, and then double that (7 becomes 6, 8 stays 8).
 *
 * A `nonmagical` modifier (Stoneskin) holds only against damage that is not
 * magical; damage the caller does not call magical counts as nonmagical. With
 * `except` it does not hold against a silvered or an adamantine weapon either
 * (a stat block's "... from nonmagical attacks that aren't silvered").
 * One against "nonmagical attacks" (`attacks`) does not hold against damage
 * that no attack deals: a fall, or a trap that asks for a save. Stoneskin's
 * "nonmagical ... damage" does. One `fromSpells` holds only against damage
 * the caller says a spell deals.
 * Damage with no type is never changed: nothing here knows what it was.
 *
 * Also here: the effects a hand-added active effect gets by its name where it
 * lists no modifiers of its own (Rage, the SRD spells that grant a defence),
 * and the Dragonborn's resistance, which follows the ancestry the sheet names.
 */

import type { SourcedModifier } from './evaluate';
import { DAMAGE_TYPES, type AbilityKey, type DEFENSE_PIERCES, type DamageType, type Effect, type Modifier, type SaveAttackArea } from './model';
import { srdSpellEffect } from './srdSpells';

export type DefenseLevel = 'immunity' | 'resistance' | 'vulnerability';
export type Resist = Extract<Modifier, { kind: 'resist' }>;

export interface DefenseResult {
  /** The damage after the defenses. */
  amount: number;
  /** What changed it: `both` where a resistance and a vulnerability met. Null when nothing did. */
  level: DefenseLevel | 'both' | null;
  /** The effects and features behind it, each once. */
  sources: string[];
  /** Where a defense that holds only against nonmagical damage changed it: that, and the weapon that would get through (`except`). */
  nonmagical?: { except?: 'silvered' | 'adamantine' };
  /** Where a defense against the type did not hold because of what the hit is made with: what got it through, and whose defense it was. */
  bypassed?: { by: 'magical' | 'silvered' | 'adamantine'; sources: string[] };
}

/** The damage types a hit is of, as the sheet's attacks name them ("Slashing" or "slashing"); null for anything else. */
export function readDamageType(raw: unknown): DamageType | null {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (DAMAGE_TYPES as readonly string[]).includes(text) ? (text as DamageType) : null;
}

/** What the hit is made with. A plain boolean is `magical` alone. `attack` false: no attack deals it (a fall, a save), true: a weapon's does. `spell`: a spell deals it, `trap`: a trap. */
export interface HitTraits { magical?: boolean; silvered?: boolean; adamantine?: boolean; attack?: boolean; spell?: boolean; trap?: boolean }
/** The traits of an event's damage by whether a spell deals it: a spell's is magical. */
export const spellTraits = (spell: boolean): HitTraits => (spell ? { magical: true, spell: true } : { magical: false });
const traitsOf = (hit: boolean | HitTraits | undefined): HitTraits => (typeof hit === 'boolean' ? { magical: hit } : hit ?? {});

/** Whether the modifier holds against a hit of this kind. */
const holds = (m: Resist, type: DamageType, hit: HitTraits): boolean =>
  m.damage.includes(type) && !(m.notMagicWeapons && hit.attack !== false && !hit.spell && (hit.magical === true || hit.silvered === true)) && !(m.nonmagical && (hit.magical === true || (m.except !== undefined && hit[m.except] === true)));

/** What a typed hit of `amount` comes to once the creature's defenses are applied. */
export function damageAfterDefenses(amount: number, type: DamageType | null | undefined, hit: boolean | HitTraits | undefined, mods: readonly SourcedModifier[]): DefenseResult {
  if (!type) return { amount, level: null, sources: [] };
  const traits = traitsOf(hit);
  const by: Record<DefenseLevel, string[]> = { immunity: [], resistance: [], vulnerability: [] };
  const held: Resist[] = [];
  const missed: Array<{ m: Resist; name: string }> = [];
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'resist' || !m.damage.includes(type)) continue;
    // Not got through by what the hit is made with: it was never against this.
    if (m.attacks && traits.attack === false && !traits.magical) continue;
    if (m.fromSpells && !traits.spell) continue;
    if (m.fromTraps && !traits.trap) continue;
    if (!holds(m, type, traits)) { missed.push({ m, name: source.name }); continue; }
    held.push(m);
    if (!by[m.level].includes(source.name)) by[m.level].push(source.name);
  }
  // What a reader is told beside the numbers: a defense against nonmagical damage only, and one the hit got through.
  const onlyNonmagical = held.find((m) => m.nonmagical && m.level !== 'vulnerability');
  const passed = missed.filter(({ m }) => m.level !== 'vulnerability');
  const by0 = passed[0] && (traits.magical ? 'magical' as const : passed[0].m.except ?? 'silvered' as const);
  const notes = {
    ...(onlyNonmagical && { nonmagical: onlyNonmagical.except ? { except: onlyNonmagical.except } : {} }),
    ...(by0 && { bypassed: { by: by0, sources: [...new Set(passed.map((p) => p.name))] } }),
  };
  if (by.immunity.length) return { amount: 0, level: 'immunity', sources: by.immunity, ...notes };
  const half = by.resistance.length > 0;
  const double = by.vulnerability.length > 0;
  if (!half && !double) return { amount, level: null, sources: [], ...notes };
  const after = (half ? Math.floor(amount / 2) : amount) * (double ? 2 : 1);
  return { amount: after, level: half && double ? 'both' : half ? 'resistance' : 'vulnerability', sources: [...by.resistance, ...by.vulnerability], ...notes };
}

export interface HitPart { amount: number; type: DamageType | null | undefined }
export interface PartDefense extends DefenseResult { type: DamageType | null | undefined; from: number }

/**
 * One hit of several damage types ("1d8 slashing plus 2d6 fire"): the damage
 * of each type is added up and meets the defenses on its own, rounded down on
 * its own, and the types are added up. The caller makes one hit point change
 * of `amount`, never one per part (a second change would owe a second
 * concentration save). What takes a number off a nonmagical weapon's hit (`weaponHitReduce`) does so first, once per hit.
 */
export function hitAfterDefenses(parts: readonly HitPart[], hit: boolean | HitTraits | undefined, mods: readonly SourcedModifier[]): { amount: number; parts: PartDefense[] } {
  const byType = new Map<DamageType | null, number>();
  for (const p of parts) byType.set(p.type ?? null, (byType.get(p.type ?? null) ?? 0) + p.amount);
  const { attack, magical, spell } = traitsOf(hit);
  const less = new Map<DamageType, { by: number; sources: string[] }>();
  // shortcut: known for an attack asked of the server only; let a hit typed in by hand say it is a weapon's once its form asks.
  for (const { source, modifier: m } of attack === true && !magical && !spell ? mods : []) {
    if (m.kind !== 'weaponHitReduce') continue;
    let left = m.amount;
    for (const type of m.damage) {
      const taken = less.get(type) ?? { by: 0, sources: [] };
      const off = Math.min(left, (byType.get(type) ?? 0) - taken.by);
      if (off > 0) { less.set(type, { by: taken.by + off, sources: [...taken.sources, source.name] }); left -= off; }
    }
  }
  const out = [...byType].map(([type, from]) => {
    const off = type ? less.get(type) : undefined;
    const met = damageAfterDefenses(from - (off?.by ?? 0), type, hit, mods);
    return { ...met, ...(off && { sources: [...met.sources, ...off.sources] }), type, from };
  });
  return { amount: out.reduce((sum, p) => sum + p.amount, 0), parts: out };
}

/**
 * The target's defenses as they hold against this attacker: `attacker` are the attacker's collected modifiers, `target` the
 * target's. A `defensePierce` of the damage type takes the target's resistance to it away (`ignoreResistance`), or lets an
 * immunity count as a resistance (`immunityAsResistance`). Each type of a defense is judged on its own; a vulnerability, and
 * everything that is no defense, stays. An immunity that counts as a resistance is not then ignored as one: with both, the
 * damage is halved. Pass the result to hitAfterDefenses or damageAfterDefenses in the target's place. `hit`: what the damage
 * comes from, as some ignore it for their spells alone.
 */
export function defensesAgainst(attacker: readonly SourcedModifier[], target: readonly SourcedModifier[], hit?: boolean | HitTraits): SourcedModifier[] {
  const spell = !!traitsOf(hit).spell;
  const pierced = (pierce: (typeof DEFENSE_PIERCES)[number]) => new Set(attacker.flatMap(({ modifier: m }) => (m.kind === 'defensePierce' && m.pierce === pierce && (spell || !m.spell) ? m.damage : [])));
  const ignored = pierced('ignoreResistance');
  const lowered = pierced('immunityAsResistance');
  if (ignored.size === 0 && lowered.size === 0) return [...target];
  return target.flatMap((sourced) => {
    const m = sourced.modifier;
    if (m.kind !== 'resist' || m.level === 'vulnerability') return [sourced];
    const as = (damage: DamageType[], level: DefenseLevel): SourcedModifier[] => (damage.length ? [{ ...sourced, modifier: { ...m, damage, level } }] : []);
    if (m.level === 'resistance') return as(m.damage.filter((t) => !ignored.has(t)), 'resistance');
    return [...as(m.damage.filter((t) => !lowered.has(t)), 'immunity'), ...as(m.damage.filter((t) => lowered.has(t)), 'resistance')];
  });
}

/** The least a die of this damage type counts as in the damage of a spell of the creature with these modifiers (any die at its highest: Infinity), and the feature that says so. */
export function leastDamageDie(caster: readonly SourcedModifier[], type: DamageType | null | undefined): { value: number; reason: string } | null {
  if (!type) return null;
  return caster.reduce<{ value: number; reason: string } | null>((best, { modifier: m, source }) => {
    const least = m.kind === 'defensePierce' && m.damage.includes(type) ? m.leastDie ?? 0
      : m.kind === 'spellMod' && m.mod.do === 'maximize' && m.mod.on === 'damage' && m.mod.types.includes(type) ? Infinity : 0;
    return least > (best?.value ?? 1) ? { value: least, reason: source.name } : best;
  }, null);
}

const MARK: Record<DefenseLevel | 'both', string> = { resistance: 'Resisted', immunity: 'Immune', vulnerability: 'Vulnerable', both: 'Resisted and vulnerable' };
const FACTOR: Record<DefenseLevel | 'both', string> = { resistance: '×½', immunity: '×0', vulnerability: '×2', both: '×½ ×2' };

/** The result line of the parts the defenses changed, one per part: "Resisted: piercing ×½ (10 → 5)". Empty where none did. */
export function defenseLines(parts: ReadonlyArray<Pick<PartDefense, 'type' | 'level' | 'amount' | 'from'>>): string[] {
  return parts.filter((p) => p.level && p.type).map((p) => `${MARK[p.level!]}: ${p.type} ${FACTOR[p.level!]} (${p.from} → ${p.amount})`);
}

const SWORD = '(?:great|long|short)?sword|rapier|scimitar';
/** The SRD 5.1 magic weapons whose name has no bonus, by the item's whole name; the common words among them (Berserker, Defender, Vorpal) with a weapon of the item's kind, as a sheet may have it ("Vorpal Greatsword"). */
const SRD_MAGIC_WEAPON = new RegExp(`\\b(?:${[
  'berserker (?:battle|great|hand)?axe', `^defender(?=$|,? \\(?(?:${SWORD}))`, 'dagger of venom', 'dancing sword', 'dragon slayer', 'dwarven thrower', 'flame tongue', 'frost brand', 'giant slayer',
  'hammer of thunderbolts', 'holy avenger', 'javelin of lightning', 'luck blade', 'mace of (?:disruption|smiting|terror)', 'nine lives stealer', 'oathbow',
  'scimitar of speed', 'staff of (?:power|striking|the magi|the woodlands|thunder and lightning|withering)', 'sun blade',
  'sword of (?:life stealing|sharpness|wounding)', 'trident of fish command', 'vicious weapon', `vorpal (?:${SWORD})`,
].join('|')})\\b`);

/** What a weapon attack is made with, from the row's name and properties ("Silvered Longsword", "+1 Mace", "magical"); `magic` is its magic bonus where known. */
// shortcut: a magic weapon of another book with no +N bonus and no "magic" in its name or properties reads as nonmagical; read the library item's rarity once attacks carry it.
export function weaponHitTraits(name: string, properties: readonly string[] = [], magic = 0): HitTraits {
  const text = [name, ...properties].join(' ').toLowerCase();
  return { magical: magic !== 0 || /\bmagic(al)?\b/.test(text) || SRD_MAGIC_WEAPON.test(name.trim().toLowerCase()), silvered: /\bsilver(ed)?\b/.test(text), adamantine: /\badamantine\b/.test(text) };
}

/**
 * The conditions (and disease) the creature is immune to, each with the
 * features and effects that make it so, in the order they come: "disease:
 * Divine Health". Lower case, each condition once; one that holds only against some creatures' says whose ("charmed by elemental, fey").
 */
export function conditionImmunities(mods: readonly SourcedModifier[]): Array<{ condition: string; sources: string[] }> {
  const out: Array<{ condition: string; sources: string[] }> = [];
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'conditionImmunity') continue;
    for (const raw of m.conditions) {
      const named = raw.trim().toLowerCase();
      if (!named) continue;
      const condition = m.by ? `${named} by ${m.by.join(', ')}` : named;
      const hit = out.find((c) => c.condition === condition);
      if (!hit) out.push({ condition, sources: [source.name] });
      else if (!hit.sources.includes(source.name)) hit.sources.push(source.name);
    }
  }
  return out;
}

/** What being petrified does to damage (SRD 5.1, Petrified): "resistance to all damage", and none from poison, to which it is immune. */
export function petrifiedDefenses(conditions: unknown): SourcedModifier[] {
  if (!Array.isArray(conditions) || !conditions.some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'petrified')) return [];
  const source = { kind: 'condition' as const, name: 'Petrified' };
  return ([['immunity', ['poison']], ['resistance', [...DAMAGE_TYPES]]] as Array<[DefenseLevel, DamageType[]]>)
    .map(([level, damage]) => ({ source, effectName: source.name, modifier: { kind: 'resist', damage, level } }));
}

const PHYSICAL: readonly DamageType[] = ['bludgeoning', 'piercing', 'slashing'];

/**
 * A stat block's damage resistances, immunities or vulnerabilities as written
 * ("fire; bludgeoning, piercing, and slashing from nonmagical attacks that
 * aren't silvered") as `resist` modifiers of that `level`. A part's
 * "nonmagical" names the bludgeoning, piercing and slashing in it, and
 * "silvered" or "adamantine" the weapon that gets through as well. A part
 * this cannot read whole (a condition it does not know, "damage from spells")
 * is in `unread`, never taken for no defense: the GM applies it by hand.
 */
export function parseDefenseText(text: unknown, level: DefenseLevel): { modifiers: Resist[]; unread: string[] } {
  const modifiers: Resist[] = [];
  const unread: string[] = [];
  for (const raw of (typeof text === 'string' ? text : '').split(';')) {
    const part = raw.trim();
    if (!part) continue;
    const lower = part.toLowerCase();
    const types = DAMAGE_TYPES.filter((t) => new RegExp(`\\b${t}\\b`).test(lower));
    const nonmagical = /\bnon-?magical\b/.test(lower);
    const except = /\bsilver(ed)?\b/.test(lower) ? 'silvered' as const : /\badamantine\b/.test(lower) ? 'adamantine' as const : undefined;
    // What is left once the types, the list words and the known condition are taken out must be nothing.
    const rest = lower
      .replace(new RegExp(`\\b(${DAMAGE_TYPES.join('|')})\\b`, 'g'), '')
      .replace(/\b(from|non-?magical|attacks?|weapons?|that|is|aren['’]t|are not|not made with|silvered|adamantine|damage)\b|\(from stoneskin\)/g, '')
      // A condition listed among the damage ("poison, poisoned") is no damage type: the condition immunities say it.
      .replace(/\b(blinded|charmed|deafened|exhaustion|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)\b/g, '')
      .replace(/\b(and|or)\b|[,.]/g, '')
      .trim();
    const physical = nonmagical ? types.filter((t) => PHYSICAL.includes(t)) : [];
    // "nonmagical" with no bludgeoning, piercing or slashing to name is a condition this does not know.
    if (!types.length || rest || (except && !nonmagical) || (nonmagical && !physical.length)) { unread.push(part); continue; }
    const plain = types.filter((t) => !physical.includes(t));
    if (plain.length) modifiers.push({ kind: 'resist', damage: plain, level });
    if (physical.length) modifiers.push({ kind: 'resist', damage: physical, level, nonmagical: true, ...(except && { except }), ...(/\battacks?\b|\bweapons?\b/.test(lower) && { attacks: true as const }) });
  }
  return { modifiers, unread };
}

/** A stat block's three defense lines as sourced modifiers (named "Stat block"), and the parts it could not read. */
export function statBlockDefenses(statBlock: unknown): { modifiers: SourcedModifier[]; unread: string[] } {
  const block = statBlock && typeof statBlock === 'object' ? (statBlock as Record<string, unknown>) : {};
  const source = { kind: 'feature' as const, name: 'Stat block' };
  const lines: Array<[string, DefenseLevel]> = [['damageImmunities', 'immunity'], ['damageResistances', 'resistance'], ['damageVulnerabilities', 'vulnerability']];
  const modifiers: SourcedModifier[] = [];
  const unread: string[] = [];
  for (const [key, level] of lines) {
    const read = parseDefenseText(block[key], level);
    modifiers.push(...read.modifiers.map((modifier) => ({ source, effectName: 'Stat block', modifier })));
    unread.push(...read.unread);
  }
  return { modifiers, unread };
}

const BLUDGEONING_PIERCING_SLASHING: DamageType[] = ['bludgeoning', 'piercing', 'slashing'];

/**
 * States a player puts on the sheet by name in the active effects (Rage, "while raging"),
 * for a name that is not a spell. SRD 5.1: the Barbarian's Rage, the Monk's Empty Body.
 */
const RAGE: Effect = {
  name: 'Rage', source: { kind: 'feature', name: 'Rage' },
  // "While raging, you gain the following benefits if you aren't wearing heavy armor".
  modifiers: [{ kind: 'resist', damage: BLUDGEONING_PIERCING_SLASHING, level: 'resistance', when: ['noHeavyArmor'] }],
};
const STATE_EFFECTS: Readonly<Record<string, Effect>> = {
  rage: RAGE,
  raging: RAGE,
  // Empty Body: "resistance to all damage but force damage" while invisible.
  'empty body': {
    name: 'Empty Body', source: { kind: 'feature', name: 'Empty Body' },
    modifiers: [{ kind: 'resist', damage: DAMAGE_TYPES.filter((t) => t !== 'force'), level: 'resistance' }],
  },
};

/** The defenses an active effect added by this name gives, as modifiers; none for a name the SRD tables lack. Instance data beats this: an effect with modifiers of its own never asks. */
export function namedDefenseModifiers(name: string): Modifier[] {
  const key = name.trim().toLowerCase();
  const effect = STATE_EFFECTS[key] ?? srdSpellEffect(key);
  return effect ? effect.modifiers.filter((m) => m.kind === 'resist') : [];
}

/** A dragon of the Draconic Ancestry table: its damage type, and the area and the save of its breath weapon. */
export interface Ancestry { type: DamageType; area: SaveAttackArea; ability: AbilityKey }
const line = (type: DamageType): Ancestry => ({ type, area: { shape: 'line', feet: 30, widthFt: 5 }, ability: 'dex' });
const cone = (type: DamageType, ability: AbilityKey): Ancestry => ({ type, area: { shape: 'cone', feet: 15 }, ability });
/** SRD 5.1, the Dragonborn's Draconic Ancestry table. */
const ANCESTRY: Readonly<Record<string, Ancestry>> = {
  black: line('acid'), blue: line('lightning'), brass: line('fire'), bronze: line('lightning'), copper: line('acid'),
  gold: cone('fire', 'dex'), green: cone('poison', 'con'), red: cone('fire', 'dex'), silver: cone('cold', 'con'), white: cone('cold', 'con'),
};
const colorIn = (text: string): string | undefined => Object.keys(ANCESTRY).find((c) => new RegExp(`\\b${c}\\b`).test(text.toLowerCase()));
const baseName = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();

/** The damage type a text names: a dragon colour ("Red") through the ancestry table, else a damage type ("Fire"). */
export function ancestryDamageType(text: string): DamageType | undefined {
  const lower = text.toLowerCase();
  const color = colorIn(text);
  return color ? ANCESTRY[color].type : DAMAGE_TYPES.find((t) => new RegExp(`\\b${t}\\b`).test(lower));
}

/**
 * The dragon a Dragonborn's breath weapon follows, read from the sheet's race or a listed Draconic Ancestry or Breath Weapon
 * ("Breath Weapon (Red)"): `'open'` for a Dragonborn whose sheet names none yet, undefined for anyone else.
 */
export function dragonbornAncestry(race: unknown, featureNames: readonly string[]): Ancestry | 'open' | undefined {
  const raceText = typeof race === 'string' ? race : '';
  const ancestry = featureNames.filter((n) => baseName(n) === 'draconic ancestry');
  if (!/dragonborn/i.test(raceText) && ancestry.length === 0) return undefined;
  const color = [raceText, ...ancestry, ...featureNames.filter((n) => baseName(n) === 'breath weapon')].map(colorIn).find((c) => c !== undefined);
  return color ? ANCESTRY[color] : 'open';
}

/**
 * The Dragonborn's Damage Resistance: to the damage type of the ancestry. The
 * ancestry is read from the sheet's race or a listed feature named for it
 * ("Draconic Ancestry (Red)", "Damage Resistance (Red)" or "(Fire)").
 * `featureNames` are the sheet's listed names as typed.
 */
export function dragonbornResistance(race: unknown, featureNames: readonly string[]): Effect | undefined {
  const raceText = typeof race === 'string' ? race : '';
  const ancestry = featureNames.filter((n) => baseName(n) === 'draconic ancestry');
  if (!/dragonborn/i.test(raceText) && ancestry.length === 0) return undefined;
  const type = ancestryDamageType([raceText, ...ancestry, ...featureNames.filter((n) => baseName(n) === 'damage resistance')].join(' '));
  if (!type || !featureNames.some((n) => baseName(n) === 'damage resistance')) return undefined;
  return { name: 'Damage Resistance', source: { kind: 'feature', name: 'Damage Resistance' }, modifiers: [{ kind: 'resist', damage: [type], level: 'resistance' }] };
}
