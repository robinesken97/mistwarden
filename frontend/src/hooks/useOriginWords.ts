// Added for Mistwarden on 2027-01-01.
/** The word for a race or species here (utils/originWords.ts): by the edition a page or window gives, else by the campaign around it. */

import { createContext, useContext } from 'react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { originWords, type OriginWords } from '@/utils/originWords';

/** Given by what shows a character outside its table: its own page, the builder. Undefined leaves it to the campaign around. */
export const EditionContext = createContext<string | undefined>(undefined);

export function useOriginWords(): OriginWords {
  const given = useContext(EditionContext);
  const campaign = useOptionalCampaign()?.campaign;
  return originWords(given ?? campaign?.edition);
}
