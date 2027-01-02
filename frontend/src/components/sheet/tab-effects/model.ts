// Added for Mistwarden on 2026-12-23.
/** What the Effects tab lists, derived from the sheet: the groups, each row's second-line facts and what Dispel Magic may do. */

import type { EffectView } from '@/types/effects';
import type { FifthEditionSpellcasting } from '@/types/game-systems/fifthEdition';
import type { Effect } from '@/utils/rules/effects/model';
import { exhaustionLevel, isPrepared, type ExhaustionRule } from '@/utils/rules/fifthEdition';
import { DISPEL_MAGIC_LEVEL } from '@/utils/rules/effects/dispel';
import { castLevels } from '@/utils/sheetMechanics';
import { DISPEL_MAGIC, dispelCastLeft } from '@/utils/spellTurn';
import { effectLeft, wardLeft } from '@/utils/effectView';
import { effectRingKind, spellKey, type RingKind } from '@/utils/spellKinds';
import { concentratingOn, conditionState, effectState } from '@/utils/tokenStates';
import { heldGrantedDice } from '@/utils/featureBlocks';
import { inspirationCount } from '@/utils/inspiration';
import { conditionKey } from '@/utils/conditions';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';
import type { SheetCore } from '../model/core';

export interface Summary {
  /** Temporary and maximum hit points stand behind a heart. */
  heart?: true;
  text?: string;
  /** "+1d4", drawn as a dice term. */
  dice?: string;
}

const AC = (amount: number) => `${amount < 0 ? '−' : '+'}${Math.abs(amount)} AC`;

/** What a spell does where its modifiers say none in words. */
const SPELL_FACTS: Record<string, string> = { 'death ward': '1 HP instead of 0, once' };
export const spellFact = (name: string): string | undefined => SPELL_FACTS[spellKey(name)];

/** The one fact an effect's second line leads with, or nothing where neither its modifiers nor its spell's name say one in words. */
export function effectSummary(effect: Pick<Effect, 'modifiers' | 'hooks' | 'absorbed'> & { source?: Effect['source'] }): Summary[] {
  const out: Summary[] = [];
  const ward = wardLeft(effect);
  if (ward) out.push({ text: ward });
  const lowered = new Set<string>();
  for (const modifier of effect.modifiers) {
    if (modifier.kind === 'tempHp' && typeof modifier.amount === 'number') out.push({ heart: true, text: `+${modifier.amount} temp HP` });
    else if (modifier.kind === 'bonus' && modifier.target === 'hpMax' && typeof modifier.amount === 'number') out.push({ heart: true, text: `+${modifier.amount} maximum HP` });
    else if (modifier.kind === 'bonus' && modifier.target === 'ac' && typeof modifier.amount === 'number') out.push({ text: AC(modifier.amount) });
    else if ((modifier.kind === 'bonus' || modifier.kind === 'minusDice') && modifier.dice && 'sides' in modifier.dice && /^(attack|save)\b/.test(modifier.target)) {
      const dice = `${modifier.kind === 'minusDice' ? '−' : '+'}${modifier.dice.count}d${modifier.dice.sides}`;
      if (modifier.kind === 'minusDice') lowered.add(modifier.target.split('.')[0]);
      // Attacks and saves name the same die once.
      if (!out.some((s) => s.dice === dice)) out.push({ dice });
    } else if (modifier.kind === 'roll' && modifier.on.kind === 'attackAgainst' && modifier.mode === 'adv') out.push({ text: 'Attacks on you have advantage' });
  }
  if (lowered.has('attack') && lowered.has('save')) out.push({ text: 'Attacks and saves' });
  if (!out.length && effect.hooks?.some((hook) => 'tempHp' in hook.action)) out.push({ heart: true, text: 'Temporary hit points each turn' });
  const fact = !out.length && effect.source?.kind === 'spell' ? spellFact(effect.source.name) : undefined;
  if (fact) out.push({ text: fact });
  return out;
}

/**
 * The effects on the sheet's creature, each in its group: what harms is against it, all else helps (grey included). One effect of its
 * own concentration on itself (the spell's own, never a proposal) is the concentration's row, `self`; any other is a row like the rest.
 */
export function splitEffects(views: readonly EffectView[], characterId: string, spell: string | undefined) {
  const own = spell ? views.filter((v) => !v.pending && concentratingOn(v, { id: '', characterId })) : [];
  const self = own.find((v) => v.effect.source.name.toLowerCase() === spell!.toLowerCase());
  const rest = views.filter((v) => v !== self);
  // An attack the creature was handed (Spiritual Weapon, Flame Blade) is its own help, though the spell harms others.
  const ring = (view: EffectView): RingKind => (view.effect.modifiers.some((m) => m.kind === 'attack') ? 'helps' : effectRingKind(view.effect.source, effectState(view)));
  return {
    self,
    helping: rest.filter((v) => ring(v) !== 'harms').map((view) => ({ view, ring: ring(view) })),
    against: rest.filter((v) => ring(v) === 'harms').map((view) => ({ view, ring: ring(view) })),
  };
}

/** One truth for the level: the sheet's number, at least 1 where "Exhausted" stands among the conditions, as rolls count it. */
export const shownExhaustion = (level: unknown, conditions: readonly string[]) =>
  Math.max(exhaustionLevel(level), conditions.some((name) => conditionKey(name) === 'exhausted') ? 1 : 0);

/** The key facts of an exhaustion level for the second line: the SRD 5.1 table, each fact with what it takes in; 2024 takes 2 off d20 rolls and 5 ft off speed per level. */
export function exhaustionFacts(level: number, rule: ExhaustionRule): string[] {
  if (level >= 6) return ['Dead'];
  if (rule === '2024-stacking') return [`−${2 * level} on d20 rolls`, `Speed −${5 * level} ft`];
  return [
    level >= 5 ? 'Speed 0' : level >= 2 ? 'Speed halved' : '',
    level >= 3 ? 'Disadvantage on all d20 rolls' : 'Disadvantage on ability checks',
    level >= 4 ? 'Hit point maximum halved' : '',
  ].filter(Boolean);
}

/** The tab's count: one for each row its groups list. */
export function effectCount({ data, mods, stored, held }: SheetCore, views: readonly EffectView[], characterId: string) {
  const spell = data.concentration?.spell;
  const { helping, against } = splitEffects(views, characterId, spell);
  return helping.length + against.length + (data.activeEffects?.length ?? 0) + conditionRows(mods.conditions, data.conditions ?? []).length
    + (shownExhaustion(data.exhaustionLevel, mods.conditions) > 0 ? 1 : 0) + (spell ? 1 : 0) + (held ? 1 : 0)
    + (inspirationCount(data.inspiration) > 0 ? 1 : 0) + heldGrantedDice(stored).length;
}

/** "7 of 10 rounds" from the self effect's clock; else the concentration's own duration words. */
export function concentrationLeft(own: readonly EffectView[], duration: string | undefined): string | undefined {
  const timed = own.find((v) => v.remainingRounds !== null);
  if (!timed) return duration;
  const total = timed.effect.duration && 'rounds' in timed.effect.duration ? timed.effect.duration.rounds : undefined;
  return total ? `${timed.remainingRounds} of ${total} rounds` : effectLeft(timed);
}

export interface ConditionRow {
  name: string;
  ring: RingKind;
  /** The second line's facts. */
  facts: string[];
  text?: string;
  /** Held by the sheet itself, so Remove takes it off; a token's or the dying's Unconscious is not. */
  removable: boolean;
}

// The sheet's own words for a second line (bogen-zustaende); the other conditions keep the Library's.
const FACTS: Record<string, string[]> = {
  poisoned: ['Attacks, checks', 'Disadvantage'],
  frightened: ['Disadvantage on attacks and checks while the source is in sight'],
};

/** The sheet's conditions (core.mods.conditions; Exhaustion has its own row). */
export function conditionRows(conditions: readonly string[], sheet: readonly string[]): ConditionRow[] {
  const held = new Set(sheet.map(conditionKey));
  return conditions
    .filter((name) => !/^exhaust/.test(conditionKey(name)))
    .map((name) => {
      const known = CONDITION_TEXTS[Object.keys(CONDITION_TEXTS).find((key) => conditionKey(key) === conditionKey(name)) ?? ''];
      return { name, ring: conditionState(name).ring, facts: FACTS[conditionKey(name)] ?? (known ? [known.summary] : []),
        // One rule alone needs no bullet.
        text: known?.text.includes('\n- ') ? known.text : known?.text.replace(/^- /, ''), removable: held.has(conditionKey(name)) };
    });
}

/**
 * What Dispel Magic may do from this sheet (F/ActiveEffects): only on the list, greyed out with why where it cannot be cast now;
 * `levels` are the slot levels it may be cast with. An effect the sheet's character cast itself has no Dispel.
 */
export function dispelOptions(spellcasting: FifthEditionSpellcasting | undefined, prepares: boolean, slotsOnCast: string | undefined, caster: string | undefined) {
  const spell = spellcasting?.spells?.find((s) => s.name?.trim().toLowerCase() === DISPEL_MAGIC.toLowerCase());
  const levels = castLevels({ spellcasting }, DISPEL_MAGIC_LEVEL).filter(({ left }) => (slotsOnCast ?? 'auto') !== 'auto' || left > 0);
  const whyNot = spell && prepares && !isPrepared(spell) ? 'Not prepared.'
    : (!!caster && dispelCastLeft(caster) !== null) || levels.length > 0 ? undefined : 'No 3rd-level slot left.';
  const can = (view: EffectView) => !!spell && view.effect.source.kind === 'spell' && !view.pending && (!caster || view.sourceCharacterId !== caster);
  return { levels, whyNot, can };
}
