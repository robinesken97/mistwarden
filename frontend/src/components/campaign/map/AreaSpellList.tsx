import { useEffect } from 'react';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';

/** Reads the campaign's spells for the map (areas' looks and kinds). A component of its own, so it asks only once a map needs them. */
export default function AreaSpellList({ campaignId, onList }: { campaignId: string; onList: (spells: SpellSummary[]) => void }) {
  const { data } = useCampaignSpellsQuery(campaignId);
  useEffect(() => {
    if (Array.isArray(data)) onList(data);
  }, [data, onList]);
  return null;
}
