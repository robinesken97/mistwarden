// Added for Mistwarden on 2026-12-19.
// A 5E character's choices (Fighting Style, Eldritch Invocations, Pact Boon, Metamagic, Favored Enemy, Natural Explorer,
// Draconic Ancestry) as the server lists them (GET /api/characters/:id/choices) and changes them (POST). The client never
// works out an option's prerequisites or a count: the rows of the picker are the server's view. Its own module, as
// useFeatureMappings, so a test that stubs hooks/queries for the sheet need not know it.

import { useContext } from 'react';
import { keepPreviousData, QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import api, { type ChoiceChange } from '@/services/api';
import type { Character } from '@/types';
import type { ChoiceView } from '@/utils/rules/effects';

/** Stands in where no provider is above (a sheet drawn on its own); its query is disabled, so it never reads. */
const NO_CLIENT = new QueryClient();

const keys = {
  all: (characterId: string) => ['character-choices', characterId] as const,
  list: (characterId: string, updatedAt: string | undefined) => ['character-choices', characterId, updatedAt ?? ''] as const,
};

/** What the sheet gets to draw its Choose controls and the picker with. */
export interface SheetChoices {
  /** Every choice the sheet has, the open ones included, as the server lists them. */
  list: ChoiceView[];
  /** A picker's changes to one choice, saved as one or not at all: throws the server's refusal. None to make (what was sent had arrived after all, its answer lost): the sheet is read again. */
  change: (changes: readonly ChoiceChange[]) => Promise<unknown>;
  /** A picked option put into an item, or (no `item`) taken out of the one it is in: throws the server's refusal. */
  imbue: (change: Parameters<typeof api.imbueItem>[1]) => Promise<ChoiceView>;
}

/**
 * The character's choices and the way to change them: for the owner and the GM (`onChanged` given: the sheet's save path),
 * nothing for anyone else (the route answers a reader and a spectator with "not found"). Read again when the sheet's version
 * changes (a level-up, a save on another device); a change answers the choice and the character, which `onChanged` takes in.
 */
export function useCharacterChoices(characterId: string, updatedAt: string | undefined, onChanged: ((character: Character) => void) | undefined): SheetChoices | undefined {
  const client = useContext(QueryClientContext);
  const enabled = !!onChanged && !!client;
  const query = useQuery({
    queryKey: keys.list(characterId, updatedAt),
    queryFn: () => api.getCharacterChoices(characterId).then((r) => r.choices),
    staleTime: 30_000,
    retry: 1,
    enabled,
    // The sheet's version moves on every save: keep the last list meanwhile, so the controls do not blink away.
    placeholderData: keepPreviousData,
  }, client ?? NO_CLIENT);
  if (!onChanged || !query.data) return undefined;
  const readSheet = () => api.getCharacter(characterId).then(({ character }) => onChanged(character));
  return {
    list: query.data,
    imbue: async (change) => {
      const answer = await api.imbueItem(characterId, change);
      client?.setQueryData(keys.list(characterId, answer.character.updatedAt), (list: ChoiceView[] | undefined) => (list ?? query.data).map((c) => (c.feature === answer.choice.feature ? answer.choice : c)));
      onChanged(answer.character);
      return answer.choice;
    },
    change: async (changes) => {
      if (changes.length === 0) return readSheet();
      const answer = await api.changeCharacterChoice(characterId, changes).catch((error: unknown) => {
        // A refusal means the list drawn is out of date (another device filled it), a lost answer that it may be: read it and the sheet again, so the picker shows the true state under the refusal.
        void client?.invalidateQueries({ queryKey: keys.all(characterId) });
        void readSheet().catch(() => undefined);
        throw error;
      });
      // The list under the version this save made, so the picker shows the new state at once; the other choices of the group are read again.
      client?.setQueryData(keys.list(characterId, answer.character.updatedAt), (list: ChoiceView[] | undefined) => (list ?? query.data).map((c) => (c.feature === answer.choice.feature ? answer.choice : c)));
      void client?.invalidateQueries({ queryKey: keys.all(characterId) });
      onChanged(answer.character);
      return answer.choice;
    },
  };
}
