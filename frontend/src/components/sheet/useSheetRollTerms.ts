// Added for Mistwarden on 2026-12-26.
/** What a roll of this 5E character is made of (utils/sheetRollTerms.ts), with the library items it carries and the table's effects as they are at the press. */
import { useCallback, useEffect, useRef } from 'react';
import { heldForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { useLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { useGameStore } from '@/stores/gameStore';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';
import { sheetRollTerms } from '@/utils/sheetRollTerms';

/** `extra`: what the caller knows was added beside the row's own (utils/sheetRollTerms.ts). */
export type RollTermsOf = (expression: string, purpose: string, extra?: readonly RollTerm[]) => { terms?: RollTerm[] };

/** As the field of a roll: empty where the terms are not known. A creature's form rolls with the creature's numbers, whose parts the sheet does not hold. */
export function useSheetRollTerms(character: Character | null | undefined): RollTermsOf {
  const data = character?.gameSystem === 'FIFTH_EDITION' ? (character.data as FifthEditionCharacterData) : null;
  const { linked } = useLinkedItems(character?.campaignId ?? null, data?.inventory ?? []);
  const now = useRef({ character, data, linked });
  useEffect(() => { now.current = { character, data, linked }; });
  return useCallback<RollTermsOf>((expression, purpose, extra) => {
    const { character, data, linked } = now.current;
    if (!data || !character || heldForm(character)) return {};
    const terms = sheetRollTerms({ data, linked, effects: useGameStore.getState().effects.filter((e) => e.targetCharacterId === character.id) }, expression, purpose, extra);
    return terms ? { terms } : {};
  }, []);
}
