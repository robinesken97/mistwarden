// Added for Mistwarden on 2027-01-01.
/**
 * What a sheet has of the library's DM only entries: the lists leave those out for a player, so the sheet reads its own
 * beside them (backend services/heldEntries.ts). A component that shows one character's sheet provides its id; without
 * one, offline or where the read fails, the lists alone.
 */

import { createContext, useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import api from '@/services/api';
import type { CharacterOptions } from '@/types/characterOptions';
import type { HeldEntries } from '@/types/dmOnly';

/** The character whose sheet is shown; null for none, or a template's. */
export const SheetCharacterContext = createContext<string | null>(null);

/** Stands in where no provider is above; its query is disabled. */
const NO_CLIENT = new QueryClient();

export const heldEntriesQuery = (characterId: string) => ({
  queryKey: ['held-entries', characterId] as const,
  queryFn: () => api.getHeldEntries(characterId),
  staleTime: 5 * 60_000,
  retry: false,
});

/** `characterId`: the sheet's, where the component asking is the one that provides it. */
export function useHeldEntries(characterId?: string | null): HeldEntries | undefined {
  const provided = useContext(SheetCharacterContext);
  const client = useContext(QueryClientContext);
  const id = characterId === undefined ? provided : characterId;
  return useQuery({ ...heldEntriesQuery(id ?? ''), enabled: !!client && !!id }, client ?? NO_CLIENT).data;
}

/** A list with what the sheet has beside it; the list itself where that is nothing new, so its identity holds. */
export function withHeld<T extends { id: string }>(rows: T[], held: T[] | undefined): T[];
export function withHeld<T extends { id: string }>(rows: T[] | undefined, held: T[] | undefined): T[] | undefined;
export function withHeld<T extends { id: string }>(rows: T[] | undefined, held: T[] | undefined): T[] | undefined {
  const more = rows && held?.filter((h) => !rows.some((r) => r.id === h.id));
  return more?.length ? [...rows!, ...more] : rows;
}

/** The species, backgrounds and feats with what the sheet has beside them. */
export function withHeldOptions(options: CharacterOptions | undefined, held: HeldEntries | undefined): CharacterOptions | undefined {
  if (!options || !held || !(held.species.length + held.backgrounds.length + held.feats.length)) return options;
  return { ...options, species: withHeld(options.species, held.species), backgrounds: withHeld(options.backgrounds, held.backgrounds), feats: withHeld(options.feats, held.feats) };
}
