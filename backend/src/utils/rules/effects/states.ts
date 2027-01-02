// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * A feature's timed state of its own, as data: "while raging", "for 1 minute
 * your weapon strikes better".
 *
 * - A feature's effect names it (`state`: model.ts FeatureState), and any
 *   modifier may wait for it (`when: ['state:<key>']`), of that feature or of
 *   another one.
 * - `stateEffect` makes the effect that switches it on: an ordinary effect on
 *   the holder with a duration and `inState`, so the clock counts it down, a
 *   rest or a hand ends it, and it has its badge like any other.
 * - `statesOn` reads the states a creature is in: from the table's effects on
 *   it, and from the sheet's active effects by name, as a player adds one.
 * - `whileInState` leaves out what waits for a state that is off. evaluate.ts
 *   collectModifiers runs it, so every reader of the modifiers follows.
 *
 * Rage is the state `rage`, and is on too by the name its active effect has on
 * a sheet (a stored sheet, one started by hand). It counts for nothing while
 * its holder is unconscious.
 */

import { currentHpInPlay } from '../../characterHp';
import type { SourcedModifier } from './evaluate';
import type { Effect, Modifier, StateEnd, StateTag, TurnHook } from './model';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const nameKey = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '');

/** The state a raging creature is in. */
export const RAGE_STATE = 'rage';
/** Whether an active effect of this name is a Rage, as a player puts it on the sheet. */
export const isRageName = (name: unknown): boolean => /^rag(e|ing)$/.test(nameKey(name));

const STATE_PREFIX = 'state:';
export const isStateTag = (tag: unknown): tag is StateTag => typeof tag === 'string' && tag.startsWith(STATE_PREFIX);

/** Whether a sheet's holder is unconscious: 0 hit points in play (a form's while in one), or the condition. False for no sheet; one with no maximum yet keeps no hit points. */
export function unconscious(sheet: unknown): boolean {
  const block = rec(rec(sheet).hp);
  const hp = currentHpInPlay(block);
  return (hp !== null && hp <= 0 && typeof block.maximum === 'number' && block.maximum > 0) || list(rec(sheet).conditions).some((c) => nameKey(c) === 'unconscious');
}

export const INCAPACITATED = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
/** Whether the sheet or the table's effects on its creature say it cannot act: unconscious, or a condition that includes incapacitated. */
const incapacitated = (sheet: unknown, applied: readonly Effect[]): boolean => unconscious(sheet) || underAny(INCAPACITATED, sheet, applied);
/** SRD 5.1, Grappled and Restrained: "speed becomes 0". What else leaves no speed (exhaustion 5) is not read here. */
const SPEED_ZERO = ['grappled', 'restrained'];
/** Whether the sheet or the table's effects give one of these conditions. */
function underAny(names: readonly string[], sheet: unknown, applied: readonly Effect[]): boolean {
  return [...list(rec(sheet).conditions).map(nameKey), ...applied.flatMap((e) => (e.off ? [] : e.modifiers.flatMap((m) => (m.kind === 'condition' ? [m.condition as string] : []))))].some((c) => names.includes(c));
}
/** Whether an effect is a Silence (SRD 5.1): what "silenced" can be read from. */
export const isSilence = (effect: { name?: unknown }): boolean => nameKey(effect.name) === 'silence';

/**
 * The effect that switches a definition's state on, for `effect.apply` on the holder: named after the feature, with the
 * state's duration and no modifiers of its own (the feature's wait for the state) but its `condition`, its `size`, what `foeWithin` gives and the temporary hit points it gives at once. At 0 hit points the holder's turn start
 * says that it is over. Undefined for a definition without a state.
 */
export function stateEffect(definition: Effect): Effect | undefined {
  const { state, name, source, tone } = definition;
  if (!state) return undefined;
  const hooks: TurnHook[] = [
    ...(state.ends?.includes('unconscious') ? [{ at: 'turnStart' as const, of: 'target' as const, atZeroHp: true as const, action: { prompt: 'is over, as its holder fell unconscious: end it' } }] : []),
    ...(state.note ? [{ at: 'turnStart' as const, of: 'target' as const, action: { prompt: state.note } }] : []),
    ...(state.turnEnd ? [{ at: 'turnEnd' as const, of: 'target' as const, action: { end: true as const } }] : []),
  ];
  return {
    name, source: { ...source },
    modifiers: [
      ...(state.condition ? [{ kind: 'condition' as const, condition: state.condition }] : []),
      ...(state.size ? [{ kind: 'size' as const, steps: state.size }] : []),
      ...(state.foeWithin && !state.noAdvantage ? [{ kind: 'roll' as const, on: { kind: 'attack' as const }, mode: 'adv' as const, when: ['vsMarked' as const] }] : []),
      ...definition.modifiers.filter((m) => m.kind === 'tempHp' && !m.on),
    ],
    duration: { ...state.duration },
    inState: { key: state.key, ...(state.ends && { ends: [...state.ends] }), ...(state.foeWithin && state.noAdvantage && { foe: true as const }), ...(state.with && { with: state.with }) }, ...(state.concentration && { concentration: true }),
    ...(tone && { tone }), ...(state.once && { once: state.once }),
    ...(hooks.length > 0 && { hooks }),
  };
}

/** Whether the effect is a state that names one creature (`foeWithin`): by the advantage it gives against it, or by `foe` where it gives none. */
export const namesFoe = (effect: Pick<Effect, 'modifiers' | 'inState'>): boolean => effect.inState?.foe === true || (effect.modifiers ?? []).some((m) => m.kind === 'roll' && m.when?.includes('vsMarked') === true);

/**
 * The states a creature is in, by key, each once however often it was switched on: `applied` are the table's effects that
 * count on it, `defined` the effects its features carry, whose states an active effect of the sheet switches on by name.
 * One that goes with another state (`with`) is off while that one is.
 * One that ends when its holder falls unconscious, as a rage does, is off while the sheet says so, also before anyone took the
 * effect off. An active effect with numbers of its own (modifiers, an Armor Class) speaks for itself and switches nothing on,
 * so nothing counts twice; a Rage is a rage whatever it carries.
 */
export function statesOn({ sheet, applied, defined }: { sheet?: unknown; applied?: readonly Effect[]; defined?: readonly Effect[] }): ReadonlySet<string> {
  const down = unconscious(sheet);
  const out = incapacitated(sheet, applied ?? []);
  const still = underAny(SPEED_ZERO, sheet, applied ?? []);
  const silenced = (applied ?? []).some((e) => !e.off && isSilence(e)) || list(rec(sheet).activeEffects).some((e) => isSilence(rec(e)));
  const on = new Set<string>();
  const hangs: Array<[key: string, on: string]> = [];
  const add = (state: { key?: unknown; ends?: unknown; with?: unknown } | undefined) => {
    const ends = (by: StateEnd) => list(state?.ends).includes(by);
    if (typeof state?.key !== 'string' || (down && (state.key === RAGE_STATE || ends('unconscious'))) || (out && ends('incapacitated')) || (still && ends('speedZero')) || (silenced && ends('silenced'))) return;
    if (typeof state.with === 'string') hangs.push([state.key, state.with]);
    else on.add(state.key);
  };
  for (const effect of applied ?? []) if (!effect.off) add(effect.inState);
  for (const raw of list(rec(sheet).activeEffects)) {
    const entry = rec(raw);
    const name = nameKey(entry.name);
    if (isRageName(name)) add({ key: RAGE_STATE });
    if (list(entry.modifiers).length > 0 || entry.acBonus || typeof entry.acBase === 'number') continue;
    for (const effect of defined ?? []) if (name && effect.state && !effect.off && nameKey(effect.name) === name) add(effect.state);
  }
  for (const [key, needs] of hangs) if (on.has(needs)) on.add(key);
  return on;
}

/** Whether an effect on a creature is over once that creature is unconscious: a Rage by name, or a state that says so. */
export const endsUnconscious = (effect: Pick<Effect, 'name' | 'inState'>): boolean =>
  isRageName(effect.name) || effect.inState?.key === RAGE_STATE || list(effect.inState?.ends).some((end) => end === ('unconscious' satisfies StateEnd) || end === ('incapacitated' satisfies StateEnd));

/** Whether every state `when` names is on; other tags are not asked here. */
export const statesHold = (when: unknown, states: ReadonlySet<string>): boolean =>
  list(when).every((tag) => !isStateTag(tag) || states.has(tag.slice(STATE_PREFIX.length)));

/** `value` where the states its `when` names are on, without their tags and with its other conditions kept; undefined where one is off. */
export function settleStates<T extends { when?: unknown }>(value: T, states: ReadonlySet<string>): T | undefined {
  const { when, ...rest } = value;
  if (!Array.isArray(when) || !when.some(isStateTag)) return value;
  if (!statesHold(when, states)) return undefined;
  const left = when.filter((tag) => !isStateTag(tag));
  return { ...rest, ...(left.length > 0 && { when: left }) } as T;
}

/** The creature the state `when` waits for names, by the effect among `applied` that switched it on. */
export function foeOfState(when: unknown, applied: readonly Effect[] | undefined): string | undefined {
  const keys = list(when).filter(isStateTag).map((tag) => tag.slice(STATE_PREFIX.length));
  return keys.length ? applied?.find((e) => !e.off && !!e.markTargetId && !!e.inState && keys.includes(e.inState.key) && namesFoe(e))?.markTargetId : undefined;
}

/**
 * `mods` for a roll against the creature with these ids (its token's, its character's): what asks for `vsMarked` stays only
 * where the creature its own state names is that one, so that two states that name one each never share what they give.
 */
export const againstFoe = (mods: readonly SourcedModifier[], ids: ReadonlyArray<string | null | undefined>): SourcedModifier[] =>
  mods.filter(({ modifier, markTargetId }) => !list((modifier as { when?: unknown }).when).includes('vsMarked') || (!!markTargetId && ids.includes(markTargetId)));

/**
 * The modifiers without those that wait for a state that is off (settleStates); a rider's own `when` (its block's) is settled with it.
 * One that waits for a state of `applied` that names a creature takes that one with it.
 */
export function whileInState(mods: readonly SourcedModifier[], states: ReadonlySet<string>, applied?: readonly Effect[]): SourcedModifier[] {
  return mods.flatMap((own) => {
    const modifier = settleStates(own.modifier as Modifier & { when?: unknown }, states) as Modifier | undefined;
    if (!modifier) return [];
    const foe = own.markTargetId ? undefined : foeOfState([...list((own.modifier as { when?: unknown }).when), ...(own.modifier.kind === 'rider' ? list(own.modifier.rider.when) : [])], applied);
    const sourced = foe ? { ...own, markTargetId: foe } : own;
    if (modifier.kind !== 'rider') return [modifier === sourced.modifier ? sourced : { ...sourced, modifier }];
    const rider = settleStates(modifier.rider, states);
    if (!rider) return [];
    return [modifier === sourced.modifier && rider === modifier.rider ? sourced : { ...sourced, modifier: { ...modifier, rider } }];
  });
}
