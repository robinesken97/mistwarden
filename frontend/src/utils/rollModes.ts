// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

/**
 * Rolling a d20 test in a mode: Normal, Advantage or Disadvantage, as each
 * game system names them. The roll pickers' Roll mode, a sheet's Roll mode
 * and a sheet's right-click and press-and-hold menu all roll through
 * `applyRollMode`.
 */

import { withAdvantage, withDisadvantage } from './characterRolls';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, type AbilityKey } from './rules/fifthEdition';
import { sheetRollReasons, type SourcedModifier } from './rules/effects/evaluate';
import type { RollSelector } from './rules/effects/model';
import {
  conditionsOnRollsMode,
  exhaustionRuleOf,
  rollModeInSituation,
  type D20RollKind,
  type RollSituation,
  type FifthEditionAbilityName,
  type RollModeReason,
} from './rules/fifthEdition';

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

/** The three, in the order every selector lists them. */
export const ROLL_MODES: readonly RollMode[] = ['normal', 'advantage', 'disadvantage'];

const DEFAULT_LABELS: Record<RollMode, string> = { normal: 'Normal', advantage: 'Advantage', disadvantage: 'Disadvantage' };

// The selector is hidden for Horror d100 (systemSupportsAdvantage), so a
// roll there is always Normal, and it takes the default names.
const MODE_LABELS: Record<string, Record<RollMode, string>> = {
  FIFTH_EDITION: DEFAULT_LABELS,
  FANTASY_D20: { normal: 'Normal', advantage: 'Fortune', disadvantage: 'Misfortune' },
};

export function getModeLabels(gameSystem: string | null): Record<RollMode, string> {
  return MODE_LABELS[gameSystem ?? ''] ?? DEFAULT_LABELS;
}

/** Whether the system rolls a d20 twice for advantage or disadvantage, so the selector is shown. */
export function systemSupportsAdvantage(gameSystem: string | null): boolean {
  return gameSystem === 'FIFTH_EDITION' || gameSystem === 'FANTASY_D20';
}

/**
 * What the sheet knows that can change a 5E d20 roll: the roll's kind and
 * ability, the character's conditions and exhaustion, and the campaign's
 * `conditionsOnRolls` mode and exhaustion rule.
 */
export interface RollConditions {
  kind: D20RollKind;
  ability?: FifthEditionAbilityName | null;
  conditions?: readonly string[] | null;
  exhaustion?: unknown;
  /** Campaign.automation. */
  automation?: unknown;
  /** Campaign.rules. */
  rules?: unknown;
  within5ft?: boolean;
  /** What the table told in the roll menu: the fear source in sight, a prone target's distance, the context tags that hold. */
  situation?: RollSituation;
  /** What features give this roll (rules/effects): the sheet, its effect modifiers (sheetModifiers, plus the table's) and, for a skill's check, the skill's key. */
  sheet?: unknown;
  effects?: readonly SourcedModifier[];
  skill?: string;
}

export interface RolledInMode {
  expression: string;
  purpose: string;
  /** With `conditions`, in `auto` and `suggest`: the mode the rules give (the one rolled in `auto`). */
  ruledMode?: RollMode;
  /** With `conditions`, in `auto` and `suggest`: what changed it. */
  reasons?: RollModeReason[];
  /** A condition fails the roll outright. */
  autoFail?: boolean;
}

/**
 * A d20 test (an ability check, a save, a skill, an attack) as it is rolled
 * in `mode`. 5E's advantage and disadvantage, and Fantasy d20's fortune
 * and misfortune, roll the d20 twice and keep the higher or the lower, so a
 * leading `1d20` becomes `2d20kh1` or `2d20kl1` and the purpose names the
 * mode, which is how the dice log says so. Normal, a system with no such rule
 * (a Horror d100 roll is always one d100), and a roll
 * that does not begin with one d20 come back as they were. The caller decides
 * what is a test: a damage roll or a hit die is never passed here.
 *
 * With `conditions` on a 5E roll, the character's conditions and exhaustion
 * count as the campaign's `conditionsOnRolls` says (rules/fifthEdition.ts
 * rollModeInSituation): `auto` rolls in the mode they give, with the 2024
 * exhaustion penalty added, and a roll a condition fails outright (a Stunned
 * creature's Dexterity save) is no roll: it is logged as an automatic failure
 * with the reason (autoFailRoll); `suggest` rolls in `mode` and returns the
 * reasons, the player choosing to fail it; `manual` is as without them.
 */
export function applyRollMode(
  expression: string,
  purpose: string,
  mode: RollMode,
  gameSystem: string | null,
  conditions?: RollConditions,
): RolledInMode {
  if (!conditions || gameSystem !== 'FIFTH_EDITION') return inMode(expression, purpose, mode, gameSystem);
  const automation = conditionsOnRollsMode(conditions.automation);
  if (automation === 'manual') return inMode(expression, purpose, mode, gameSystem);
  // What features give this roll; a context tag the sheet cannot know makes a reason conditional, told only by the table.
  const key = ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.findIndex((name) => name === conditions.ability)] as AbilityKey | undefined;
  const selector: RollSelector = { kind: conditions.kind, ...(key && { ability: key }), ...(conditions.skill && { skill: conditions.skill }) };
  const told = Object.fromEntries((conditions.situation?.context ?? []).map((tag) => [tag, true]));
  const fromEffects = conditions.effects?.length ? sheetRollReasons(conditions.sheet, selector, conditions.effects, told) : [];
  const ruled = rollModeInSituation({
    kind: conditions.kind,
    ability: conditions.ability,
    conditions: conditions.conditions,
    exhaustion: conditions.exhaustion,
    chosenMode: mode,
    exhaustionRule: exhaustionRuleOf(conditions.rules),
    within5ft: conditions.within5ft,
    extra: fromEffects,
  }, conditions.situation);
  const extra = { ruledMode: ruled.mode, reasons: ruled.reasons, autoFail: ruled.autoFail };
  // The log line names what the rules did: "Sword Attack (Disadvantage: Poisoned)". A feature's reason that holds only in a context says so: "Advantage if the save is against magic: Gnome Cunning".
  const why = ruled.reasons.filter((r) => !r.conditional && r.label !== 'Chosen');
  const ifs = ruled.reasons.filter((r) => r.conditional && fromEffects.includes(r));
  const labels = getModeLabels(gameSystem);
  const named = (rolledMode: RollMode, note: string) => (note ? `${purpose} (${note})` : inMode(expression, purpose, rolledMode, gameSystem).purpose);
  if (automation === 'suggest') {
    // What the player told with a tap is their own choice, as a picked mode is: it sets the mode rolled.
    const taken = conditions.situation ? rollModeInSituation({
      kind: conditions.kind, ability: conditions.ability, chosenMode: mode,
      conditions: (conditions.conditions ?? []).filter((c) => typeof c === 'string' && c.toLowerCase() === 'frightened'),
      extra: conditions.situation.context?.length ? fromEffects : [],
    }, conditions.situation).mode : mode;
    const differs = ruled.mode !== taken || ruled.autoFail || ruled.modifier !== 0;
    const note = differs && why.length ? `${labels[taken]}, the rules say ${ruleNote(ruled, why, labels, ifs)}` : '';
    return { ...inMode(expression, purpose, taken, gameSystem), ...(note && { purpose: named(taken, note) }), ...extra };
  }
  if (ruled.autoFail) return { ...autoFailRoll(purpose, ruled.reasons), ...extra };
  const penalised = ruled.modifier ? `${expression}${ruled.modifier}` : expression;
  const rolled = inMode(penalised, purpose, ruled.mode, gameSystem);
  const note = why.length || ifs.length ? ruleNote(ruled, why, labels, ifs) : '';
  return { ...rolled, ...(note && { purpose: named(ruled.mode, note) }), ...extra };
}

/**
 * A roll a condition fails outright, as the log takes it: no dice (a total of
 * 0) and the purpose naming why, "Dexterity Save (Automatic failure: Stunned)".
 */
export function autoFailRoll(purpose: string, reasons: readonly RollModeReason[]): { expression: string; purpose: string } {
  const why = reasons.filter((r) => r.effect === 'fail' && !r.conditional).map((r) => r.label).join(', ');
  return { expression: '0', purpose: `${purpose} (Automatic failure: ${why})` };
}

/**
 * "Disadvantage: Poisoned", "Normal: Invisible, Poisoned cancel", "fails: Paralyzed", "Exhaustion 2 -4", and what features
 * give: "no advantage: Elusive", "a d20 counts as at least 10: Reliable Talent", "total counts as at least 18: Indomitable Might",
 * and, for a reason that holds in a context the sheet cannot know, "Advantage if the save is against magic: Gnome Cunning".
 * A floor is told, not applied: the dice are rolled as they are.
 */
function ruleNote(ruled: { mode: RollMode; autoFail: boolean }, why: RollModeReason[], labels: Record<RollMode, string>, ifs: readonly RollModeReason[] = []): string {
  const names = (effects: RollModeReason['effect'][]) => why.filter((r) => effects.includes(r.effect)).map((r) => r.label);
  const parts: string[] = [];
  if (ruled.autoFail) parts.push(`fails: ${names(['fail']).join(', ')}`);
  if (names(['success']).length) parts.push(`succeeds: ${names(['success']).join(', ')}`);
  const modes = names(['adv', 'dis']);
  if (modes.length) parts.push(ruled.mode === 'normal' ? `${labels.normal}: ${modes.join(', ')} cancel` : `${labels[ruled.mode]}: ${modes.join(', ')}`);
  if (names(['noAdv']).length) parts.push(`no advantage: ${names(['noAdv']).join(', ')}`);
  for (const r of why) {
    if (r.effect === 'modifier') parts.push(`${r.label} ${r.amount}`);
    if (r.effect === 'min') parts.push(`a d20 counts as at least ${r.amount}: ${r.label}`);
    if (r.effect === 'minTotal') parts.push(`total counts as at least ${r.amount}: ${r.label}`);
  }
  const outcome = (r: RollModeReason) => ({
    adv: labels.advantage, dis: labels.disadvantage, fail: 'Automatic failure', success: 'Automatic success', noAdv: 'No advantage',
    min: `A d20 counts as at least ${r.amount}`, minTotal: `The total counts as at least ${r.amount}`, modifier: `${r.amount}`,
  })[r.effect];
  for (const r of ifs) parts.push(`${outcome(r)} if ${r.conditional}: ${r.label}`);
  return parts.join(', ');
}

function inMode(expression: string, purpose: string, mode: RollMode, gameSystem: string | null): { expression: string; purpose: string } {
  if (mode === 'normal' || !systemSupportsAdvantage(gameSystem)) return { expression, purpose };
  const rolled = mode === 'advantage' ? withAdvantage(expression) : withDisadvantage(expression);
  if (rolled === expression) return { expression, purpose };
  return { expression: rolled, purpose: `${purpose} (${getModeLabels(gameSystem)[mode]})` };
}
