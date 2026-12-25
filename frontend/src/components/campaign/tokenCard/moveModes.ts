// Added for Mistwarden on 2026-12-25.
/**
 * The kinds of moving a creature can choose for its turn (`economy.set` moving): Climb and Swim for every creature, Fly
 * and Burrow for one with that speed. Said in the token card's movement block (MovementSlot.tsx) and, behind the feet, in
 * the turn line of a sheet and of a creature's block (`useMoveMenu`).
 */

import type { FlatMenuItem } from '@/components/ui/menu';
import { useSheetOf } from '@/hooks/useSheetOf';
import { useEffectsOfToken } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { MoveMode } from '@/utils/movementCost';
import { fifthEditionOtherSpeeds } from '@/utils/rules/fifthEdition';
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

/** The kinds as commands of the turn line's movement menu; the one chosen is taken back by its own row. */
export function useMoveMenu(token: Mover, moving: MoveMode | null | undefined, has: (mode: SpeedMode) => boolean, set: (patch: { moving: CardMode | null }) => void): FlatMenuItem[] {
  const own = useSpeedModes(token, moving ?? null, has);
  return [...ALWAYS_MODES, ...own].map((mode) => ({
    kind: 'command', id: mode, label: moving === mode ? `Stop ${MOVE_SPEED[mode]}` : MOVE_LABEL[mode], run: () => set({ moving: moving === mode ? null : mode }),
  }));
}
