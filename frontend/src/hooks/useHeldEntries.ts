// Added for Mistwarden on 2027-01-01.
/**
 * What a sheet has of the library's DM only entries: the lists leave those out for a player, so the sheet reads its own
 * beside them (backend services/heldEntries.ts). A component that shows one character's sheet provides its id; without
 * one, offline or where the read fails, the lists alone.
 */

import { createContext, useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery, type UseQueryResult } from '@tanstack/react-query';
import api from '@/services/api';
import type { CharacterOptions } from '@/types/characterOptions';
import type { HeldEntries } from '@/types/dmOnly';
import { nameKey } from '@/utils/onePerName';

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

/** The read itself, for a window that has to know whether it is through. `characterId`: as useHeldEntries. */
export function useHeldEntriesRead(characterId?: string | null): UseQueryResult<HeldEntries> {
  const provided = useContext(SheetCharacterContext);
  const client = useContext(QueryClientContext);
  const id = characterId === undefined ? provided : characterId;
  return useQuery({ ...heldEntriesQuery(id ?? ''), enabled: !!client && !!id }, client ?? NO_CLIENT);
}

/** `characterId`: the sheet's, where the component asking is the one that provides it. */
export const useHeldEntries = (characterId?: string | null): HeldEntries | undefined => useHeldEntriesRead(characterId).data;

type Named = { name: string; className?: string; versions?: Array<{ id: string }> };
/** A subclass is told apart by its class too. */
const sameEntry = (a: object, b: object) => nameKey(a as Named) === nameKey(b as Named);

/** A list with what the sheet has first, in place of the rows of those names: the sheet means that one (backend heldEntries.ts heldFirst). The list itself where the sheet has nothing of it, so its identity holds. */
export function withHeld<T extends { id: string }>(rows: T[], held: T[] | undefined): T[];
export function withHeld<T extends { id: string }>(rows: T[] | undefined, held: T[] | undefined): T[] | undefined;
export function withHeld<T extends { id: string }>(rows: T[] | undefined, all: T[] | undefined): T[] | undefined {
  // One that stands as a version in a merged row (utils/onePerName.ts) is found there by its book.
  const held = all?.filter((h) => !rows?.some((r) => (r as unknown as Named).versions?.some((v) => v.id === h.id)));
  if (!rows || !held?.length) return rows;
  const rest = rows.filter((r) => !held.some((h) => h.id === r.id || sameEntry(h, r)));
  return rest.length + held.length === rows.length && held.every((h) => rows.some((r) => r.id === h.id)) ? rows : [...held, ...rest];
}

/** The species, backgrounds and feats with what the sheet has beside them. An answer without one of the lists counts as having none of it. */
export function withHeldOptions(options: CharacterOptions | undefined, held: HeldEntries | undefined): CharacterOptions | undefined {
  if (!options || !held || !(held.species?.length || held.backgrounds?.length || held.feats?.length)) return options;
  return { ...options, species: withHeld(options.species, held.species), backgrounds: withHeld(options.backgrounds, held.backgrounds), feats: withHeld(options.feats, held.feats) };
}
