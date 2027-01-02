// Added for Mistwarden on 2026-12-25.
/**
 * What follows a hit or a failed save, planned before anything is rolled: the riders of the stat block entry a creature
 * acts with (creatureRiders.ts) and the triggers of a sheet's features, items and effects (rules/effects/model.ts Trigger)
 * as one list of the same shape, which services/hitFollowUps.ts runs. Pure.
 *
 * What the SRD text says and no field holds is never dropped: it is in `notes`, for the DM.
 */

import { ENTRY_LISTS, baseEntryName, entriesOf } from './creatureActions';
import { followUpEffectName, followUpEffectSource, riderClock, riderEffect, ridersOf, type CreatureRider } from './creatureRiders';
import { ABILITY_LABELS, costAmount, costPayerNames, fifthEditionSpellSaveDC, type FeatureCost } from './rules/fifthEdition';
import { formulaValue } from './rules/effects/formula';
import { mappingName } from './rules/effects/resync';
import { ammoKindOf, weaponAmmoKind } from './rules/itemUse';
import type { DamageRollPart } from './rules/effects/damageParts';
import type { BonusAttackBy } from './rules/effects/bonusAttacks';
import type { HitPart } from './rules/effects/res';
import type { FollowUpLasting } from './rules/effects/combatEvent';
import type { SourcedTrigger } from './rules/effects/evaluate';
import { DICE_SIDES } from './rules/effects/model';
import type { AbilityKey, DamageType, DiceFormula, Effect, EffectCondition, FeatureTable, Formula, Modifier, Trigger, TurnHook } from './rules/effects/model';

/** What a follow-up keeps on a character's sheet, its dice not rolled yet. `diesAtZero` of a maximum is only said: it always does (services/lastingChanges.ts). */
export type PlannedLasting = Exclude<FollowUpLasting, { kind: 'score' } | { kind: 'hpMax' }>
  | (Extract<FollowUpLasting, { kind: 'hpMax' }> & { diesAtZero?: true })
  | (Omit<Extract<FollowUpLasting, { kind: 'score' }>, 'reduceBy'> & { dice: string });

export interface PlannedFollowUp {
  /** The entry's or the feature's name: the DM's to read. */
  name: string;
  from: 'action' | 'feature';
  /** Made by the creature hit, before anything else; none after a save that failed already. */
  save?: { ability: AbilityKey; dc: number; half: boolean };
  maxSize?: CreatureRider['maxSize'] | 'oneLarger';
  /** Of a feature that does it once a turn. */
  oncePerTurn?: true;
  /** Of a feature that does it to the first creature hit in a fight's first round. */
  firstRound?: true;
  targetFilter?: CreatureRider['targetFilter'];
  /** Not for an object or a formless creature (the net). */
  needsForm?: true;
  /** The condition everything it leaves hangs on: nothing of it for a creature immune to that one (creatureRiders.ts). */
  hangsOn?: CreatureRider['hangsOn'];
  /** The creature types it is for alone. */
  only?: readonly string[];
  /** What it leaves on the creature. */
  effect: Effect | null;
  /** Whose turns count the effect down. */
  clock: 'source' | 'target';
  /** Damage behind the save, or that cost a use. */
  damage: DamageRollPart[];
  /** Damage of the hit itself, with no save: rolled with the attack's own (plainDamage). */
  plain: DamageRollPart[];
  /** What the attacker must agree to pay, and from what (model.ts Trigger `cost`). */
  cost?: FeatureCost;
  /** One of several things its feature may do, the attacker's to pick (model.ts Trigger `option`). */
  option?: string;
  /** Feet the creature is pushed straight away from the attacker. */
  push?: number;
  /** The push goes toward the attacker instead (srdFeatures.ts `pulls`). */
  pull?: true;
  /** It falls also on one other creature within so many feet of the one hit (model.ts Trigger `second`). */
  second?: number;
  /** `effect` is a mark its creature does not notice, on one creature at a time. */
  mark?: true;
  /** It comes from an effect only the DMs may know of. */
  hidden?: true;
  /** What it leaves on a character until a rest or a spell ends it. */
  lasting?: PlannedLasting;
  /** Hit points it gives the attacker, `temp`orary ones or healing: a number or dice, or what the hit dealt (model.ts Trigger `healDealt`). */
  gains?: { expression: string; temp?: true } | { dealt: 'all' | 'half'; type?: DamageType };
  /** The ward of this feature of the holder's regains so many points (model.ts Trigger `refill`). */
  refill?: { ward: string; points: number };
  /** A roll on a table of its feature's own (model.ts FeatureTable). `state`: that of the row `with` that set it off; `rolled`: what the die showed on the table. */
  table?: FeatureTable & { state?: string; rolled?: number };
  /** The condition a save failed by 5 or more adds to `effect`. */
  failedBy5?: EffectCondition;
  /** It is a coat on the weapon whose hits are counted (services/weaponStates.ts takeCoats). */
  coat?: true;
  /** What it does, in words. */
  does: string;
  /** What is left to the DM. */
  notes: string[];
}

/** The most follow-ups of one hit, and the most characters of one text. */
export const FOLLOW_UPS_MAX = 10;
export const FOLLOW_UP_TEXT_MAX = 500;
export const FOLLOW_UP_NOTES_MAX = 12;
const cut = (text: string): string => (text.length > FOLLOW_UP_TEXT_MAX ? `${text.slice(0, FOLLOW_UP_TEXT_MAX - 1)}…` : text);

const partsText = (parts: readonly DamageRollPart[]): string => parts.map((p) => `${p.expression} ${p.type ?? 'untyped'} damage`).join(' plus ');

function lastsText(effect: Effect, clock: PlannedFollowUp['clock']): string {
  const whose = clock === 'target' ? 'its' : "the attacker's";
  if (effect.hooks?.some((h) => 'end' in h.action)) return ` until the end of ${whose} next turn`;
  if (!effect.duration || !('rounds' in effect.duration)) return '';
  return effect.duration.rounds === 1 ? ` until the start of ${whose} next turn` : ` for ${effect.duration.rounds} rounds`;
}

function effectText(effect: Effect, clock: PlannedFollowUp['clock']): string {
  const conditions = effect.modifiers.flatMap((m) => (m.kind === 'condition' ? [m.condition] : []));
  const repeats = effect.hooks?.some((h) => 'save' in h.action);
  return [
    conditions.join(' and ') || effect.name.toLowerCase(),
    lastsText(effect, clock),
    effect.escape ? ` (escape DC ${effect.escape.dc}${effect.escape.ability ? ` ${ABILITY_LABELS[effect.escape.ability]}` : ''})` : '',
    repeats ? ', saving again each turn' : '',
  ].join('');
}

const ENDS_WORDS = { shortRest: ' until it finishes a short or long rest', longRest: ' until it finishes a long rest', greaterRestoration: ' until a greater restoration spell', removeCurse: '', manual: '' } as const;

/** "its hit point maximum reduced by the necrotic damage it took until it finishes a long rest, at 0 it dies". */
function lastingText(change: PlannedLasting): string {
  if (change.kind === 'curse') return `cursed with ${change.name.toLowerCase()} until a remove curse spell${change.daily ? `, its hit point maximum lower by ${change.daily} every 24 hours, at 0 it dies` : ''}`;
  const what = change.kind === 'hpMax' ? `hit point maximum reduced by the ${change.damage ? `${change.damage} ` : ''}damage it took` : `${ABILITY_LABELS[change.ability]} reduced by ${change.dice}`;
  return `its ${what}${ENDS_WORDS[change.ends]}${change.diesAtZero ? ', at 0 it dies' : ''}`;
}

/** "regains 7 hit points", "gains 4 temporary hit points". */
export const gainsText = (amount: number | string, temp?: boolean): string => (temp ? `gains ${amount} temporary hit points` : `regains ${amount} hit points`);

/** "Constitution saving throw, DC 11: 2d8 poison damage, half on a success". */
function wordsOf(plan: Pick<PlannedFollowUp, 'save' | 'effect' | 'clock' | 'damage' | 'plain' | 'push' | 'pull' | 'lasting' | 'gains'>): string {
  const gives = [
    ...(plan.plain.length ? [`${partsText(plan.plain)} with the hit`] : []),
    ...(plan.damage.length ? [`${partsText(plan.damage)}${plan.save?.half ? ', half on a success' : ''}`] : []),
    ...(plan.effect ? [effectText(plan.effect, plan.clock)] : []),
    ...(plan.push ? [plan.pull ? `pulled ${plan.push} feet closer` : `pushed ${plan.push} feet away`] : []),
    ...(plan.lasting ? [lastingText(plan.lasting)] : []),
    ...(plan.gains ? [`the attacker ${'dealt' in plan.gains ? `regains ${plan.gains.dealt === 'half' ? 'half ' : ''}the ${plan.gains.type ? `${plan.gains.type} ` : ''}damage dealt` : gainsText(plan.gains.expression, plan.gains.temp)}`] : []),
  ].join('; ');
  const save = plan.save ? `${ABILITY_LABELS[plan.save.ability]} saving throw, DC ${plan.save.dc}` : '';
  return cut([save, gives].filter(Boolean).join(': '));
}

// ── A stat block's entry ──

/** The entry a creature acts with: its full name, else the one entry of that name without its notes ("Web (Recharge 5–6)"). Null where none or several fit. */
function entryNamed(statBlock: unknown, name: string) {
  const key = (n: string) => n.trim().toLowerCase();
  const all = ENTRY_LISTS.flatMap((list) => entriesOf(statBlock, list));
  const exact = all.filter((e) => key(e.name) === key(name));
  const found = exact.length ? exact : all.filter((e) => key(baseEntryName(e.name)) === key(baseEntryName(name)));
  return found.length === 1 ? found[0] : null;
}

/** Unread text that is about the attack itself, not about what follows: whom it may be made on, and the damage of another grip, size, range or a halved swarm. */
const SAYS_NOTHING = /^(?:(?:Melee|Ranged|Melee or Ranged) (?:Weapon|Spell) Attack:|(?:in melee )?or \d+ (?:\([^)]*\) )?[a-z]+ damage\b)/i;

/** The lasting change a rider gives, if any. The spell of the one end the text calls `manual` is greater restoration. */
function lastingOf({ hpMaxReduction: max, scoreReduction: score, curse }: CreatureRider): PlannedLasting | null {
  if (max) return { kind: 'hpMax', ...(max.type && { damage: max.type }), ends: max.until === 'manual' ? 'greaterRestoration' : max.until ?? 'manual', ...(max.diesAtZero && { diesAtZero: true }) };
  if (score) return { kind: 'score', ability: score.ability, dice: score.dice, ends: score.until ?? 'manual', ...(score.diesAtZero && { diesAtZero: true }) };
  return curse ? { kind: 'curse', ...curse, ends: 'removeCurse' } : null;
}

/**
 * The follow-ups of the entry `name` of a stat block. `after`: a hit, or a failed save with this ability and DC, which stands
 * for the rider's own; where several differ, only those of that DC. The entry's text no rider holds goes with the last
 * one, or alone, as a follow-up of notes. Empty for an entry with neither.
 */
export function actionFollowUps(statBlock: unknown, name: string | undefined, after: 'hit' | { ability: AbilityKey; dc: number }): PlannedFollowUp[] {
  const entry = name ? entryNamed(statBlock, name) : null;
  if (!entry) return [];
  const { riders, unread } = ridersOf(entry);
  const own = riders.filter((r) => (after === 'hit' ? r.trigger === 'hit' : r.trigger === 'failedSave' && r.save?.ability === after.ability));
  const fits = after === 'hit' || new Set(own.map((r) => r.save!.dc)).size <= 1 ? own : own.filter((r) => r.save!.dc === after.dc);
  const left = unread.filter((text) => !SAYS_NOTHING.test(text)).map(cut);
  if (!fits.length) {
    return left.length ? [{ name: baseEntryName(entry.name), from: 'action', effect: null, clock: 'source', damage: [], plain: [], does: '', notes: left.slice(0, FOLLOW_UP_NOTES_MAX) }] : [];
  }
  const plans = fits.map((rider): PlannedFollowUp => {
    const damage = rider.damage.map((d): DamageRollPart => ({ expression: d.dice ?? String(d.average), type: d.type }));
    const effect = riderEffect(rider);
    const lasting = lastingOf(rider);
    const plan = {
      name: rider.name, from: 'action' as const,
      ...(after === 'hit' && rider.save && { save: rider.save }),
      ...(rider.maxSize && { maxSize: rider.maxSize }), ...(rider.targetFilter && { targetFilter: rider.targetFilter }),
      ...(rider.hangsOn && { hangsOn: rider.hangsOn }),
      effect, clock: riderClock(rider), ...(lasting && !effect && { lasting }),
      // A failed save's damage is the request's own.
      damage: after === 'hit' && rider.save ? damage : [], plain: after === 'hit' && !rider.save ? damage : [],
      notes: [...(rider.when === 'turnStart' ? ['For a creature that starts its turn there'] : []), ...(lasting && effect ? [`${lastingText(lasting).replace(/^its/, 'Its')}: set it by hand`] : []), ...(rider.repeatSave?.once && rider.save ? [`The saving throw it repeats once: DC ${rider.save.dc}`] : [])].map(cut),
    };
    return { ...plan, does: wordsOf(plan) };
  });
  const last = plans[plans.length - 1];
  last.notes = [...last.notes, ...left].slice(0, FOLLOW_UP_NOTES_MAX);
  return plans.slice(0, FOLLOW_UPS_MAX);
}

// ── A feature's, an item's or an effect's trigger ──

/** A DC as the holder's sheet gives it, or null. An effect of the table was cast by somebody else: the holder's spell save DC is not its. */
function dcOf(dc: Formula | 'sourceSpellDC', sheet: unknown, applied: boolean): number | null {
  const value = dc === 'sourceSpellDC' ? (applied || !sheet ? null : fifthEditionSpellSaveDC(sheet)) : formulaValue(dc, sheet);
  return value !== null && Number.isInteger(value) && value >= 1 && value <= 40 ? value : null;
}

const diceText = (dice: Formula | DiceFormula, sheet: unknown): string => (typeof dice !== 'object' || !('sides' in dice) ? String(Math.max(0, formulaValue(dice, sheet)))
  : `${Math.max(1, Math.min(100, formulaValue(dice.count, sheet)))}d${dice.sides}`);

/** Whether an attack is made with this weapon of the sheet: its row's name, or one that begins with it ("Longsword (off-hand)"); of ammunition, a weapon that fires it. */
export const withWeapon = (attack: string | undefined, weapon: string): boolean => {
  const [a, w] = [attack, weapon].map((n) => (n ?? '').trim().toLowerCase());
  if (a === w || a.startsWith(`${w} (`)) return true;
  const fired = ammoKindOf({ name: weapon });
  return !!fired && fired === weaponAmmoKind({ name: a });
};

/** What a cost of the feature `name` comes to on this sheet: "1 Ki", or "a use" of its own. */
export const costText = (cost: FeatureCost, sheet: unknown, name: string): string => (costPayerNames(cost)[0] === name && cost.amount === undefined ? 'a use' : `${costAmount(cost, sheet)} ${costPayerNames(cost)[0]}`);

/** Whether a stored trigger's action is one this reads: a hand-edited sheet's may be anything, and one bad entry must not take the others with it. */
const readsAction = ({ action: a }: SourcedTrigger['trigger']): boolean => {
  if (!a || typeof a !== 'object') return false;
  if ('damage' in a) return typeof a.damage === 'number' || (!!a.damage && typeof a.damage === 'object' && (!('sides' in a.damage) || (DICE_SIDES as readonly unknown[]).includes(a.damage.sides)));
  return !('modifiers' in a) || Array.isArray(a.modifiers);
};

/** What a trigger's effect without a condition is called on the creature hit, told apart as one of a name replaces the other; null where none fits. */
const unnamedEffect = (modifiers: readonly Modifier[]): string | null => (modifiers.some((m) => m.kind === 'noReactions') ? 'No reactions'
  : modifiers.some((m) => m.kind === 'bonus' && m.target.startsWith('speed.') && typeof m.amount === 'number' && m.amount < 0) ? 'Slowed'
    : modifiers.some((m) => m.kind === 'roll' && m.on.kind === 'attackAgainst' && m.mode === 'adv') ? 'Open to attacks'
      : modifiers.some((m) => m.kind === 'roll' && m.on.kind === 'attack' && m.mode === 'dis') ? 'Attacks hindered'
        : modifiers.some((m) => m.kind === 'nextHitTaken') ? 'Next hit deals more'
          : modifiers.some((m) => m.kind === 'nextHitDoubled') ? 'Next hit doubled' : null);

/** What a trigger leaves on the creature hit: its modifiers as an effect of their own, and what is said with it. */
function leaves(t: Trigger, modifiers: Modifier[], sheet: unknown, applied: boolean): { effect: Effect; notes: string[] } {
  const conditions = modifiers.flatMap((m): EffectCondition[] => (m.kind === 'condition' ? [m.condition] : []));
  const hooks = (t.hooks ?? []).flatMap((h): TurnHook[] => {
    if (!('save' in h.action)) return [h];
    // Read off the holder's sheet now: the hook would read the creature's it is on (services/effectClock.ts saveDc).
    const again = dcOf(h.action.save.dc, sheet, applied);
    return again === null ? [] : [{ ...h, action: { ...h.action, save: { ...h.action.save, dc: again } } }];
  });
  const unnamed = conditions.length === 0 ? unnamedEffect(modifiers) : null;
  const effect: Effect = {
    name: unnamed ?? followUpEffectName(conditions), source: unnamed ? { kind: 'condition', name: unnamed } : followUpEffectSource(conditions), modifiers,
    duration: t.duration ?? { until: 'manual' }, ...(hooks.length > 0 && { hooks }), tone: 'harmful', ...(t.escape && { escape: t.escape }),
  };
  const lost = (t.hooks?.length ?? 0) - hooks.length;
  // What is said at its turns is said with the hit too: by hand nothing goes on, and nothing would say it.
  const said = hooks.flatMap((h) => ('prompt' in h.action ? [cut(h.action.prompt)] : []));
  return { effect, notes: [...said, ...(lost > 0 ? ['A saving throw it makes again has no known DC: roll it by hand.'] : [])] };
}

/** What of the hit itself a trigger may ask for: whether it was critical, the types it dealt, and whether it came on its attacker's turn and in a fight's first round. */
export interface HitFacts { critical?: boolean; dealt?: readonly HitPart['type'][]; ownTurn?: boolean; firstRound?: boolean; /** The feet of a straight run-up before the attack. */ ranFt?: number }

/** What an effect on the creature hit adds to this hit (model.ts `nextHitTaken`), named after the effect; null for any other effect. */
export function nextHitPlan({ name, modifiers }: Effect): PlannedFollowUp | null {
  const damage = modifiers.flatMap((m) => (m.kind === 'nextHitTaken' ? [{ expression: diceText(m.damage, null), type: m.type }] : []));
  const plan = { name: name.slice(0, 200), from: 'feature' as const, effect: null, clock: 'source' as const, damage, plain: [] };
  return damage.length > 0 ? { ...plan, does: wordsOf(plan), notes: [] } : null;
}

/** The follow-ups the triggers on a hit give (evaluate.ts collectTriggers): a weapon's only for an attack with it, a melee one's only for a `melee` weapon attack, a `weaponAttack` one's never for a spell's (no `attack`), a bonus attack's only for that one (`bonus`). */
export function triggerFollowUps(triggers: readonly SourcedTrigger[], sheet: unknown, attack: string | undefined, melee = false, opportunity = false, bonus?: BonusAttackBy, facts: HitFacts = {}): PlannedFollowUp[] {
  return triggers.filter((t) => readsAction(t.trigger) && (t.weapon === undefined || withWeapon(attack, t.weapon)) && (!t.trigger.melee || melee) && (!t.trigger.weaponAttack || attack !== undefined) && (!t.trigger.opportunity || opportunity) && (!t.trigger.bonus || t.trigger.bonus === bonus)
    && (!t.trigger.critical || facts.critical === true) && (!t.trigger.dealing || facts.dealt?.includes(t.trigger.dealing) === true)
    && (!t.trigger.runUp || (facts.ranFt ?? 0) >= t.trigger.runUp)
    && (!t.trigger.ownTurn || facts.ownTurn === true) && (!t.trigger.firstRound || facts.firstRound === true)).map(({ source, trigger: t, applied }): PlannedFollowUp => {
    const base = {
      name: source.name.slice(0, 200), from: 'feature' as const, effect: null, clock: 'source' as const, damage: [], plain: [], ...(t.cost && { cost: t.cost }), ...(t.option && { option: t.option }),
      ...(t.maxSize && { maxSize: t.maxSize }), ...(t.needsForm && { needsForm: true as const }), ...(t.oncePerTurn && { oncePerTurn: true as const }), ...(t.firstRound && { firstRound: true as const }), ...(t.second && { second: t.second }),
      // What a failed save by 5 adds lasts only while the rest does: none of it for a creature immune to being poisoned.
      ...(t.failedBy5 && { failedBy5: t.failedBy5, hangsOn: 'poisoned' as const }), ...(t.uses && { coat: true as const }),
    };
    const byHand = (does: string, ...notes: string[]): PlannedFollowUp => ({ ...base, does: cut(does), notes: notes.map(cut) });
    if (t.reaction) return byHand('takes a reaction', 'Not run by itself: it costs the reaction.');
    const dc = t.save ? dcOf(t.save.dc, sheet, applied === true) : null;
    if (t.save && dc === null) return byHand(`${ABILITY_LABELS[t.save.ability]} saving throw`, 'Its DC is not known: roll it by hand.');
    const save = t.save && dc !== null ? { save: { ability: t.save.ability, dc, half: t.save.half === true } } : {};
    const a = t.action;
    const deep = t.failedBy5 ? [`A save failed by 5 or more also leaves it ${t.failedBy5}.${t.failedBy5 === 'unconscious' ? ' It wakes up if it takes damage or is shaken awake with an action: end the condition then.' : ''}`] : [];
    if ('damage' in a) {
      const parts = [{ expression: diceText(a.damage, sheet), type: a.type ?? facts.dealt?.[0] ?? null }];
      const also = t.also && leaves(t, t.also, sheet, applied === true);
      const plan = { ...base, ...save, ...(also && { effect: also.effect }), damage: t.save || t.cost ? parts : [], plain: t.save || t.cost ? [] : parts };
      return { ...plan, does: wordsOf(plan), notes: [...(also?.notes ?? []), ...deep] };
    }
    if ('push' in a) {
      const plan = { ...base, ...save, push: a.push };
      return { ...plan, does: wordsOf(plan), notes: [] };
    }
    if ('modifiers' in a && t.mark) {
      // Named after its feature, whose use looks for it (services/featureSave.ts).
      const days = Math.max(1, formulaValue(t.mark.days, sheet));
      const effect: Effect = { name: source.name, source: { kind: 'feature', name: source.name }, modifiers: a.modifiers, duration: { rounds: days * 14400 }, tone: 'harmful' };
      const plan = { ...base, ...save, effect };
      return { ...plan, mark: true, does: `${source.name.toLowerCase()}, unnoticed, for ${days} days`, notes: [] };
    }
    if ('modifiers' in a) {
      const { effect, notes } = leaves(t, a.modifiers, sheet, applied === true);
      const plan = { ...base, ...save, effect };
      return { ...plan, does: wordsOf(plan), notes: [...notes, ...deep] };
    }
    if ('prompt' in a) return { ...base, ...save, does: wordsOf({ ...base, ...save }), notes: [cut(a.prompt)] };
    if ('healDealt' in a) {
      const plan = { ...base, ...save, gains: { dealt: a.healDealt, ...(a.type && { type: a.type }) } };
      return { ...plan, does: wordsOf(plan), notes: [] };
    }
    if ('refill' in a) {
      const points = Math.max(0, formulaValue(a.amount ?? 0, sheet));
      return { ...base, refill: { ward: a.refill, points }, does: cut(`refills ${a.refill} by ${points}`), notes: [] };
    }
    if ('table' in a) return { ...base, table: a.table, does: `rolls 1d${a.table.sides} on its table`, notes: [] };
    if ('heal' in a || 'tempHp' in a) {
      const plan = { ...base, ...save, gains: 'heal' in a ? { expression: diceText(a.heal, sheet) } : { expression: diceText(a.tempHp, sheet), temp: true as const } };
      return { ...plan, does: wordsOf(plan), notes: [] };
    }
    return { ...base, ...save, does: wordsOf({ ...base, ...save }), notes: ['Run it by hand.'] };
  }).map((plan) => (plan.second ? { ...plan, does: cut(`${plan.does}, and the same on another foe within ${plan.second} feet of it`) } : plan)).map((plan) => (plan.cost ? { ...plan, notes: [cut(`Costs ${costText(plan.cost, sheet, plan.name)}`), ...plan.notes] } : plan)).slice(0, FOLLOW_UPS_MAX);
}

/** `plan` as a pull where its feature is one of `pulls` (names as a mapping key holds them); any other as it was. */
export const asPull = (plan: PlannedFollowUp, pulls: ReadonlySet<string>): PlannedFollowUp => {
  if (plan.from !== 'feature' || !plan.push || !pulls.has(mappingName(plan.name))) return plan;
  const pulled = { ...plan, pull: true as const };
  return { ...pulled, does: wordsOf(pulled) };
};

/**
 * The follow-ups' plain damage that the attack's own roll does not hold yet. An entry's ("plus 10 (3d6) necrotic damage") is
 * in it where the roll has a part of that type, or does not say its types; a feature's never is.
 */
export function missingPlainDamage(plans: readonly PlannedFollowUp[], own: readonly DamageRollPart[] | undefined): DamageRollPart[] {
  const holds = (type: DamageRollPart['type']) => !own || own.some((p) => p.type === null || p.type === type);
  return plans.flatMap((p) => p.plain.filter((d) => p.from === 'feature' || !holds(d.type)));
}
