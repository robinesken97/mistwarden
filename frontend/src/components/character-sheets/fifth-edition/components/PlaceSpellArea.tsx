/**
 * A sheet spell's Place area: shown where the campaign page shows a map
 * and the spell's name, in any case, is a library spell with an area (the
 * campaign's own first, then the server's, then the SRD's), or a row linked
 * to a library spell with an area. It opens the map's AoE tool filled from
 * that spell.
 */

import { useContext } from 'react';
import { Target } from 'lucide-react';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import { SpellAreaCampaign, requestSpellArea, resolveSpellByName, spellAoE, withFallbackArea } from '@/utils/spells';
import type { SpellSummary } from '@/types/spells';

/** `resolved`: the linked spell the sheet read by id, for one the campaign's list leaves out. */
export function PlaceSpellArea({ name, spellId, resolved }: { name: string; spellId?: string; resolved?: SpellSummary | null }) {
  const campaignId = useContext(SpellAreaCampaign);
  return campaignId ? <PlaceSpellAreaIn campaignId={campaignId} name={name} spellId={spellId} resolved={resolved} /> : null;
}

function PlaceSpellAreaIn({ campaignId, name, spellId, resolved }: { campaignId: string; name: string; spellId?: string; resolved?: SpellSummary | null }) {
  const spells = useCampaignSpellsQuery(campaignId);
  const linked = spellId ? spells.data?.find((s) => s.id === spellId) ?? resolved ?? undefined : undefined;
  const spell = !spells.data ? null : linked ? withFallbackArea(linked, spells.data) : resolveSpellByName(spells.data, name);
  const aoe = spell ? spellAoE(spell) : null;
  if (!aoe) return null;
  return (
    <button
      type="button"
      onClick={() => requestSpellArea(aoe)}
      aria-label={`Place area of ${name}`}
      className="touch-target inline-flex items-center justify-center gap-1 px-2 py-0.5 text-xs rounded-full border border-info/30 text-info-ink hover:bg-info/10 transition-colors"
    >
      <Target className="w-3 h-3" aria-hidden="true" /> Place area
    </button>
  );
}
