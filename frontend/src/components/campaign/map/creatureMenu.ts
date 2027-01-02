// Added for Mistwarden on 2026-12-25.
// ============================================
// Which of the DM's rare actions on a creature its token menu offers
// (tokenMenuItems.ts): one initiative roll for a selection, in its lair, out
// of breath, what an undead is weak to, and a disease, poison or madness.
// Each is offered by the rule the server answers it by, so the menu is no
// longer than it was for a token an action does not concern.
//
// Pure: no React, no store. For the DM alone: all of it tells what a
// creature is.
// ============================================

import { TokenType, type CampaignMap, type CombatState, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { RECKLESS } from '@/utils/rules/effects/attacks';
import { recklessTrait, WEAKNESSES, weaknessOf, type Weakness } from '@/utils/rules/creatureTraits';
import { tokenDistanceFt, type ContextMap } from '@/utils/rules/targetContext';

export const WEAKNESS_LABEL: Record<Weakness, string> = { sunlight: 'Sunlight', runningWater: 'Running water', stake: 'Stake to the heart' };

/** What applies to one token; a field left out offers nothing. */
export interface CreatureMenuView {
  /** The selected creatures, this one among them, where there are several. */
  groupIds?: string[];
  /** In the initiative order already. */
  inOrder?: boolean;
  /** A creature with lair actions or regional effects: whether it is marked as in its lair, in the fight or on the scene. */
  inLair?: boolean;
  /** In a running fight, with a Constitution to go by, and not out of breath already. */
  mayRunOutOfBreath?: boolean;
  /** Its stat block lets it attack recklessly: the trait's name, and the effect that says it does now. */
  reckless?: { trait: string; effectId?: string };
  /** What does something to it, by its stat block's traits. */
  weaknesses?: Weakness[];
  mayAfflict?: boolean;
  /** It and the creatures selected with it: those that do not hide yet, or where all do, all of them. */
  hide?: { tokenIds: string[]; hiding: boolean };
}

export interface CreatureMenuTable {
  combat: Pick<CombatState, 'active' | 'combatants' | 'lairs'>;
  effects: readonly EffectView[];
  /** The selected tokens the screen draws. */
  selected: readonly Token[];
  /** By id, the tokens whose Stealth total is kept (stores/beforeFightStore.ts). */
  hiding?: ReadonlySet<string>;
  /** The rules of diseases, breath, lairs and weaknesses are 5E's: this campaign plays it, and so does the token's character where it has one. */
  fifthEdition: boolean;
}

const isObject = (token: Token): boolean => token.type === TokenType.OBJECT;

export function creatureMenuView(token: Token, { combat, effects, selected, hiding, fifthEdition }: CreatureMenuTable): CreatureMenuView {
  const inOrder = combat.combatants.some((c) => c.tokenId === token.id);
  if (isObject(token)) return { inOrder };
  const group = selected.filter((t) => !isObject(t));
  const groupIds = group.length > 1 && group.some((t) => t.id === token.id) ? group.map((t) => t.id) : undefined;
  if (!fifthEdition) return { groupIds, inOrder };
  // A character's own stat block counts for nothing on the server: its sheet speaks for it.
  const block = token.characterId ? null : token.statBlock;
  const breathless = effects.some((e) => !e.pending && e.effect.suffocating === true
    && (token.characterId ? e.targetCharacterId === token.characterId : e.targetTokenId === token.id));
  const sneakers = groupIds ?? [token.id];
  const open = sneakers.filter((id) => !hiding?.has(id));
  const reckless = block ? recklessTrait(block) : undefined;
  const recklessNow = reckless && effects.find((e) => !e.pending && e.targetTokenId === token.id && e.effect.name === RECKLESS && e.effect.source.name === reckless);
  return {
    groupIds,
    inOrder,
    hide: open.length > 0 ? { tokenIds: open, hiding: false } : { tokenIds: sneakers, hiding: true },
    ...(reckless && { reckless: { trait: reckless, ...(recklessNow && { effectId: recklessNow.id }) } }),
    inLair: block?.lairActions?.length || block?.regionalEffects?.length ? !!(combat.lairs?.[token.id] || token.creatureState?.lair) : undefined,
    mayRunOutOfBreath: combat.active && inOrder && !breathless && (!!token.characterId || typeof block?.abilities?.con === 'number'),
    weaknesses: block ? WEAKNESSES.filter((w) => weaknessOf(block, w) !== null) : [],
    mayAfflict: true,
  };
}

/** It sleeps in a broken night: unconscious in the fight by the effect every page is sent, or before one by what the DM alone is told (`asleep`, character ids). */
export const sleeps = (token: Token, effects: readonly EffectView[], asleep: readonly string[] = []): boolean => !!token.characterId
  && (asleep.includes(token.characterId) || effects.some((e) => !e.pending && e.targetCharacterId === token.characterId && e.effect.name === 'Asleep' && e.effect.source.kind === 'condition'));

/** The creature of the viewer's that can wake this sleeper: awake and within 5 feet, by the server's rule (`rest.wake`). */
export function wakerOf(sleeper: Token, { tokens, effects, map, own, combat }: { tokens: readonly Token[]; effects: readonly EffectView[]; map: CampaignMap; own: (token: Token) => boolean; combat: Pick<CombatState, 'combatants'> }): Token | undefined {
  const grid = { ...map, tokens: [], feetPerSquare: map.feetPerSquare || 5 } as unknown as ContextMap;
  const able = tokens.filter((t) => own(t) && !isObject(t) && t.characterId !== sleeper.characterId && !sleeps(t, effects) && tokenDistanceFt(t, sleeper, grid) <= 5);
  const spent = (t: Token) => combat.combatants.some((c) => c.tokenId === t.id && c.economy?.action === true);
  // With no action left in any of them the server says why.
  return able.find((t) => !spent(t)) ?? able[0];
}
