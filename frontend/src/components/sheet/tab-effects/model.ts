// Added for Mistwarden on 2026-12-23.
/** What the Effects tab lists, derived from the sheet: the groups, each row's second-line facts and what Dispel Magic may do. */

import type { EffectView } from '@/types/effects';
import type { FifthEditionSpellcasting } from '@/types/game-systems/fifthEdition';
import type { Effect } from '@/utils/rules/effects/model';
import { isPrepared } from '@/utils/rules/fifthEdition';
import { DISPEL_MAGIC_LEVEL } from '@/utils/rules/effects/dispel';
import { castLevels } from '@/utils/sheetMechanics';
import { DISPEL_MAGIC, dispelCastLeft } from '@/utils/spellTurn';
import { effectLeft } from '@/utils/effectView';
import { effectRingKind, type RingKind } from '@/utils/spellKinds';
import { concentratingOn, conditionState, effectState } from '@/utils/tokenStates';
import { conditionKey } from '@/utils/conditions';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';

export interface Summary {
  /** Temporary and maximum hit points stand behind a heart. */
  heart?: true;
  text?: string;
  /** "+1d4", drawn as a dice term. */
  dice?: string;
}

const AC = (amount: number) => `${amount < 0 ? '−' : '+'}${Math.abs(amount)} AC`;

/** The one fact an effect's second line leads with, or nothing where its modifiers say none in words. */
export function effectSummary(effect: Pick<Effect, 'modifiers' | 'hooks'>): Summary[] {
  const out: Summary[] = [];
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
  if (!out.length && effect.hooks?.some((hook) => 'tempHp' in hook.action)) out.push({ heart: true, text: 'Temp HP each turn' });
  return out;
}

/** The effects on the sheet's creature, each in its group: what harms is against it, all else helps (grey included). Its own concentration's effect on itself is the concentration's row. */
export function splitEffects(views: readonly EffectView[], characterId: string, concentrating: boolean) {
  const own = concentrating ? views.filter((v) => concentratingOn(v, { id: '', characterId })) : [];
  const rest = views.filter((v) => !own.includes(v));
  const ring = (view: EffectView): RingKind => effectRingKind(view.effect.source, effectState(view));
  return {
    own,
    helping: rest.filter((v) => ring(v) !== 'harms').map((view) => ({ view, ring: ring(view) })),
    against: rest.filter((v) => ring(v) === 'harms').map((view) => ({ view, ring: ring(view) })),
  };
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
  summary?: string;
  text?: string;
  /** Held by the sheet itself, so Remove takes it off; a token's or the dying's Unconscious is not. */
  removable: boolean;
}

/** The sheet's conditions (core.mods.conditions; Exhaustion has its own row). */
export function conditionRows(conditions: readonly string[], sheet: readonly string[]): ConditionRow[] {
  const held = new Set(sheet.map(conditionKey));
  return conditions
    .filter((name) => !/^exhaust/.test(conditionKey(name)))
    .map((name) => {
      const known = CONDITION_TEXTS[Object.keys(CONDITION_TEXTS).find((key) => conditionKey(key) === conditionKey(name)) ?? ''];
      return { name, ring: conditionState(name).ring, summary: known?.summary, text: known?.text, removable: held.has(conditionKey(name)) };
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
