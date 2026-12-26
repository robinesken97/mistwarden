// Added for Mistwarden on 2026-12-26.
/**
 * How hard the fight being set up is for the party (`POST .../encounter/rate`), over the DM's Start combat. The steps' names
 * and numbers are the administrator's table; while none is stored nothing is drawn. Drawn for the DM alone (InitiativeTracker).
 */

import { useQuery } from '@tanstack/react-query';
import { Swords } from 'lucide-react';
import { Hint } from '@/components/ui/Block';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import TurnLine from './TurnLine';
import { formatCount } from '@/utils/format';

/** The server's words for a missing table (backend services/encounterTable.ts NO_ENCOUNTER_TABLE), its only sign of it. */
const NO_TABLE = 'No encounter table is stored';
/** The most tokens one rating takes (backend validators/xp.ts). */
const TOKENS_MAX = 200;

export default function EncounterLine({ campaignId, tokenIds }: { campaignId: string; tokenIds: readonly string[] }) {
  const ids = [...tokenIds].sort().slice(0, TOKENS_MAX);
  const { data } = useQuery({
    queryKey: ['encounter-rating', campaignId, ids],
    // A refusal is an answer: said once, not asked again. Anything else (no connection, too many requests) draws nothing.
    queryFn: async () => {
      try {
        return await api.rateEncounter(campaignId, ids);
      } catch (err) {
        if ((err as { response?: { status?: number } }).response?.status !== 400) throw err;
        const problem = apiErrorMessage(err);
        return { problem: problem === NO_TABLE ? null : problem };
      }
    },
    retry: false,
    // The characters' levels and the table change elsewhere.
    staleTime: 0,
    gcTime: 0,
  });
  if (!data) return null;
  if ('problem' in data) return data.problem ? <Hint role="status" className="mb-4 text-center">{data.problem}</Hint> : null;
  if (data.creatures.length === 0) return null;
  const without = data.withoutXp.length;
  return (
    <TurnLine
      ring={<span className="grid size-8 place-items-center"><Swords className="size-6" /></span>}
      sub={`${formatCount(data.adjustedXp)} adjusted XP.${without > 0 ? ` ${without} without XP.` : ''}`}
    >
      {data.step ? data.step.name : `Below ${data.thresholds[0].name}`}
    </TurnLine>
  );
}
