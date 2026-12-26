/** The new sheet on its Spells tab, under the props the old Spells part took: for the rules tests that were written against that part. */

import { useContext } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { QueryClient, QueryClientContext, QueryClientProvider } from '@tanstack/react-query';
import Sheet from '@/components/sheet/Sheet';
import type { SheetLive } from '../sheetLive';
import type { SheetRollHandler } from '../../useSheetRolls';

export const SpellsSheet = ({ spellcasting, character, campaignId = null, live, onRollDamage, onRollAttack }: {
  spellcasting: unknown; character: object; campaignId?: string | null; live?: SheetLive; onRollDamage?: SheetRollHandler; onRollAttack?: SheetRollHandler;
}) => {
  // The test's own query client where it gives one.
  const own = useContext(QueryClientContext);
  return (
    <QueryClientProvider client={own ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Sheet character={{ id: 'c1', name: 'Test', gameSystem: 'FIFTH_EDITION', campaignId, data: { ...character, spellcasting } } as never} live={live} onRoll={onRollDamage ?? onRollAttack} />
    </QueryClientProvider>
  );
};

export const openSpells = () => fireEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
