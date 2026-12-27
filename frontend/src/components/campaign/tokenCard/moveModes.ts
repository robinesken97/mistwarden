// Added for Mistwarden on 2026-12-25.
/**
 * The kinds of moving a creature can choose for its turn (`economy.set` moving): Climb and Swim for every creature, Fly
 * and Burrow for one with that speed. Said in the token card's movement block (MovementSlot.tsx) and, behind the feet, in
 * the turn line of a sheet and of a creature's block (`useMoveMenu`).
 *
 * And standing up from Prone, as the card's row and the sheet's and block's Prone rows say it (`standUpOf`, `useStandUp`).
 */

import { createElement, useState } from 'react';
import { ArrowRightFromLine, ArrowUpFromLine, Footprints } from 'lucide-react';
import GlyphIcon from '@/components/ui/GlyphIcon';
import { ACTION_ICON_GLYPHS, type ActionIconName } from '@/components/campaign/map/actionIconData';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import socket from '@/services/socket';
import { useTurnMovement, type TurnMovement } from '@/components/campaign/map/movementBudget';
import { usePending } from '@/hooks/usePending';
import type { FlatMenuItem } from '@/components/ui/menu';
import { useSheetOf } from '@/hooks/useSheetOf';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import { isHiddenCondition } from '@/utils/conditions';
import { movementBudgetFt, movementRule, standUpCostFt, standUpRefusal, standUpSpeedFt, type MoveMode } from '@/utils/movementCost';
import { fifthEditionOtherSpeeds, sheetAbilityScore } from '@/utils/rules/fifthEdition';
import { highJump, JUMP_RUN_UP_FT, longJump } from '@/utils/rules/worldRules';
import { collectModifiers } from '@/utils/rules/effects/evaluate';

export type SpeedMode = 'fly' | 'burrow';
export type CardMode = 'climb' | 'swim' | SpeedMode;
const SPEED_MODES: readonly SpeedMode[] = ['fly', 'burrow'];
export const ALWAYS_MODES = ['climb', 'swim'] as const;
export const MOVE_LABEL: Record<CardMode, string> = { climb: 'Climb', swim: 'Swim', fly: 'Fly', burrow: 'Burrow' };
export const MOVE_SPEED: Record<CardMode, string> = { climb: 'climbing', swim: 'swimming', fly: 'flying', burrow: 'burrowing' };

type Mover = Pick<Token, 'id' | 'characterId'>;

/**
 * Fly and Burrow, each where the creature has the speed of its own (`has`), an effect on it gives one (the Fly spell), or it
 * is chosen already. A player is sent no stat block, so of a creature without a sheet only an effect tells them.
 */
export function useSpeedModes(token: Mover, moving: MoveMode | null, has: (mode: SpeedMode) => boolean): SpeedMode[] {
  const effects = useEffectsOfToken(token);
  const given = collectModifiers({ applied: effects.filter((e) => !e.pending).map((e) => e.effect) });
  return SPEED_MODES.filter((mode) => moving === mode || has(mode) || given.some(({ modifier: m }) => m.kind === 'set' && m.target === `speed.${mode}`));
}

/** Whether a character's sheet has the speed, by its features and items, unless it is in a form: that one's speeds count then, which the sheet does not say. */
export function useSheetHasSpeed(characterId: string): (mode: SpeedMode) => boolean {
  const sheet = useSheetOf(characterId);
  const speeds = sheet && !sheet.hp?.form ? fifthEditionOtherSpeeds(sheet).map((s) => s.kind as string) : [];
  return (mode) => speeds.includes(mode);
}

/** An action's symbol as a menu row's icon: sized by the menu's own classes, as a Lucide icon there is. */
const menuGlyph = (name: ActionIconName) => ({ className }: { className?: string }) =>
  createElement(GlyphIcon, { glyph: ACTION_ICON_GLYPHS[name], className, style: { width: undefined, height: undefined } });
const WAY_ICON = { climb: menuGlyph('climb'), swim: menuGlyph('swim'), fly: menuGlyph('fly'), burrow: menuGlyph('burrow') };
/** The turn line's own rows of the movement menu carry these. */
export const STEP_ICON = Footprints;
export const DASH_ICON = menuGlyph('dash');

/** The kinds as commands of the turn line's movement menu; the one chosen is taken back by its own row. */
export function useMoveMenu(token: Mover, moving: MoveMode | null | undefined, has: (mode: SpeedMode) => boolean, set: (patch: { moving: CardMode | null }) => void, strength?: number): FlatMenuItem[] {
  const own = useSpeedModes(token, moving ?? null, has);
  const ways: FlatMenuItem[] = [...ALWAYS_MODES, ...own].map((mode) => ({
    kind: 'command', id: mode, icon: WAY_ICON[mode], label: moving === mode ? `Stop ${MOVE_SPEED[mode]}` : MOVE_LABEL[mode], run: () => set({ moving: moving === mode ? null : mode }),
  }));
  return [...ways, ...jumpRows(strength)];
}

/** How far and how high the creature jumps (SRD 5.1, Jumping), each with a run and standing; nothing where its Strength is unknown. */
function jumpRows(strength: number | undefined): FlatMenuItem[] {
  if (!strength) return [];
  const row = (id: string, label: string, icon: typeof Footprints, jump: typeof longJump | typeof highJump): FlatMenuItem => {
    const most = (runUpFt: number) => jump({ strengthScore: strength, runUpFt, movementLeftFt: 0 }).maxFt;
    return { kind: 'text', id, icon, label, value: `${most(JUMP_RUN_UP_FT)} ft`, note: `${most(0)} ft standing` };
  };
  return [{ kind: 'heading', group: true, id: 'jumps', label: 'Jump' }, row('long-jump', 'Long jump', ArrowRightFromLine, longJump), row('high-jump', 'High jump', ArrowUpFromLine, highJump)];
}

/** The Strength a character jumps with, by its sheet; none in a form, whose own Strength the sheet does not say. */
export function useSheetStrength(characterId: string): number | undefined {
  const sheet = useSheetOf(characterId);
  const score = sheet?.stats?.strength?.score;
  return sheet && !sheet.hp?.form && typeof score === 'number' ? sheetAbilityScore(sheet, 'strength', score) : undefined;
}

/** Why this creature cannot stand up now, and what it costs: the server checks the same and has the last word (services/turnEconomy.ts standUp). With the movement rule off it costs nothing. */
export function standUpOf({ movedFt, budgetFt, walkFt, dashed, dashes, rises }: Pick<TurnMovement, 'movedFt' | 'budgetFt' | 'walkFt' | 'dashed' | 'dashes' | 'rises'>, counted: boolean): { refusal: string | null; cost: string | null } {
  // The speed the budget is made of; standing up costs half the walking speed.
  const speed = budgetFt === null ? null : budgetFt / movementBudgetFt(1, { dashed, dashes });
  const standSpeed = standUpSpeedFt(walkFt, speed);
  return {
    refusal: counted && speed !== null && standSpeed !== null ? standUpRefusal(standSpeed, { dashed, dashes, movementFt: movedFt }, speed, rises) : null,
    cost: !counted ? null : rises ? '5 ft' : standSpeed === null ? 'Half speed' : `${standUpCostFt(standSpeed)} ft`,
  };
}

/** Standing up for the token of this id, in a running fight and with the table's socket; else null. `refused` is what the server said no with. */
export function useStandUp(tokenId: string | null | undefined, told?: boolean) {
  const turn = useTurnMovement(tokenId);
  const counted = movementRule(useOptionalCampaign()?.campaign?.automation) === 'auto';
  const hiddenProne = useGameStore((s) => !!tokenId && isHiddenCondition(s.tokens[tokenId], 'prone'));
  const inFlight = usePending();
  const [refused, setRefused] = useState<{ tokenId: string; text: string } | null>(null);
  if (!turn || !tokenId) return null;
  const stand = () => void inFlight.run(tokenId, async () => {
    setRefused(null);
    const answer = await socket.takeStandardAction({ tokenId, action: 'standUp' });
    if (!answer.ok) setRefused({ tokenId, text: answer.error });
  });
  // Up from a Prone only the DM sees, no feet are counted: the players read them (backend services/turnEconomy.ts standUp).
  const charged = (told ?? counted) && !hiddenProne;
  return { ...standUpOf(turn, charged), counted: charged, pending: inFlight.pending(tokenId), refused: refused?.tokenId === tokenId ? refused.text : null, stand };
}
