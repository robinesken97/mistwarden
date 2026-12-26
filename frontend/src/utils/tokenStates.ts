// Added for Mistwarden on 2026-12-13.
/**
 * What a token carries, as the map's state badges show it (approved token
 * mock, 13.12.): every condition and effect on it as one state with a
 * pictogram and a kind, beneficial, harmful or neutral; then one badge per
 * kind, coloured by what its states' rings say (utils/spellKinds). A kind with one state shows that state's own pictogram; two or more
 * show a plus, a minus or the neutral mark with the count.
 *
 * Sources: the token's own conditions (5E conditions, the listed effects such
 * as Blessed, and typed ones) and the table's effects on it (ActiveEffect
 * rows, `effects.state`). A creature holding a concentration is Concentrating.
 * The GM's copy of a token carries its DM-only conditions and the GM's
 * effects list its DM-only effects; a player is sent neither (utils/tokenMask.ts,
 * services/effects.ts on the server), so they count in no player's badge.
 */

import type { Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { Effect, EffectTone, Modifier } from '@/utils/rules/effects/model';
import { conditionKey } from '@/utils/conditions';
import { effectRingKind, stateRingKind, type RingKind } from '@/utils/spellKinds';
import type { StateIcon } from '@/components/campaign/map/stateIconData';

export type StateKind = EffectTone;

export interface TokenState {
  name: string;
  icon: StateIcon;
  kind: StateKind;
  /** Its colour wherever it is drawn: red harms, green helps, lilac concentration, grey neither. A state has no source, so it carries the answer. */
  ring: RingKind;
  /** Kept from the players by the GM. */
  dmOnly: boolean;
}

/** The pictogram and kind of every state the mock draws, by the name a condition or an effect goes by (conditionKey). */
const KNOWN: ReadonlyMap<string, { icon: StateIcon; kind: StateKind }> = new Map(Object.entries({
  blinded: { icon: 'blinded', kind: 'harmful' },
  charmed: { icon: 'charmed', kind: 'harmful' },
  deafened: { icon: 'deafened', kind: 'harmful' },
  exhausted: { icon: 'exhausted', kind: 'harmful' },
  exhaustion: { icon: 'exhausted', kind: 'harmful' },
  frightened: { icon: 'frightened', kind: 'harmful' },
  grappled: { icon: 'grappled', kind: 'harmful' },
  incapacitated: { icon: 'incapacitated', kind: 'harmful' },
  // The mock sorts Invisible with what helps: it is the creature's advantage.
  invisible: { icon: 'invisible', kind: 'beneficial' },
  paralyzed: { icon: 'paralyzed', kind: 'harmful' },
  petrified: { icon: 'petrified', kind: 'harmful' },
  poisoned: { icon: 'poisoned', kind: 'harmful' },
  prone: { icon: 'prone', kind: 'harmful' },
  restrained: { icon: 'restrained', kind: 'harmful' },
  stunned: { icon: 'stunned', kind: 'harmful' },
  unconscious: { icon: 'unconscious', kind: 'harmful' },
  blessed: { icon: 'bless', kind: 'beneficial' },
  bless: { icon: 'bless', kind: 'beneficial' },
  'shield of faith': { icon: 'faith', kind: 'beneficial' },
  heroism: { icon: 'heroism', kind: 'beneficial' },
  hasted: { icon: 'hasted', kind: 'beneficial' },
  haste: { icon: 'hasted', kind: 'beneficial' },
  raging: { icon: 'raging', kind: 'beneficial' },
  rage: { icon: 'raging', kind: 'beneficial' },
  dodging: { icon: 'dodging', kind: 'beneficial' },
  dodge: { icon: 'dodging', kind: 'beneficial' },
  slowed: { icon: 'slowed', kind: 'harmful' },
  slow: { icon: 'slowed', kind: 'harmful' },
  baned: { icon: 'baned', kind: 'harmful' },
  bane: { icon: 'baned', kind: 'harmful' },
  "hunter's mark": { icon: 'mark', kind: 'harmful' },
  'divine favor': { icon: 'sun', kind: 'beneficial' },
  concentrating: { icon: 'concentrating', kind: 'neutral' },
  concentration: { icon: 'concentrating', kind: 'neutral' },
  flying: { icon: 'wing', kind: 'neutral' },
  // The spells put the condition Invisible on their target: one state with it, not two.
  invisibility: { icon: 'invisible', kind: 'beneficial' },
  'greater invisibility': { icon: 'invisible', kind: 'beneficial' },
}));

/** The pictogram the table knows a condition or effect by name (Poisoned, Bless), or undefined where it has none of its own. */
export const knownStateIcon = (name: string): StateIcon | undefined => KNOWN.get(conditionKey(name))?.icon;

/** The pictogram of a state the table has none for, by its kind. */
export const GENERIC_ICON: Readonly<Record<StateKind, StateIcon>> = { beneficial: 'boon', harmful: 'bane', neutral: 'neutral' };
/** The badge of two or more states of one kind. */
export const GROUP_ICON: Readonly<Record<StateKind, StateIcon>> = { beneficial: 'plus', harmful: 'minus', neutral: 'neutral' };
/** The badges' order, and which kind a Tiny token's single dot takes: the first present. */
export const STATE_KINDS: readonly StateKind[] = ['harmful', 'beneficial', 'neutral'];

/**
 * A condition on a token, by its name. One the table does not know is harmful:
 * a condition typed by hand is almost always something wrong with the creature.
 */
export function conditionState(name: string, dmOnly = false): TokenState {
  const known = KNOWN.get(conditionKey(name));
  const kind = known?.kind ?? 'harmful';
  return { name, icon: known?.icon ?? GENERIC_ICON.harmful, kind, ring: stateRingKind({ name, kind }), dmOnly };
}

/** Whether a roll setting helps its holder: advantage or an automatic success, the other way round on attacks against it. */
export const rollHelps = (m: Extract<Modifier, { kind: 'roll' }>): boolean => (m.mode === 'adv' || m.mode === 'success') !== (m.on.kind === 'attackAgainst');

/**
 * Whether an effect helps or harms, worked out from what it does when it
 * names no tone of its own and the table does not know its name: what it does
 * to its holder's rolls and numbers, where all of that points one way.
 */
export function effectKind(effect: Pick<Effect, 'name' | 'source' | 'modifiers' | 'tone' | 'hooks'>): StateKind {
  if (effect.tone) return effect.tone;
  const known = KNOWN.get(conditionKey(effect.name)) ?? KNOWN.get(conditionKey(effect.source.name));
  if (known) return known.kind;
  if (effect.source.kind === 'condition') return 'harmful';
  let score = 0;
  const amountSign = (m: { amount?: unknown }) => (typeof m.amount === 'number' ? Math.sign(m.amount) : 1);
  for (const m of effect.modifiers) {
    switch (m.kind) {
      case 'bonus': score += amountSign(m); break;
      case 'roll': score += rollHelps(m) ? 1 : -1; break;
      case 'resist': score += m.level === 'vulnerability' ? -1 : 1; break;
      case 'tempHp': case 'absorb': case 'conditionImmunity': case 'sense': case 'proficiency': case 'minRoll': case 'reroll':
        score += 1; break;
      default: break;
    }
  }
  for (const h of effect.hooks ?? []) {
    if ('damage' in h.action) score -= 1;
    else if ('heal' in h.action || 'tempHp' in h.action) score += 1;
  }
  return score > 0 ? 'beneficial' : score < 0 ? 'harmful' : 'neutral';
}

/** An effect of the table as a state. */
export function effectState(view: Pick<EffectView, 'effect' | 'hidden'>): TokenState {
  const known = KNOWN.get(conditionKey(view.effect.name)) ?? KNOWN.get(conditionKey(view.effect.source.name));
  const kind = effectKind(view.effect);
  const ring = effectRingKind(view.effect.source, { name: view.effect.name, kind });
  return { name: view.effect.name, icon: known && known.kind === kind ? known.icon : GENERIC_ICON[kind], kind, ring, dmOnly: view.hidden === true };
}

/** Whether an effect is on what a token stands for: its character, else the token itself (as useEffectsOfToken). */
export const effectOnToken = (view: EffectView, token: Pick<Token, 'id' | 'characterId'>): boolean =>
  token.characterId ? view.targetCharacterId === token.characterId : view.targetTokenId === token.id;

/** Whether a token holds the concentration on this effect: its source, while the effect is held by a concentration. */
export function concentratingOn(view: EffectView, token: Pick<Token, 'id' | 'characterId'>): boolean {
  if (!view.concentration) return false;
  const holder = view.concentrationOf ?? view.sourceCharacterId ?? view.sourceTokenId;
  return holder !== undefined && (holder === token.id || (!!token.characterId && holder === token.characterId));
}

/**
 * Every state on a token, each once: its conditions, the effects in force on
 * it (not a proposal waiting for the GM), and Concentrating while it holds a
 * concentration. Two names with the same pictogram (Blessed on the token, the
 * Bless effect) are one state; a DM-only copy gives way to one the table sees.
 */
export function tokenStates(token: Pick<Token, 'id' | 'characterId' | 'conditions' | 'hiddenConditions'>, effects: readonly EffectView[]): TokenState[] {
  const hidden = new Set((token.hiddenConditions ?? []).map(conditionKey));
  const all: TokenState[] = (token.conditions ?? []).filter((c) => c.trim() !== '').map((c) => conditionState(c, hidden.has(conditionKey(c))));
  for (const view of effects) {
    if (view.pending || view.effect.off) continue;
    if (effectOnToken(view, token)) all.push(effectState(view));
    if (concentratingOn(view, token)) all.push({ ...conditionState('Concentrating'), dmOnly: view.hidden === true });
  }
  const byKey = new Map<string, TokenState>();
  for (const state of all) {
    const key = state.icon === GENERIC_ICON[state.kind] ? `${state.kind}:${conditionKey(state.name)}` : state.icon;
    const had = byKey.get(key);
    // A DM-only copy gives way to one the table sees; of two it sees alike, the one with a colour of its own stays.
    if (!had || (had.dmOnly && !state.dmOnly) || (had.dmOnly === state.dmOnly && had.ring === 'plain' && state.ring !== 'plain')) byKey.set(key, state);
  }
  return [...byKey.values()];
}

export interface StateBadge {
  kind: StateKind;
  icon: StateIcon;
  /** Red if one of its states harms, else green if one helps, else lilac for concentration, else grey. */
  ring: RingKind;
  /** How many states it stands for; the count is drawn from two up. */
  count: number;
}

/** One badge per kind present, harmful first: the state's own pictogram for one, the kind's mark and the count for more. */
export function stateBadges(states: readonly TokenState[]): StateBadge[] {
  return STATE_KINDS.flatMap((kind) => {
    const of = states.filter((s) => s.kind === kind);
    if (of.length === 0) return [];
    const ring = (['harms', 'helps', 'concentration'] as const).find((r) => of.some((s) => s.ring === r)) ?? 'plain';
    return [{ kind, icon: of.length === 1 ? of[0].icon : GROUP_ICON[kind], ring, count: of.length }];
  });
}
