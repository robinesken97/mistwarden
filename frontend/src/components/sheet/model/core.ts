// Added for Mistwarden on 2026-12-23.
/**
 * What every part of the sheet derives from: the data shown (the form's while the sheet holds one), the table's rules and
 * what the effects on the character do to numbers and rolls. Copied from FifthEditionCharacterView (the component
 * derivations are private there); the old view goes when the new sheet is mounted.
 */

import { isDead, isDying } from '@/components/character/useDeathActions';
import { heldForm, withForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import type { SheetProps } from '../types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { conditionKey } from '@/utils/conditions';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { inspirationCount } from '@/utils/inspiration';
import { deathSaveStatus } from '@/utils/rules/hitPoints';
import {
  conditionsOnRollsMode,
  equipSlotsMode,
  exhaustionRuleOf,
  sheetAbilityScore,
  sheetSpeedLoad,
  type Breakdown,
  type BreakdownTerm,
} from '@/utils/rules/fifthEdition';
import { collectModifiers, rollNoteParts, rollNotes, type RollSelector } from '@/utils/rules/effects';
import { rollDiceExpression, rollDiceTerms, sourceTerm } from '@/utils/rules/effects/evaluate';
import type { StatTarget } from '@/utils/rules/effects/model';
import { heavyLoad, tableRulesOf } from '@/utils/rules/tableRules';
import { dieHints } from '@/utils/featureBlocks';
import type { RollWorkings } from '@/components/character-sheets/RollWorkings';

export type CoreProps = Pick<SheetProps, 'character' | 'form' | 'castInForm' | 'rollRules' | 'trackEncumbrance'>;

export interface Modifiers {
  /** Every effect on the character, for what the sheet shows. */
  table: ReturnType<typeof collectModifiers>;
  /** What the rolls use: a public roll leaves the hidden effects out. */
  rolled: ReturnType<typeof collectModifiers>;
  applied: EffectView[];
  heldBack: EffectView[];
  /** The hint a roll carries when a hidden effect is left out of it. */
  leftOut: (on: RollSelector) => string[];
  /** The dice the effects add to these targets ("+1d4" of Bless), empty where none. */
  bonusDice: (...targets: StatTarget[]) => string;
  /** The character's conditions and its token's, one of each, with Unconscious while dying or stable. */
  conditions: string[];
}

/**
 * The sheet's and the token's conditions as one list: the token holds a copy of the sheet's (backend
 * utils/sheetConditions.ts), capitalised where the sheet's are not. Exhausted is left to the exhaustion level.
 */
function oneOfEach(names: unknown[], leveled: boolean): string[] {
  const out = new Map<string, string>();
  for (const name of names) {
    if (typeof name !== 'string') continue;
    const key = conditionKey(name);
    if (key && !(leveled && key === 'exhausted') && !out.has(key)) out.set(key, name.trim().charAt(0).toUpperCase() + name.trim().slice(1));
  }
  return [...out.values()];
}

export function sheetCore({ character, form: formView, castInForm = false, rollRules, trackEncumbrance = true }: CoreProps, tableEffects: EffectView[], ownShown = false) {
  const stored = character.data as FifthEditionCharacterData;
  const held = heldForm(character) ?? null;
  const form = held && formView && !ownShown ? held : null;
  const onOwnPage = !!held && !form;
  const locked = onOwnPage && equipSlotsMode(rollRules?.automation) === 'auto';
  const restsOwn = (ability: string | undefined) => onOwnPage && (held?.mind === 'form' || ['str', 'dex', 'con'].includes(ability ?? ''));
  const data = form && formView ? withForm(stored, formView) : stored;
  // A form refuses a new cast (SRD 5.1) unless the campaign's rule or the druid's Beast Spells lets it through: a lock of
  // its own, not the Equipment slots one. `castOutOfUse` is what the Spells tab and a weapon's Cast rows say of it.
  const beastSpells = held?.mind === 'own' && collectSheetFeatures(data).some((f) => /^beast spells$/i.test(f.name));
  const castRefused = onOwnPage && !castInForm && !beastSpells;
  const castOutOfUse = held && onOwnPage && !castInForm
    ? { off: castRefused, note: castRefused ? `You cannot cast spells as ${held.name}. Concentration on a spell goes on.` : `As ${held.name} you can cast druid spells that need no material component.` }
    : undefined;
  const exhaustionRule = exhaustionRuleOf(rollRules?.rules);
  const tableRules = tableRulesOf(rollRules?.rules);
  const strengthScore = typeof data.stats?.strength?.score === 'number' ? sheetAbilityScore(data, 'strength', data.stats.strength.score) : 0;
  /** Down at 0 hit points; a form has hit points of its own. */
  const down = form ? undefined
    : isDead(data) ? 'Dead' as const
    : isDying(data) ? 'Dying' as const
    : data.hp?.current === 0 && deathSaveStatus(data.deathSaves).stable ? 'Stable' as const : undefined;
  const heavy = !held && heavyLoad(tableRules, trackEncumbrance, data.inventory, strengthScore, data.currency);

  const modsWith = (effects: EffectView[]) => collectModifiers({ sheet: data, applied: effects.filter((e) => !e.pending && !e.effect.off).map((e) => e.effect), mind: form?.mind });
  const table = modsWith(tableEffects);
  // In a form the gear merges or falls: no load.
  const load = sheetSpeedLoad(data, tableRules, trackEncumbrance && !held, strengthScore, table);
  const applied = rollRules?.secret ? tableEffects : tableEffects.filter((e) => !e.hidden);
  const heldBack = tableEffects.filter((e) => !applied.includes(e));
  const rolled = modsWith(applied);
  const leftOut = (on: RollSelector) =>
    heldBack.length > 0 && collectModifiers({ applied: heldBack.filter((e) => !e.pending && !e.effect.off).map((e) => e.effect) }).some(({ modifier: m }) =>
      'target' in m
        ? [`${on.kind}.all`, `${on.kind}.${on.ability}`, `skill.${on.skill}`, `${on.skill}`].includes(m.target)
        : m.kind === 'roll' && m.on.kind === on.kind && (!m.on.ability || m.on.ability === on.ability))
      ? ['A hidden effect is not counted, the roll is public.'] : [];
  const mods: Modifiers = {
    table, rolled, applied, heldBack, leftOut,
    bonusDice: (...targets) => rollDiceExpression(rollDiceTerms(targets, rolled, data)),
    conditions: oneOfEach(
      [...(data.conditions ?? []), ...(rollRules?.tokenConditions ?? []), ...(down === 'Dying' || down === 'Stable' ? ['Unconscious'] : [])],
      (data.exhaustionLevel ?? 0) > 0,
      // The sheet's own concentration has its ring and its count: a token's "Concentrating" would be a second one.
    ).filter((name) => !(!down && data.concentration?.spell && conditionKey(name) === 'concentrating')),
  };

  /** A roll's tooltip text and its hover card lines. */
  const byHand = conditionsOnRollsMode(rollRules?.automation) === 'manual';
  const hints = (on: RollSelector) => (byHand && (on.kind === 'attack' || on.kind === 'check' || on.kind === 'save') ? dieHints(data, on.kind) : []);
  const notes = (text: string, on: RollSelector) => [text, ...(byHand ? [] : rollNotes(data, on, rolled)), ...hints(on), ...leftOut(on)].filter(Boolean).join('\n');
  const workings = (worked: Breakdown, on: RollSelector, lead?: BreakdownTerm, targets: readonly StatTarget[] = []): RollWorkings => {
    const dice = rolled.flatMap((m) => rollDiceTerms(targets, [m], data).map((t) => ({ ...sourceTerm(m.source, 0), dice: t.dice })));
    return {
      ...(lead && { lead }),
      ...(dice.length > 0 && { dice }),
      terms: worked.terms,
      notes: byHand ? [] : rollNoteParts(data, on, rolled),
      hints: [...hints(on), ...leftOut(on)],
    };
  };

  /** Inspiration spent for Advantage (2014) goes with the roll it was armed for. */
  const spendsInspiration = (effect: SheetProps['inspirationEffect']) => effect !== 'reroll' && inspirationCount(data.inspiration) > 0;

  return { stored, data, held, form, formView: form ? formView : undefined, onOwnPage, castRefused, castOutOfUse, down, locked, restsOwn, exhaustionRule, tableRules, load, heavy, mods, byHand, notes, workings, spendsInspiration };
}

export type SheetCore = ReturnType<typeof sheetCore>;
