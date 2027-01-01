// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

/**
 * rules/initiative.ts
 * How each supported game system determines initiative.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — these two copies must stay byte-for-byte identical:
 *   frontend/src/utils/rules/initiative.ts
 *   backend/src/utils/rules/initiative.ts
 * ---------------------------------------------------------------------------
 * Same arrangement as rules/fifthEdition.ts beside it: the frontend and backend are
 * separate TypeScript projects with no shared package, and a parity test in the
 * backend suite compares the two files and fails on any difference. Edit one,
 * copy it to the other.
 *
 * Both sides need this. The server decides what is actually rolled — it is the
 * only place that can, since it is the only place holding the character — while
 * the sheets and the roll menu need the same numbers to display. Deriving them
 * twice from one file is what keeps the shown value and the rolled value equal.
 *
 * Rules references, per system:
 *   5E          — SRD 5.1, "Initiative": d20 + Dexterity modifier.
 *                 With advantage, two d20s and the higher kept; advantage and
 *                 disadvantage together cancel to one d20.
 *   Fantasy d20 — initiative is a Perception check, or another skill the GM
 *                 calls for (Stealth when sneaking up on someone, and so on).
 *   Horror d100 — combatants act in DEX order, highest first.
 *                 There is NO initiative roll. See the note on HORROR_D100.
 */

import { abilityModifier, equipPlaces, abilityTermOf, breakdown, formAbility, sheetAbilityScore, sheetAsStored, conditionsOnRollsMode, exhaustionLevel, exhaustionRuleOf, formatModifier, rollModeFor, ruledTerms, type Breakdown, type BreakdownTerm } from './fifthEdition';
import { fantasyD20PerceptionTotal, fantasyD20SkillTotal } from './fantasyD20';
import { checkTerms, collectModifiers, sheetModifiers, sheetRollReasons, type SourcedModifier } from './effects/evaluate';
import { normaliseGameSystem } from '../../legacy/gameSystemAliases';
import { heavyLoad, tableRulesOf, type InitiativeVariant } from './tableRules';
import { rowWeaponStats, srdWeaponByName } from './effects/attacks';
import { combatStartPrompts } from './effects/turn';
import { speciesSize } from './targetContext';

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

/**
 * What initiative means for a particular combatant.
 *
 * Two shapes rather than one dice expression, because not every system rolls.
 * Horror d100 orders combat by Dexterity with no die involved at all, and
 * squeezing that into an expression would mean inventing dice the rules do not
 * have — which is exactly the bug this module replaces.
 */
export type InitiativeResolution =
  | {
      kind: 'roll';
      /** Dice expression to evaluate, e.g. "1d20+3". */
      expression: string;
      /** Short human label for a menu or log, e.g. "1d20+3". */
      label: string;
      /** What its modifier is made of; absent where nothing is known of it. */
      terms?: BreakdownTerm[];
    }
  | {
      kind: 'fixed';
      /** The initiative value itself. Nothing is rolled. */
      value: number;
      /** Short human label, e.g. "DEX 13". */
      label: string;
    };

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Read a finite number from unknown data, or fall back. */
function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Narrow unknown to an indexable record without trusting its shape.
 *
 * Values come back as `unknown` rather than `any`, so every read below has to
 * narrow before it can be used — which is the point. An `any` here would spread
 * silently through every caller and undo the checking this module exists to do.
 */
function rec(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/** A d20 roll in a mode with the given total modifier: two d20s keeping the higher or the lower. */
function d20In(mode: 'advantage' | 'disadvantage' | 'normal', modifier: number, terms?: BreakdownTerm[]): InitiativeResolution {
  const die = mode === 'advantage' ? '2d20kh1' : mode === 'disadvantage' ? '2d20kl1' : '1d20';
  const expression = `${die}${formatModifier(modifier)}`;
  return { kind: 'roll', expression, label: expression, ...(terms?.length && { terms }) };
}

/** A d20 roll with the given total modifier, two d20s keeping the higher with advantage. */
const d20With = (modifier: number, advantage = false, terms?: BreakdownTerm[]): InitiativeResolution => d20In(advantage ? 'advantage' : 'normal', modifier, terms);

/** A d20 mode and modifier as the variant takes them: rolled, or under fixed score 10 plus the modifier, 5 more or less for the mode. */
function d20As(variant: InitiativeVariant, mode: 'advantage' | 'disadvantage' | 'normal', modifier: number, terms?: BreakdownTerm[]): InitiativeResolution {
  if (variant === 'side') return { kind: 'roll', expression: '1d20', label: '1d20' };
  if (variant !== 'fixed') return d20In(mode, modifier, terms);
  const value = 10 + modifier + (mode === 'advantage' ? 5 : mode === 'disadvantage' ? -5 : 0);
  return { kind: 'fixed', value, label: `Score ${value}` };
}

// ---------------------------------------------------------------------------
// Speed factor
// ---------------------------------------------------------------------------

/** What a creature's size adds to its speed factor initiative. */
const SIZE_SPEED: Readonly<Record<string, number>> = { tiny: 5, small: 2, medium: 0, large: -2, huge: -5, gargantuan: -8 };

/**
 * What size and a weapon add under speed factor: Tiny +5, Small +2, Large -2, Huge -5, Gargantuan -8; a heavy or two-handed
 * melee weapon -2 each, a light or finesse melee one +2, a loading ranged one -5. A spell's level is not counted: what is
 * cast is not declared.
 */
export function speedFactorTerms(size: string | null | undefined, properties: readonly string[] = [], ranged = false): BreakdownTerm[] {
  const has = (p: string) => properties.some((x) => x.toLowerCase() === p);
  const melee = (p: string) => !ranged && has(p);
  const terms: Array<[string, number]> = [
    ['Size', SIZE_SPEED[size?.trim().toLowerCase() ?? ''] ?? 0],
    ['Heavy weapon', melee('heavy') ? -2 : 0],
    ['Light or finesse weapon', melee('light') || melee('finesse') ? 2 : 0],
    ['Two-handed weapon', melee('two-handed') ? -2 : 0],
    ['Loading weapon', ranged && has('loading') ? -5 : 0],
  ];
  return terms.filter(([, amount]) => amount !== 0).map(([label, amount]) => ({ label, amount }));
}

/** The weapon in a sheet's main hand, as speed factor reads it; none for an empty hand or a form. */
function heldWeapon(data: unknown): { properties: readonly string[]; ranged: boolean } {
  const none = { properties: [], ranged: false };
  const d = rec(data);
  if (typeof rec(rec(d?.hp)?.form)?.current === 'number') return none;
  const inventory = Array.isArray(d?.inventory) ? d.inventory : [];
  const main = equipPlaces(inventory).main;
  const row = main === null ? null : rec(inventory[main]);
  return (row && (rowWeaponStats(row) ?? srdWeaponByName(String(row.name ?? '')))) || none;
}

/** The size word that starts a stat block's type line ("Large dragon"). */
const statBlockSize = (block: Record<string, unknown> | null): string | null => (typeof block?.creatureType === 'string' ? block.creatureType.trim().split(/\s+/)[0] : null);

// ---------------------------------------------------------------------------
// Side initiative
// ---------------------------------------------------------------------------

/** Which of the two sides a combatant rolls with: the players' characters and their friends, or everyone else. */
export const initiativeSide = (combatant: { type?: string | null; disposition?: string | null }): 'party' | 'others' =>
  (combatant.type === 'player' || combatant.disposition === 'friendly' ? 'party' : 'others');

// ---------------------------------------------------------------------------
// A second turn in the first round
// ---------------------------------------------------------------------------

/** Thief's Reflexes (SRD 5.1, Rogue, Thief): two turns in the first round of a fight, the second at initiative minus 10. */
export const hasSecondTurn = (data: unknown): boolean => combatStartPrompts(data).some((p) => p.name === "Thief's Reflexes");

/**
 * An entry of the order as the second turn reads it. `first`: the initiative of the first turn; `now`: it stands at the second
 * one. While it does, `ahead` and `behind` are the token ids that stood before and after its first turn, to put it back.
 */
export interface SecondTurnEntry {
  tokenId: string;
  initiative: number | null;
  secondTurn?: { first: number; now?: true; ahead?: string[]; behind?: string[] };
}

/**
 * A rolled or shared value for an entry: its initiative, and for one with a second turn the value of its first, so that one
 * standing at the second turn stays 10 below it. No value ends the second turn. Changes the entry.
 */
export function setInitiativeValue(entry: { initiative: number | null; secondTurn?: SecondTurnEntry['secondTurn'] }, value: number | null): void {
  if (entry.secondTurn && value === null) delete entry.secondTurn;
  else if (entry.secondTurn) entry.secondTurn.first = value!;
  entry.initiative = entry.secondTurn?.now ? entry.secondTurn.first - 10 : value;
}

/** The value a combatant rolled: its first turn's, whichever turn it stands at. */
export const rolledInitiative = (entry: { initiative: number | null; secondTurn?: SecondTurnEntry['secondTurn'] }): number | null =>
  entry.secondTurn?.first ?? entry.initiative;

/**
 * The order with this combatant moved on to its second turn: at initiative minus 10, after whoever has that much or more, and
 * never before where it stands, so that in an order sorted by hand nobody loses a turn. Changes the entry.
 */
export function toSecondTurn<T extends SecondTurnEntry>(order: readonly T[], tokenId: string): T[] {
  const from = order.findIndex((c) => c.tokenId === tokenId);
  const entry = order[from];
  if (!entry?.secondTurn || entry.secondTurn.now) return [...order];
  const rest = order.filter((c) => c !== entry);
  // One that moved before it took its turn before it, wherever it stands now.
  const ahead = rest.filter((c, i) => i < from || (c.secondTurn?.now && c.secondTurn.first === entry.secondTurn!.first)).map((c) => c.tokenId);
  Object.assign(entry.secondTurn, { now: true, ahead, behind: rest.map((c) => c.tokenId).filter((id) => !ahead.includes(id)) });
  entry.initiative = entry.secondTurn.first - 10;
  const at = rest.findIndex((c, i) => i >= from && (c.initiative === null || c.initiative < entry.initiative!));
  rest.splice(at < 0 ? rest.length : at, 0, entry);
  return rest;
}

/**
 * The order with this combatant back where its first turn was: after the last of those that stood before it, and after any
 * that joined since with a higher value. Changes the entry.
 */
export function toFirstTurn<T extends SecondTurnEntry>(order: readonly T[], tokenId: string): T[] {
  const entry = order.find((c) => c.tokenId === tokenId);
  if (!entry?.secondTurn?.now) return [...order];
  const { first, ahead = [], behind = [] } = entry.secondTurn;
  entry.secondTurn = { first };
  entry.initiative = first;
  const rest = order.filter((c) => c !== entry);
  // One standing at its own second turn is not where it stood.
  let at = rest.reduce((last, c, i) => (ahead.includes(c.tokenId) && !c.secondTurn?.now ? i + 1 : last), 0);
  while (at < rest.length && !behind.includes(rest[at].tokenId) && (ahead.includes(rest[at].tokenId) ? false : (rest[at].initiative ?? -Infinity) > first)) at += 1;
  rest.splice(at, 0, entry);
  return rest;
}

// ---------------------------------------------------------------------------
// 5E
// ---------------------------------------------------------------------------

/**
 * The total initiative modifier for a 5E character: Dexterity modifier plus
 * whatever `initiativeBonus` holds, plus what effects add (fifthEditionInitiativeBreakdown).
 *
 * The second half exists because Dexterity is not the whole story. A feat can
 * add a flat +5; some subclasses add Wisdom or Intelligence instead. Those
 * are too varied to derive from a sheet, so they live in one manual box and are
 * added here. What a feature of the SRD gives (Jack of All Trades,
 * Remarkable Athlete) is worked out from the sheet instead, and shown as its own term.
 *
 * `stats.dexterity.modifier` is kept in step with the score by the editor, but
 * it is recomputed here from the score when present so a stale stored modifier
 * cannot skew the roll.
 *
 * What the sheet stores as its `initiative` is the total without effects (pass
 * `[]` for `mods`): effects are worked out live, so a stored total that held
 * them would be read back as a manual bonus and counted twice.
 */
export function fifthEditionInitiativeModifier(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): number {
  return fifthEditionInitiativeBreakdown(data, mods).total;
}

/** The initiative modifier with its terms: Dexterity, the other bonus, then the terms of effects (the checks of Dexterity and `initiative` bonuses, a half proficiency). */
export function fifthEditionInitiativeBreakdown(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): Breakdown {
  return breakdown([
    abilityTermOf('dexterity', fifthEditionDexModifier(data)),
    { label: 'Other', amount: fifthEditionEffectiveInitiativeBonus(data) },
    ...checkTerms(data, 'dex', mods, ['initiative']),
  ]);
}

/** What a sheet's initiative roll is, for the effects that name it: a Dexterity check of its own. */
export const INITIATIVE_ROLL = { kind: 'check', ability: 'dex', skill: 'initiative' } as const;

/**
 * A 5E sheet as a form (Wild Shape, Polymorph) reads it for initiative: the form's Dexterity, and no total stored for the
 * own shape (a typed `initiative` without `initiativeBonus` reads as that total less the Dexterity in force). A set
 * `initiativeBonus` stays where the form keeps the mind. `dexterity` is the form's score; absent, the one of the copy the
 * form keeps (`hp.form.creature`). Without a form or a score, the sheet as it is.
 */
export function formInitiativeSheet<T>(data: T, dexterity?: number): T {
  const d = rec(data);
  const form = rec(rec(d?.hp)?.form);
  const score = dexterity ?? rec(rec(rec(form?.creature)?.statBlock)?.abilities)?.dex;
  if (!d || typeof form?.current !== 'number' || typeof score !== 'number') return data;
  return {
    ...d, stats: { ...rec(d.stats), dexterity: formAbility(score) },
    initiative: undefined, ...(form.mind === 'form' && { initiativeBonus: 0 }),
  } as T;
}

/**
 * The Dexterity modifier a 5E sheet implies.
 *
 * Recomputed from the score where one is recorded, so a stored modifier that has
 * fallen out of step cannot skew the roll; the stored modifier is used only when
 * there is no score to work from.
 */
function fifthEditionDexModifier(data: unknown): number {
  const dexRecord = rec(rec(rec(data)?.stats)?.dexterity);
  if (!dexRecord) return 0;
  return typeof dexRecord.score === 'number'
    ? abilityModifier(sheetAbilityScore(data, 'dexterity', dexRecord.score))
    : num(dexRecord.modifier);
}

/**
 * The non-Dexterity bonus in force, including for a character saved before the
 * field existed.
 *
 * A sheet from before this was split carries only a hand-typed total. Reading
 * that total back as "Dexterity plus the rest" is what lets such a character
 * roll the number their sheet has always shown, without anyone having to open
 * and re-save it first. Without this the sheet would display one modifier and
 * the dice would use another — the exact split this module exists to close.
 */
function fifthEditionEffectiveInitiativeBonus(data: unknown): number {
  const d = rec(data);
  if (!d) return 0;
  if (d.initiativeBonus !== undefined && d.initiativeBonus !== null) {
    return num(d.initiativeBonus);
  }
  // A stored zero is treated as "nothing was recorded", not as "the total is
  // zero". Blank sheets ship `initiative: 0` and the old field was typed by
  // hand, so a character who simply never filled it in would otherwise
  // back-derive to *minus* their Dexterity modifier and roll flat forever —
  // a Dexterity 16 character reading +0 instead of +3. Nothing is lost by the
  // reading: the old code ignored this field when rolling anyway, so there is
  // no previous roll behaviour to preserve, only the displayed number.
  if (typeof d.initiative === 'number' && Number.isFinite(d.initiative) && d.initiative !== 0) {
    return d.initiative - fifthEditionDexModifier(sheetAsStored(d));
  }
  return 0;
}

/**
 * The "other bonus" implied by a character saved before `initiativeBonus`
 * existed, so their total does not change under them.
 *
 * Initiative used to be a single hand-typed number that nothing derived. A
 * player with a feat worth +5 and Dexterity 14 typed `7`. Now that the total is
 * derived, that same character has to come out at +7 rather than +2, so the
 * stored total is read back as "Dexterity plus five" — which is what it always
 * meant.
 *
 * Returns null when there is nothing to convert (the field already exists, or
 * no initiative was ever stored), so callers can leave the sheet alone.
 */
export function fifthEditionBackfilledInitiativeBonus(data: unknown): number | null {
  const d = rec(data);
  if (!d) return null;
  if (d.initiativeBonus !== undefined && d.initiativeBonus !== null) return null;
  if (typeof d.initiative !== 'number' || !Number.isFinite(d.initiative)) return null;
  // See the note in fifthEditionEffectiveInitiativeBonus: a stored zero means the
  // field was never filled in, so there is nothing to convert.
  if (d.initiative === 0) return null;

  // The same reading the roll already uses — this only reports it so the editor
  // can write it into the sheet and stop inferring it.
  return fifthEditionEffectiveInitiativeBonus(d);
}

/**
 * Conditions a 5E sheet can record that give disadvantage on every ability
 * check, and so on initiative, which is a Dexterity check. Named in lower case,
 * as the sheet's condition boxes write them, and matched in any case.
 *
 * `exhausted` is no longer one of the boxes: the sheet records exhaustion as a
 * level. A sheet saved before exhaustion had levels (before 1.3.0) can still
 * hold it as a condition, with no level beside it, and that is at least one
 * level.
 *
 * Only the ones that always apply. Frightened gives disadvantage only while the
 * source of the fear is in sight, which a sheet cannot tell, so it is left to
 * the GM, who can set anyone's initiative by hand.
 */
export const FIFTH_EDITION_CHECK_DISADVANTAGE_CONDITIONS: readonly string[] = ['poisoned', 'exhausted'];

/**
 * Whether a 5E character rolls initiative with advantage:
 *
 * - `advantage`: the sheet's box is ticked, and nothing on the sheet gives
 *   disadvantage on the roll.
 * - `cancelled`: the box is ticked, but a level of exhaustion or one of the
 *   conditions above gives disadvantage on the roll. Advantage and
 *   disadvantage together cancel to one d20, however many of each there are.
 * - `none`: the box is not ticked, or the sheet is from before it existed.
 *
 * Exhaustion and conditions give no disadvantage of their own here. No roll
 * from a sheet applies them, so they only cancel a box the player ticked.
 */
export type FifthEditionInitiativeAdvantage = 'advantage' | 'cancelled' | 'none';

export function fifthEditionInitiativeAdvantage(data: unknown): FifthEditionInitiativeAdvantage {
  const d = rec(data);
  if (d?.initiativeAdvantage !== true) return 'none';
  return fifthEditionHasCheckDisadvantage(d) ? 'cancelled' : 'advantage';
}

/** Whether a 5E sheet records something that gives disadvantage on every ability check. */
function fifthEditionHasCheckDisadvantage(d: Record<string, unknown>): boolean {
  if (exhaustionLevel(d.exhaustionLevel) > 0) return true;
  return Array.isArray(d.conditions) && d.conditions.some(
    (condition) => typeof condition === 'string'
      && FIFTH_EDITION_CHECK_DISADVANTAGE_CONDITIONS.includes(condition.toLowerCase())
  );
}

// ---------------------------------------------------------------------------
// Fantasy d20
// ---------------------------------------------------------------------------

/**
 * The initiative bonus for a Fantasy d20 character.
 *
 * Initiative is a Perception check by default, but the GM can call for a skill
 * instead — Stealth to sneak up on someone, Deception to feint. The sheet
 * records that choice in `initiative.usedStat`, so the bonus is simply whichever
 * stat is named. Nothing here is a separate number to be kept in step; that was
 * the previous bug, where a `bonus` field was displayed but never calculated and
 * so read +0 for every character ever made. The stat's total is worked out from
 * its parts, as the sheet shows it, not read from what was last stored.
 */
export function fantasyD20InitiativeBonus(data: unknown): number {
  const d = rec(data);
  if (!d) return 0;

  const usedStat = typeof rec(d.initiative)?.usedStat === 'string'
    ? String(rec(d.initiative)!.usedStat)
    : 'perception';

  if (usedStat === 'perception') return fantasyD20PerceptionTotal(d);

  const skill = rec(rec(d.skills)?.[usedStat]);
  if (skill) return fantasyD20SkillTotal(d, skill);

  // A lore skill, or a name the sheet no longer offers — fall back to
  // Perception, which is the system default, rather than silently rolling flat.
  return fantasyD20PerceptionTotal(d);
}

// ---------------------------------------------------------------------------
// Horror d100
// ---------------------------------------------------------------------------

/** A character's DEX, which is their place in the order. */
function horrorD100Dexterity(data: unknown): number {
  return num(rec(rec(data)?.characteristics)?.DEX);
}

// ---------------------------------------------------------------------------
// Public resolution
// ---------------------------------------------------------------------------

/**
 * How initiative should be determined for a player character.
 *
 * Returns null for a system with no initiative rule we can apply (including
 * Flexible/custom sheets), which callers should treat as "fall back to a plain
 * d20" rather than an error.
 */
export function resolveCharacterInitiative(
  gameSystem: string | null | undefined,
  data: unknown,
  /**
   * The campaign's automation and rules, and the conditions on the
   * character's token: with conditionsOnRolls on auto (the default), a 5E
   * roll takes the mode the rules give (rollModeFor), as the sheet's own
   * Initiative tile does. Absent, the sheet's advantage alone, as before.
   */
  table?: { automation?: unknown; rules?: unknown; tokenConditions?: readonly string[]; /** Campaign.trackEncumbrance: a heavy load (encumbrance variant) counts only where weight does. Counted as tracked where absent. */ trackEncumbrance?: boolean },
  /** The Dexterity score of the form the character is in, as the library has it now (formInitiativeSheet). */
  formDexterity?: number
): InitiativeResolution | null {
  if (!data) return null;

  switch (gameSystem) {
    case 'FIFTH_EDITION': {
      const sheet = formInitiativeSheet(data, formDexterity);
      const d = rec(sheet);
      // In a form the gear is out, and a form that takes the mind leaves no feature either (collectModifiers `mind`).
      const form = rec(rec(d?.hp)?.form);
      const mods = collectModifiers({ sheet, mind: typeof form?.current !== 'number' ? undefined : form.mind === 'form' ? 'form' : 'own' });
      const variant = tableRulesOf(table?.rules).initiativeVariant;
      const plain = fifthEditionInitiativeBreakdown(sheet, mods);
      const held = variant === 'speedFactor' ? heldWeapon(sheet) : null;
      const speed = held ? speedFactorTerms(speciesSize(d?.race), held.properties, held.ranged) : [];
      const worked = { total: speed.reduce((sum, t) => sum + t.amount, plain.total), terms: [...plain.terms, ...speed] };
      if (!table || conditionsOnRollsMode(table.automation) !== 'auto') {
        return d20As(variant, fifthEditionInitiativeAdvantage(sheet) === 'advantage' ? 'advantage' : 'normal', worked.total, worked.terms);
      }
      const ruled = rollModeFor({
        kind: 'check',
        ability: 'dexterity',
        conditions: [...(Array.isArray(d?.conditions) ? d.conditions : []), ...(table.tokenConditions ?? [])],
        exhaustion: d?.exhaustionLevel,
        exhaustionRule: exhaustionRuleOf(table.rules),
        // In a form (Wild Shape, Polymorph) the gear merges or falls: no load.
        heavyLoad: typeof (d?.hp as { form?: { current?: unknown } } | undefined)?.form?.current !== 'number' && heavyLoad(tableRulesOf(table.rules), table.trackEncumbrance ?? true, d?.inventory, typeof (d?.stats as { strength?: { score?: unknown } } | undefined)?.strength?.score === 'number' ? sheetAbilityScore(sheet, 'strength', (d!.stats as { strength: { score: number } }).strength.score) : 0, d?.currency),
        chosenMode: d?.initiativeAdvantage === true ? 'advantage' : undefined,
        extra: sheetRollReasons(sheet, INITIATIVE_ROLL, mods),
      });
      return d20As(variant, ruled.mode, worked.total + ruled.modifier, [...worked.terms, ...ruledTerms(ruled)]);
    }

    case 'FANTASY_D20':
      return d20With(fantasyD20InitiativeBonus(data));

    case 'HORROR_D100': {
      // Not a roll. Horror d100 ranks combatants in DEX order, highest
      // first: the rules have no initiative die. (Whatever moves a
      // character's place in one round belongs to the round and not to the
      // character, so the GM applies it by hand: a spell is cast one DEX rank
      // later for each of its levels; open d100 rules, p. 57, Casting Time.)
      const dex = horrorD100Dexterity(data);
      return { kind: 'fixed', value: dex, label: `DEX ${dex}` };
    }

    default:
      return null;
  }
}

/**
 * How initiative should be determined for an NPC token, from its stat block.
 *
 * Only 5E stat blocks carry enough structure to derive this — abilities are
 * stored as raw scores keyed by `dex`. Everything else returns null and rolls a
 * plain d20, which is what a stat block without recorded ability scores can
 * honestly support.
 *
 * So does a stat block labelled with a game system other than the campaign's:
 * its scores are on that system's scale, and a Horror d100 DEX of 80 read
 * as a 5E score would be +35. A label an older version wrote names its
 * system as the new one does (legacy/gameSystemAliases.ts).
 *
 * With `table`, the token's conditions count as a character's do: the mode the
 * rules give where conditionsOnRolls is auto (a poisoned goblin's two d20s,
 * the lower kept). Absent, the plain roll.
 */
export function resolveStatBlockInitiative(
  gameSystem: string | null | undefined,
  statBlock: unknown,
  table?: { automation?: unknown; rules?: unknown; tokenConditions?: readonly string[] }
): InitiativeResolution | null {
  if (gameSystem !== 'FIFTH_EDITION') return null;
  const block = rec(statBlock);
  const label = block?.gameSystem;
  if (typeof label === 'string' && label !== '' && (normaliseGameSystem(label) ?? label) !== gameSystem) {
    return null;
  }
  const abilities = rec(block?.abilities);
  if (!abilities || typeof abilities.dex !== 'number') return null;
  const variant = tableRulesOf(table?.rules).initiativeVariant;
  const speed = variant === 'speedFactor' ? speedFactorTerms(statBlockSize(block)) : [];
  const dex = abilityModifier(abilities.dex);
  const modifier = speed.reduce((sum, t) => sum + t.amount, dex);
  const terms = [abilityTermOf('dexterity', dex), ...speed];
  if (!table || conditionsOnRollsMode(table.automation) !== 'auto') return d20As(variant, 'normal', modifier, terms);
  const ruled = rollModeFor({
    kind: 'check',
    ability: 'dexterity',
    conditions: [...(table.tokenConditions ?? [])],
    exhaustionRule: exhaustionRuleOf(table.rules),
  });
  return d20As(variant, ruled.mode, modifier + ruled.modifier, [...terms, ...ruledTerms(ruled)]);
}

/** A token as a group's roll reads it: its character, its library creature, and what it rolls. */
export interface InitiativeMember {
  tokenId: string;
  characterId?: string | null;
  creatureTemplateId?: string | null;
  /** The resolved dice, modifier and mode included. */
  expression: string;
}

/**
 * Who rolls together (SRD 5.1, Initiative: "The GM makes one roll for an
 * entire group of identical creatures"): tokens without a character, of the
 * same library creature and with the same dice. A character, and a token of
 * no library creature, rolls alone. In the order given, a group where its
 * first member stands.
 */
export function initiativeGroups<T extends InitiativeMember>(members: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const m of members) {
    const key = m.characterId || !m.creatureTemplateId ? `one ${m.tokenId}` : `all ${m.creatureTemplateId} ${m.expression}`;
    const group = groups.get(key);
    if (group) group.push(m);
    else groups.set(key, [m]);
  }
  return [...groups.values()];
}

/** The expression a caller should use when nothing system-specific applies. */
export const DEFAULT_INITIATIVE_EXPRESSION = '1d20';
