// Added for Mistwarden on 2026-12-25.
/**
 * What an attack or a cast takes of a creature's turn (SRD 5.1, Your Turn; Making an Attack; Casting Time), as pure
 * changes of its economy (websocket/initiativeState.ts TurnEconomy). services/combatCosts.ts reads what a request is and
 * who makes it; services/combatEvents.ts pays before it rolls and gives back what was not rolled.
 *
 * - The first weapon attack opens the Attack action: `action` is marked and `attacks` holds how many are left of it
 *   (Extra Attack, Multiattack). The next ones count down; then Action Surge's additional action opens another, and
 *   Haste's extra action gives one attack, without Extra Attack.
 * - A bonus attack takes the bonus action, once for all it gives (Flurry of Blows: two).
 * - A cast takes the slot its casting time names. Its later rays take nothing but one of its rays.
 *
 * `takeTurn` never refuses: it says what is against the rules (`problems`), and the caller decides (automation, the DM).
 * Where there is one, nothing is taken that is not there, but the attack or cast is on record all the same: a bonus
 * action spell cast against the rule is still a bonus action spell to the next one.
 */

import type { CountedAct, OpenBonus, StraightWalk, TurnEconomy } from '../websocket/initiativeState';
import { BONUS_ATTACKS, isUnlockedAttack, unlockedWith, STRAIGHT_FT, type AttackFacts, type BonusAttackBy, type BonusUnlock } from '../utils/rules/effects/bonusAttacks';

export { BONUS_ATTACKS };
export type BonusAttack = BonusAttackBy;

/** What a request takes of the turn. */
export type TurnCost =
  | {
    kind: 'attack';
    /** Weapon attacks the Attack action gives; null where the stat block does not say. */
    count: number | null;
    /** A stat block's Multiattack gives that count. */
    multi?: boolean;
    /** A grapple or shove: "you can use the Attack action to make a special melee attack" (SRD 5.1), so no part of a Multiattack, nor Haste's one weapon attack. */
    contest?: boolean;
    light?: boolean; monk?: boolean;
    /** Made with a net: "you can make only one attack regardless of the number of attacks you can normally make" (SRD 5.1, Special Weapons). */
    net?: boolean;
    /** Made with a weapon that has the loading property (SRD 5.1): one shot an action with each of the `shots` weapons of that name. */
    loading?: { weapon: string; shots: number };
    /** Haste is on the creature: its extra action may pay. `haste`: the player asks for it before the action is used up. */
    hasted?: boolean; haste?: boolean;
    /** One of the attacks of a feature that takes the whole action for one against each creature near (Whirlwind Attack, Volley), and on which creature. */
    sweep?: { feature: string; target: string };
    /** The attacks beyond the action's that this one may be (combatCosts.ts extrasFor): taken in this order, each once a turn. */
    extras?: ExtraAttack[];
    /** The feature it gives up its advantage for. */
    forgo?: string;
    aim?: CountedAct['aim'];
  }
  /** Part of the Multiattack that is no attack ("can use its Frightful Presence"): it opens the action and takes no attack. */
  | { kind: 'multiattackUse'; count: number | null; multi: true }
  | { kind: 'bonusAttack'; by: BonusAttack; light?: boolean; /** Goes with `by` 'unlocked'. */ wants?: UnlockedWish; /** Flurry of Blows may go on for this many strikes, each against another creature. */ more?: { feature: string; attacks: number }; aim?: CountedAct['aim'] }
  /** A cast: `slot` null where its casting time is not known. `rays`: how many attacks the spell gives, where it says so. */
  | { kind: 'cast'; slot: 'action' | 'bonus' | 'reaction' | null; cantrip: boolean; group?: string; rays?: number; /** A reaction on another creature's turn: the rule of the bonus action spell is for the caster's own. */ offTurn?: boolean }
  /** A later attack of a cast counted this turn. */
  | { kind: 'ray'; group: string }
  /** A stat block's action or bonus action that is no attack, or a running spell gone on with: one attack, `group` its group. */
  | { kind: 'slot'; slot: 'action' | 'bonus' | 'reaction'; group?: string };

/** An attack, shove or grapple said to be opened this turn: by `feature` where it is named; `all`: the DM's, who knows of every event; `at`: where the token stands. */
export interface UnlockedWish { do: OpenBonus['do']; feature?: string; attack?: AttackFacts; all: boolean; at?: { x: number; y: number } }

/** One more attack a feature gives (model.ts `extraAttack`), and the dice it adds to that attack's damage. */
export interface ExtraAttack { feature: string; dice?: { count: number; sides: number } }

/** `open`: the opened attack, shove or grapple that was taken. `extra`: the attack beyond the action's that was. */
export interface Taking { economy: TurnEconomy; problems: string[]; open?: OpenBonus; extra?: ExtraAttack }

/** The record keeps this many: a turn has far fewer, and the DM's has no end. */
const COUNTED_MAX = 60;
const USED = { action: 'The action is used this turn', bonus: 'The bonus action is used this turn', reaction: 'The reaction is used this round' } as const;

const recorded = (e: TurnEconomy, act: CountedAct): TurnEconomy => ({ ...e, counted: [...(e.counted ?? []), act].slice(-COUNTED_MAX) });
const second = (e: TurnEconomy) => (e.surged ? { second: true as const } : {});

/** The Attack action opened, `made` attacks of it made. */
const opened = (e: TurnEconomy, { count, multi }: { count: number | null; multi?: boolean }, made: 0 | 1): TurnEconomy =>
  ({ ...e, action: true, attacks: { left: count === null ? null : Math.max(0, count - made), of: count, ...second(e), ...(multi && { multi: true }) } });

export const NET_ALONE = 'With a net you make only one attack with the action, and another was made with it';
/** Whether the open Attack action has an attack behind it, so that a net is not its only one. */
const attacked = ({ attacks }: TurnEconomy): boolean => !!attacks && !attacks.multi && attacks.left !== null && attacks.of !== null && attacks.left > 0 && attacks.left < attacks.of;

export const LOADED_ONCE = 'A weapon with the loading property makes one shot an action, whatever the number of attacks';
/** Whether every weapon of that name has made its shot of this action: the turn's, Action Surge's or Haste's. */
const shotMade = (e: TurnEconomy, { loading }: Extract<TurnCost, { kind: 'attack' }>, act: Pick<CountedAct, 'took' | 'second'>): boolean =>
  !!loading && (e.counted ?? []).filter((p) => p.loaded === loading.weapon && p.took === act.took && p.second === act.second).length >= loading.shots;

/** Whether this strike goes on with a Flurry of Blows whose two are made: every one of them, and this, against another creature. */
export function flurryGoesOn(e: TurnEconomy, cost: TurnCost | null): boolean {
  if (cost?.kind !== 'bonusAttack' || cost.by !== 'flurry' || !cost.more || !cost.aim || e.bonusAttacks?.left !== 0) return false;
  const at = (e.counted ?? []).flatMap((p) => (p.took === 'bonus' && p.aim ? [p.aim.target] : []));
  return at.length < e.bonusAttacks.of + cost.more.attacks && new Set([...at, cost.aim.target]).size === at.length + 1;
}

/** One weapon attack out of the Attack action, an extra one, Action Surge's or Haste's; null where none is left. */
function takeAttack(e: TurnEconomy, cost: Extract<TurnCost, { kind: 'attack' }>): { economy: TurnEconomy; act: Omit<CountedAct, 'id'>; extra?: ExtraAttack } | null {
  const byHaste = () => ({ economy: { ...e, hasteUsed: true as const }, act: { took: 'haste' as const } });
  if (cost.haste) return cost.hasted && !e.hasteUsed ? byHaste() : null;
  // Haste's action gives the net the one attack it has.
  if (cost.net && cost.hasted && !e.hasteUsed && attacked(e)) return byHaste();
  // A net after another weapon is alone with an action that is still free (Action Surge); the attack left of the first one stays.
  if (cost.net && !e.action && attacked(e)) return { economy: { ...e, action: true }, act: { took: 'action', ...second(e) } };
  const open = e.attacks;
  if (open && cost.loading && shotMade(e, cost, { took: 'attack', ...(open.second && { second: true }) })) {
    // The next shot is another action's: Action Surge's, with what the first one has left beside it, else Haste's.
    if (!e.action) {
      const next = opened(e, cost, 1);
      const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
      return { economy: { ...next, attacks: { ...next.attacks!, left: sum(next.attacks!.left, open.left), of: sum(next.attacks!.of, open.of) } }, act: { took: 'attack', ...second(e), before: open } };
    }
    if (cost.hasted && !e.hasteUsed) return byHaste();
  }
  if (open && !(cost.contest && open.multi) && (open.left === null || open.left > 0)) {
    return { economy: { ...e, attacks: { ...open, left: open.left === null ? null : open.left - 1 } }, act: { took: 'attack', ...(open.second && { second: true }) } };
  }
  // Before another action is begun for it: what lets it be made may not hold for a later attack.
  const extra = (e.counted ?? []).some((p) => p.attack && p.took === 'attack') ? cost.extras?.find((x) => !e.counted!.some((p) => p.extra === x.feature)) : undefined;
  if (extra) return { economy: e, act: { took: 'attack', ...(open?.second && { second: true }), extra: extra.feature }, extra };
  if (!e.action) return { economy: opened(e, cost, 1), act: { took: 'attack', ...second(e) } };
  return cost.hasted && !e.hasteUsed ? byHaste() : null;
}

/** The creatures the sweep under way was made against, null where `feature` has none under way: Action Surge's action begins another. */
export function sweepTargets(e: TurnEconomy | undefined, feature: string): string[] | null {
  const made = (e?.counted ?? []).flatMap((p) => (p.sweep?.feature === feature && p.took && !!p.second === !!e!.surged ? [p.sweep.target] : []));
  return made.length > 0 ? made : null;
}

/** The feet a creature that stands `at` has walked straight toward `target`, right before what it does now; 0 where an attack or a cast came since, or the walk led elsewhere. Both places are middles of tokens' spaces but for `at`'s own corner, `corner`. */
export function ranStraight(e: TurnEconomy | undefined, { corner, at, target }: Record<'corner' | 'at' | 'target', { x: number; y: number }>): number {
  const walk = e?.straight;
  if (!walk || walk.acts !== (e!.counted?.length ?? 0) || walk.at.x !== corner.x || walk.at.y !== corner.y) return 0;
  return walk.step.x * (target.x - at.x) + walk.step.y * (target.y - at.y) > 0 ? walk.feet : 0;
}

const walkedStraight = (walk: StraightWalk | undefined, e: TurnEconomy, at: UnlockedWish['at']): boolean =>
  !!walk && walk.feet >= STRAIGHT_FT && walk.acts === (e.counted?.length ?? 0) && (!at || (at.x === walk.at.x && at.y === walk.at.y));

/** What this turn's events have opened and is not taken yet, whether or not the bonus action is still there; without `all`, only what the creature's player may know of. */
function unlockedNow(e: TurnEconomy, all: boolean, at?: UnlockedWish['at']): OpenBonus[] {
  const taken = new Set((e.counted ?? []).flatMap((act) => act.unlocked ?? []));
  const out: OpenBonus[] = [];
  for (const event of e.events ?? []) {
    for (const { feature, on, unlock } of event.hooks) {
      const hidden = event.hidden?.includes(on) === true;
      if (!event.on.includes(on) || (hidden && !all) || taken.has(feature)) continue;
      // The Dash itself, taken with the action and not taken back.
      if (on === 'dash' && !e.taken?.some((t) => t.action === 'dash' && !t.bonus)) continue;
      const straight = 'straight' in unlock && walkedStraight(e.straight, e, at) ? unlock.straight : undefined;
      const made = unlockedWith(on, unlock);
      const open: OpenBonus = {
        feature, do: unlock.do, ...(unlock.do === 'attack' && { ...(made && { with: made }), ...(unlock.dice && { dice: unlock.dice }), ...(unlock.type && { type: unlock.type }) }), ...straight, ...(hidden && { hidden: true as const }),
      };
      const same = out.findIndex((o) => JSON.stringify({ ...o, hidden: undefined }) === JSON.stringify({ ...open, hidden: undefined }));
      if (same < 0) out.push(open);
      else if (!hidden) out[same] = open;
    }
  }
  return out;
}

/** What is open to a creature on its turn: nothing once its bonus action is used. */
export const openBonuses = (e: TurnEconomy, all: boolean, at?: UnlockedWish['at']): OpenBonus[] => (e.bonus ? [] : unlockedNow(e, all, at));

export const NOT_OPEN = 'Nothing this turn has opened that bonus action';

const opensFor = (e: TurnEconomy, wish: UnlockedWish): OpenBonus | undefined =>
  unlockedNow(e, wish.all, wish.at).find((o) => o.do === wish.do && (!wish.feature || o.feature.toLowerCase() === wish.feature.trim().toLowerCase()) && (!wish.attack || isUnlockedAttack(o as BonusUnlock, wish.attack)));

/** What a bonus attack asks of the turn before it; null where it is met. */
function bonusNeeds(counted: readonly CountedAct[], by: BonusAttack, light: boolean): string | null {
  const attacks = counted.filter((p) => p.attack);
  if (by === 'offHand') {
    if (!light) return 'Two-weapon fighting needs a light melee weapon in the other hand';
    return attacks.some((p) => p.light) ? null : 'Two-weapon fighting comes after an attack with a light melee weapon this turn';
  }
  if (by === 'martialArts') return attacks.some((p) => p.monk) ? null : 'The bonus unarmed strike comes after an attack with an unarmed strike or a Monk weapon this turn';
  if (by === 'flurry') return attacks.length > 0 ? null : 'Flurry of Blows comes after the Attack action';
  return null;
}

const BONUS_SPELL_BEFORE = 'After a bonus action spell, only a cantrip with a casting time of 1 action can be cast this turn';
const BONUS_SPELL_AFTER = 'With a bonus action spell, the turn\'s only other spell is a cantrip with a casting time of 1 action';
/** A turn rule told where the cast went through all the same: said as a warning, never read as a refusal. */
export const castAnyway = (problem: string): string => (problem === BONUS_SPELL_BEFORE || problem === BONUS_SPELL_AFTER ? `Cast anyway. ${problem}` : problem);

/** SRD 5.1, Bonus Action: with a spell cast as one, no other spell the same turn but a cantrip with a casting time of 1 action. */
function spellRule(counted: readonly CountedAct[], spell: NonNullable<CountedAct['spell']>): string | null {
  const before = counted.flatMap((p) => p.spell ?? []);
  if (spell === 'bonus' && before.some((s) => s !== 'cantrip')) return BONUS_SPELL_AFTER;
  if (spell === 'other' && before.includes('bonus')) return BONUS_SPELL_BEFORE;
  return null;
}

/**
 * Pay `cost` for the event `id`. `spend` false keeps the slot (the player's word in suggest): the act is on record, nothing
 * is marked and nothing is missing. A creature whose turn it is not is the caller's to leave out, all but for a reaction.
 */
export function takeTurn(e: TurnEconomy, id: string, cost: TurnCost, spend = true): Taking {
  const counted = e.counted ?? [];
  const pay = (economy: TurnEconomy, act: Omit<CountedAct, 'id'>, ...problems: Array<string | null>): Taking =>
    ({ economy: recorded(economy, { id, ...act }), problems: problems.filter((p): p is string => p !== null) });
  /** The slot marked, or what is missing. */
  const slotOf = (slot: 'action' | 'bonus' | 'reaction', act: Omit<CountedAct, 'id'>, ...problems: Array<string | null>): Taking => {
    if (!spend) return pay(e, act, ...problems);
    if (e[slot]) return pay(e, act, USED[slot], ...problems);
    return pay({ ...e, [slot]: true }, { ...act, took: slot, ...(slot === 'action' && second(e)) }, ...problems);
  };

  switch (cost.kind) {
    case 'attack': {
      if (cost.sweep) {
        // No Attack action: no bonus attack follows it (`attack` stays off).
        const { sweep } = cost;
        const made = sweepTargets(e, sweep.feature);
        if (!spend) return pay(e, { sweep });
        if (made) return pay(e, { sweep, took: 'attack', ...second(e) }, made.includes(sweep.target) ? `${sweep.feature} makes one attack against each creature` : null, cost.loading && made.length >= cost.loading.shots ? LOADED_ONCE : null);
        return e.action ? pay(e, { sweep }, USED.action) : pay(opened(e, { count: 1 }, 1), { sweep, took: 'attack', ...second(e) });
      }
      const facts = { attack: true as const, ...(cost.contest && { contest: true as const }), ...(cost.light && { light: true as const }), ...(cost.monk && { monk: true as const }), ...(cost.loading && { loaded: cost.loading.weapon }), ...(cost.aim && { aim: cost.aim }),
        ...(cost.forgo && !counted.some((p) => p.forgo === cost.forgo) && { forgo: cost.forgo }) };
      if (!spend) return pay(e, facts);
      const taken = takeAttack(e, cost);
      if (taken) return { ...pay(taken.economy, { ...facts, ...taken.act }, cost.net && taken.act.took === 'attack' && attacked(e) ? NET_ALONE : null, shotMade(e, cost, taken.act) ? LOADED_ONCE : null), ...(taken.extra && { extra: taken.extra }) };
      return pay(e, facts, cost.haste ? (cost.hasted ? 'Haste\'s extra action is used this turn' : 'Haste is not on this creature') : e.attacks ? 'The attacks of this turn are used' : USED.action);
    }
    case 'multiattackUse':
      if (!spend || e.attacks) return pay(e, {});
      return e.action ? pay(e, {}, USED.action) : pay(opened(e, cost, 0), { took: 'attack', ...second(e) });
    case 'bonusAttack': {
      // The second strike of one Flurry of Blows: counted with the first.
      if (cost.by === 'flurry' && e.bonusAttacks && e.bonusAttacks.left > 0) {
        return pay({ ...e, bonusAttacks: { ...e.bonusAttacks, left: e.bonusAttacks.left - 1 } }, { took: 'bonus', ...(cost.aim && { aim: cost.aim }) });
      }
      if (spend && flurryGoesOn(e, cost)) return pay(e, { took: 'bonus', aim: cost.aim, extra: cost.more!.feature });
      if (cost.by === 'unlocked') {
        const open = cost.wants && opensFor(e, cost.wants);
        return { ...slotOf('bonus', open ? { unlocked: open.feature } : {}, open ? null : NOT_OPEN), ...(open && { open }) };
      }
      const done = slotOf('bonus', cost.aim ? { aim: cost.aim } : {}, bonusNeeds(counted, cost.by, cost.light === true));
      return cost.by === 'flurry' && spend && !e.bonus ? { ...done, economy: { ...done.economy, bonusAttacks: { left: 1, of: 2 } } } : done;
    }
    case 'cast': {
      const spell = cost.slot === 'bonus' ? 'bonus' : cost.cantrip && cost.slot === 'action' ? 'cantrip' : 'other';
      const act = { spell, ...(cost.group && { group: cost.group }), ...(cost.rays !== undefined && { rays: cost.rays - 1 }) } as const;
      if (cost.offTurn && cost.slot) return slotOf(cost.slot, {});
      const against = spellRule(counted, spell);
      return cost.slot ? slotOf(cost.slot, act, against) : pay(e, act, against);
    }
    case 'ray': {
      const cast = counted.find((p) => p.group === cost.group);
      if (!cast || cast.rays === undefined) return { economy: e, problems: [] };
      if (cast.rays <= 0) return { economy: e, problems: ['Every ray of this cast is made'] };
      return { economy: { ...e, counted: counted.map((p) => (p === cast ? { ...p, rays: cast.rays! - 1 } : p)) }, problems: [] };
    }
    case 'slot': return slotOf(cost.slot, cost.group ? { group: cost.group, rays: 0 } : {});
  }
}

/** The ray of a cast given back: it was not rolled. */
export const giveRayBack = (e: TurnEconomy, group: string): TurnEconomy =>
  ({ ...e, ...(e.counted && { counted: e.counted.map((p) => (p.group === group && p.rays !== undefined ? { ...p, rays: p.rays + 1 } : p)) }) });

/** The turn without the attack or cast `id`, and with what it took; null where it is not on record (taken back already, or an earlier turn's). */
export function giveBack(e: TurnEconomy, id: string): TurnEconomy | null {
  // A Flurry strike is listed apart, counted or not (by hand, the DM's secret one).
  if (e.flurry?.includes(id)) {
    const { flurry, ...others } = e;
    const kept = flurry.filter((strike) => strike !== id);
    const without = { ...others, ...(kept.length > 0 && { flurry: kept }) };
    return giveBack(without, id) ?? without;
  }
  const act = e.counted?.find((p) => p.id === id);
  if (e.events?.some((event) => event.id === id)) {
    const { events, ...others } = e;
    const kept = events!.filter((event) => event.id !== id);
    const without = { ...others, ...(kept.length > 0 && { events: kept }) };
    return act ? giveBack(without, id) : without;
  }
  if (!act) return null;
  const { counted: _all, ...rest } = e;
  const counted = e.counted!.filter((p) => p !== act);
  const next: TurnEconomy = { ...rest, ...(counted.length > 0 && { counted }) };
  if (act.extra) return next;
  const others = (took: CountedAct['took']) => counted.some((p) => p.took === took && p.second === act.second);
  /** The action free again. Where it is free already (Action Surge's was not used yet), the surge is what comes back. */
  const freeAction = () => {
    if (next.action) next.action = false;
    else delete next.surged;
  };
  switch (act.took) {
    case 'attack': {
      const mine = next.attacks && next.attacks.second === act.second;
      if (!others('attack')) {
        if (act.before) next.attacks = act.before;
        else if (mine) delete next.attacks;
        freeAction();
      } else if (act.attack && next.attacks && next.attacks.left !== null) next.attacks = { ...next.attacks, left: next.attacks.left + 1 };
      break;
    }
    case 'action': freeAction(); break;
    case 'bonus':
      if (others('bonus') && next.bonusAttacks) next.bonusAttacks = { ...next.bonusAttacks, left: next.bonusAttacks.left + 1 };
      else {
        next.bonus = false;
        delete next.bonusAttacks;
      }
      break;
    case 'haste': delete next.hasteUsed; break;
    case 'reaction': next.reaction = false; break;
    default:
  }
  return next;
}

/** The economy after a slot was given back by hand (economy.set): what counted on it goes, and is not given back a second time. */
export function clearedByHand(e: TurnEconomy, patch: { action?: boolean; bonus?: boolean; reaction?: boolean }): TurnEconomy {
  const free = (took: CountedAct['took']) =>
    (patch.action === false && (took === 'attack' || took === 'action')) || (patch.bonus === false && took === 'bonus') || (patch.reaction === false && took === 'reaction');
  const next = { ...e };
  if (patch.action === false) delete next.attacks;
  if (patch.bonus === false) {
    delete next.bonusAttacks;
    delete next.flurry;
  }
  if (next.counted) next.counted = next.counted.map(({ took, unlocked, extra, forgo, aim, ...p }) => (free(took) ? p : { ...p, ...(took && { took }), ...(unlocked && { unlocked }), ...(extra && { extra }), ...(forgo && { forgo }), ...(aim && { aim }) }));
  return next;
}

/** Action Surge: the action free again, once a turn (SRD 5.1, Fighter). What the first Attack action has left stays. Why not, where it changes nothing. */
export function surge(e: TurnEconomy): TurnEconomy | string {
  if (e.surged) return 'Action Surge gives one additional action a turn: nothing was spent';
  if (!e.action) return 'The action is not used yet: nothing was spent';
  const next: TurnEconomy = { ...e, action: false, surged: true };
  if (next.attacks && next.attacks.left === 0) delete next.attacks;
  return next;
}
