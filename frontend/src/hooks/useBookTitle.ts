// Added for Mistwarden on 2027-01-01.
/** A book's full title in the character builder and the level-up, as the campaign's rules name it; its tag while the titles load, without one, and outside a campaign. */

import { createContext, useContext } from 'react';
import { useLibrarySources } from '@/components/campaign/LibraryRow';
import { sourceName } from '@/components/character/builder/NewCharacterChooser';

/** The campaign whose books the choices inside come from. */
export const BooksOf = createContext<string | null>(null);

export function useBookTitle(campaignId: string | null = null): (source: string) => string {
  const within = useContext(BooksOf);
  const { titles } = useLibrarySources(campaignId ?? within);
  return (source) => titles.get(source) ?? sourceName(source);
}
