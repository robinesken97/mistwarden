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
import { HEAVY_FOR_SMALL, heavyReason } from './rules/attackAutomation';
import { sheetRollReasons, situationOffers, type SituationOffer, type SourcedModifier } from './rules/effects/evaluate';
import { againstFoe } from './rules/effects/states';
import type { RollSelector } from './rules/effects/model';
import { targetReasons, type AttackTarget, type TargetContext } from './rules/targetContext';
import {
  conditionsOnRollsMode,
  exhaustionRuleOf,
  rollModeFor,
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
  /** For an attack: the target as the map tells it (rules/targetContext.ts); its conditions count as "Target <condition>". */
  target?: AttackTarget;
  /** Heavily encumbered under the campaign's encumbrance variant (rules/tableRules.ts heavyLoad): disadvantage on Strength, Dexterity and Constitution tests and attacks. */
  heavyLoad?: boolean;
  /** The attack is a spell attack: it uses the casting ability, so a heavy load does not hinder it (SRD variant: attack rolls that use Strength, Dexterity or Constitution). */
  spellAttack?: boolean;
}

/** The attack's name in its purpose (rollPurposes.ts attackPurpose), what the sheet adds in brackets aside. */
const attackNameIn = (purpose: string): string | undefined => /^(.+) Attack(?: \(.*)?$/.exec(purpose)?.[1];

export interface RolledInMode {
  expression: string;
  purpose: string;
  /** With `conditions`, in `auto` and `suggest`: the mode the rules give (the one rolled in `auto`). */
  ruledMode?: RollMode;
  /** With `conditions`, in `auto` and `suggest`: what changed it. */
  reasons?: RollModeReason[];
  /** A condition fails the roll outright. */
  autoFail?: boolean;
  /** With `conditions`, in `auto` and `suggest`: the mode the roll is made in (the roll menu's selected segment). */
  mode?: RollMode;
}

/** The roll as an effect's selector names it. */
export function selectorOf({ kind, ability, skill }: Pick<RollConditions, 'kind' | 'ability' | 'skill'>): RollSelector {
  const key = ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.findIndex((name) => name === ability)] as AbilityKey | undefined;
  return { kind, ...(key && { ability: key }), ...(skill && { skill }) };
}

/** The roll with what the switches that are on add to its bonus; of two that double the proficiency bonus one counts. Their names go into its purpose. */
export function withTold(expression: string, purpose: string, told: readonly SituationOffer[]): { expression: string; purpose: string } {
  const best = told.reduce<SituationOffer | null>((top, o) => (o.plus > (top?.plus ?? 0) ? o : top), null);
  return best ? { expression: `${expression}+${best.plus}`, purpose: `${purpose} (${best.name}: double proficiency)` } : { expression, purpose };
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
  if (automation === 'manual') {
    // The map's target is told, never rolled: its reasons come back for the menu, the mode stays the player's.
    if (!conditions.target || conditions.kind !== 'attack') return inMode(expression, purpose, mode, gameSystem);
    return { ...inMode(expression, purpose, mode, gameSystem), reasons: targetReasons(conditions.target) };
  }
  const told = conditions.situation?.told?.length ? situationOffers(conditions.sheet, selectorOf(conditions), conditions.effects ?? []).filter((o) => conditions.situation!.told!.includes(o.key)) : [];
  ({ expression, purpose } = withTold(expression, purpose, told));
  // What features give this roll; a context tag the sheet cannot know makes a reason conditional, told only by the table.
  const selector = selectorOf(conditions);
  // A mark that hinders the attacker against others is among the target's reasons (targetContext.ts markReasons).
  const tags = { ...(conditions.target && { notVsMarker: false }), ...Object.fromEntries((conditions.situation?.context ?? []).map((tag) => [tag, true])) };
  const effects = conditions.target?.ids && conditions.effects ? againstFoe(conditions.effects, conditions.target.ids) : conditions.effects;
  const fromEffects = effects?.length ? sheetRollReasons(conditions.sheet, selector, effects, tags) : [];
  fromEffects.push(...told.filter((o) => o.does === 'adv').map((o): RollModeReason => ({ label: o.name, effect: 'adv' })));
  const fromTarget = conditions.target && conditions.kind === 'attack' ? targetReasons(conditions.target) : [];
  // SRD 5.1, Heavy: counted whatever the target, named in the menu alone (ruleNote).
  const attackName = conditions.kind === 'attack' && !conditions.spellAttack ? attackNameIn(purpose) : undefined;
  const heavy = attackName ? heavyReason(conditions.sheet, attackName, conditions.effects ?? []) : null;
  const ruled = rollModeInSituation({
    kind: conditions.kind,
    ability: conditions.ability,
    conditions: conditions.conditions,
    exhaustion: conditions.exhaustion,
    chosenMode: mode,
    exhaustionRule: exhaustionRuleOf(conditions.rules),
    within5ft: conditions.within5ft,
    extra: [...fromEffects, ...fromTarget, ...(heavy ? [heavy] : [])],
    heavyLoad: conditions.heavyLoad && !conditions.spellAttack,
  }, conditions.situation);
  const extra = { ruledMode: ruled.mode, reasons: ruled.reasons, autoFail: ruled.autoFail };
  // The log line names what the rules did: "Sword Attack (Disadvantage: Poisoned)". A floor is no mode and a reason that waits on a context is not counted: both are in the roll's breakdown (rollNotes), not here.
  const why = ruled.reasons.filter((r) => !r.conditional && r.label !== 'Chosen' && r.effect !== 'min' && r.effect !== 'minTotal');
  const labels = getModeLabels(gameSystem);
  const named = (rolledMode: RollMode, note: string) => (note ? `${purpose} (${note})` : inMode(expression, purpose, rolledMode, gameSystem).purpose);
  if (automation === 'suggest') {
    // What the player told with a tap is their own choice, as a picked mode is: it sets the mode rolled.
    // The map's target (`target`) is no tap: in `suggest` it is only highlighted, never rolled.
    const taken = conditions.situation ? rollModeInSituation({
      kind: conditions.kind, ability: conditions.ability, chosenMode: mode,
      conditions: (conditions.conditions ?? []).filter((c) => typeof c === 'string' && c.toLowerCase() === 'frightened'),
      extra: conditions.situation.context?.length ? fromEffects : fromEffects.filter((r) => told.some((o) => o.does === 'adv' && o.name === r.label)),
    }, conditions.situation).mode : mode;
    const differs = ruled.mode !== taken || ruled.autoFail || ruled.modifier !== 0;
    const note = differs && why.length ? `${labels[taken]}, the rules say ${ruleNote(ruled, why, labels) || labels[ruled.mode]}` : '';
    return { ...inMode(expression, purpose, taken, gameSystem), ...(note && { purpose: named(taken, note) }), ...extra, mode: taken };
  }
  if (ruled.autoFail) return { ...autoFailRoll(purpose, ruled.reasons), ...extra };
  const penalised = ruled.modifier ? `${expression}${ruled.modifier}` : expression;
  const rolled = inMode(penalised, purpose, ruled.mode, gameSystem);
  const note = why.length ? ruleNote(ruled, why, labels) : '';
  return { ...rolled, ...(note && { purpose: named(ruled.mode, note) }), ...extra, mode: ruled.mode };
}

/** What an attack on a mapped target is rolled in, as the campaign's `conditionsOnRolls` says. */
export interface TargetMode {
  /** The mode rolled. */
  mode: RollMode;
  /** `suggest` only: the mode the rules give, to highlight; null where it is the one rolled or nothing is suggested. */
  highlight: RollMode | null;
  /** The reasons, for the menu to show: the attacker's and the target's conditions, and the player's choice. */
  reasons: RollModeReason[];
}

/**
 * The campaign's `conditionsOnRolls` applied to a target context
 * (rules/targetContext.ts) and the mode the player picked: `auto` rolls in the
 * mode the rules give (the pick counted with them, so an advantage and a
 * disadvantage cancel); `suggest` rolls the pick and highlights the rules'
 * mode where it differs; `manual` rolls the pick and gives the reasons only.
 */
export function targetModeFor(ctx: Pick<TargetContext, 'reasons'>, automation: unknown, chosen: RollMode = 'normal'): TargetMode {
  const ruled = rollModeFor({ kind: 'attack', chosenMode: chosen, extra: ctx.reasons });
  const mode = conditionsOnRollsMode(automation);
  if (mode === 'auto') return { mode: ruled.mode, highlight: null, reasons: ruled.reasons };
  if (mode === 'suggest') return { mode: chosen, highlight: ruled.mode !== chosen ? ruled.mode : null, reasons: ruled.reasons };
  return { mode: chosen, highlight: null, reasons: ctx.reasons };
}

/**
 * A roll a condition fails outright, as the log takes it: no dice (a total of
 * 0) and the purpose naming why, "Dexterity Save (Automatic failure: Stunned)".
 */
export function autoFailRoll(purpose: string, reasons: readonly RollModeReason[]): { expression: string; purpose: string } {
  const why = reasons.filter((r) => r.effect === 'fail' && !r.conditional).map((r) => r.label).join(', ');
  return { expression: '0', purpose: `${purpose} (Automatic failure: ${why})` };
}

/** A reason only its roller reads is not named, the mode it gives is: "Disadvantage". Others: "Disadvantage: Poisoned", "Normal: Invisible, Poisoned cancel", "fails: Paralyzed", "no advantage: Elusive", "Exhaustion 2 -4". */
function ruleNote(ruled: { mode: RollMode; autoFail: boolean }, why: RollModeReason[], labels: Record<RollMode, string>): string {
  const told = why.filter((r) => r.label !== HEAVY_FOR_SMALL);
  const kept = told.length < why.length;
  const names = (effects: RollModeReason['effect'][]) => told.filter((r) => effects.includes(r.effect)).map((r) => r.label);
  const parts: string[] = [];
  if (ruled.autoFail) parts.push(`fails: ${names(['fail']).join(', ')}`);
  if (names(['success']).length) parts.push(`succeeds: ${names(['success']).join(', ')}`);
  const modes = names(['adv', 'dis']);
  // An advantage the kept reason cancels would tell of it.
  if (kept && (ruled.mode === 'normal' || !modes.length)) { if (ruled.mode !== 'normal') parts.push(labels[ruled.mode]); } else if (modes.length) parts.push(ruled.mode === 'normal' ? `${labels.normal}: ${modes.join(', ')} cancel` : `${labels[ruled.mode]}: ${modes.join(', ')}`);
  if (names(['noAdv']).length) parts.push(`no advantage: ${names(['noAdv']).join(', ')}`);
  for (const r of why) if (r.effect === 'modifier') parts.push(`${r.label} ${r.amount}`);
  return parts.join(', ');
}

function inMode(expression: string, purpose: string, mode: RollMode, gameSystem: string | null): { expression: string; purpose: string } {
  if (mode === 'normal' || !systemSupportsAdvantage(gameSystem)) return { expression, purpose };
  const rolled = mode === 'advantage' ? withAdvantage(expression) : withDisadvantage(expression);
  if (rolled === expression) return { expression, purpose };
  return { expression: rolled, purpose: `${purpose} (${getModeLabels(gameSystem)[mode]})` };
}
