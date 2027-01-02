// Added for Mistwarden on 2026-12-25.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/services/api';

/** The campaign's 5E characters, by the roster's order: whom the server lets the DM give things to and take on a day of travel. */
export function useCampaignCharacters(campaignId: string) {
  const { data, isError, isSuccess } = useQuery({ queryKey: ['campaign-roster', campaignId], queryFn: () => api.getCampaignCharacters(campaignId) });
  const characters = useMemo(() => (data?.roster ?? []).flatMap((m) => m.characters.filter((c) => c.gameSystem === 'FIFTH_EDITION').map((c) => ({ id: c.id, name: c.name, npc: c.npc === true }))), [data]);
  return { characters, isError, isSuccess };
}
