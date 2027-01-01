// Added for Mistwarden on 2026-12-19 (moved from components/campaign/TurnPrompts.tsx).
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export const turnSheetKey = (characterId: string) => ['turn-sheet', characterId];

/** A character's sheet, read for its bonuses and weapons (the turn's cards, the save prompt); a sheet this member may not read stays unknown. */
export function useSheetOf(characterId: string | null | undefined): FifthEditionCharacterData | undefined {
  return useSheetQuery(characterId).data;
}

/** That read, for several sheets at once (useQueries). */
export const sheetQuery = (characterId: string | null | undefined) => queryOptions<FifthEditionCharacterData>({
  queryKey: turnSheetKey(characterId ?? ''),
  queryFn: async () => (await api.getCharacter(characterId!)).character.data as FifthEditionCharacterData,
  enabled: !!characterId,
  staleTime: 30_000,
  // A card that appears reads it anew: the arms or the form may have changed within that half minute.
  refetchOnMount: 'always',
  retry: false,
});

/** The same read with its state, for who has to know whether it is still under way or has failed. */
export const useSheetQuery = (characterId: string | null | undefined) => useQuery(sheetQuery(characterId));
