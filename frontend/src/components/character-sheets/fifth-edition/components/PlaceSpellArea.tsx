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
import { SpellAreaCampaign, requestSpellArea, resolveSpellByName, spellAoE, withFallbackArea, type SpellAoE } from '@/utils/spells';
import { itemAreaAoE, makesArea } from '@/utils/itemAreas';
import type { SpellSummary } from '@/types/spells';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';

/** The AoE tool's template of this spell; null where there is no map or the spell has no area. */
export function useSpellAoE(name: string, spellId?: string, resolved?: SpellSummary | null): SpellAoE | null {
  const campaignId = useContext(SpellAreaCampaign);
  const spells = useCampaignSpellsQuery(campaignId);
  const linked = spellId ? spells.data?.find((s) => s.id === spellId) ?? resolved ?? undefined : undefined;
  const spell = !spells.data ? null : linked ? withFallbackArea(linked, spells.data) : resolveSpellByName(spells.data, name);
  return spell ? spellAoE(spell) : null;
}

/** Opens the map's AoE tool filled from this spell; null where there is no map or the spell has no area. */
export function useSpellAreaPlacement(name: string, spellId?: string, resolved?: SpellSummary | null): (() => void) | null {
  const aoe = useSpellAoE(name, spellId, resolved);
  return aoe ? () => requestSpellArea(aoe) : null;
}

/** `resolved`: the linked spell the sheet read by id, for one the campaign's list leaves out. */
export function PlaceSpellArea(props: { name: string; spellId?: string; resolved?: SpellSummary | null }) {
  // Without a map the list is not asked for at all.
  return useContext(SpellAreaCampaign) ? <PlaceSpellAreaIn {...props} /> : null;
}

function PlaceSpellAreaIn({ name, spellId, resolved }: { name: string; spellId?: string; resolved?: SpellSummary | null }) {
  const place = useSpellAreaPlacement(name, spellId, resolved);
  if (!place) return null;
  return (
    <button
      type="button"
      onClick={place}
      aria-label={`Place area of ${name}`}
      className="touch-target inline-flex items-center justify-center gap-1 px-2 py-0.5 text-xs rounded-full border border-info/30 text-info-ink hover:bg-info/10 transition-colors"
    >
      <Target className="w-3 h-3" aria-hidden="true" /> Place area
    </button>
  );
}

/**
 * An inventory item's Place area (terrain mock 13): a wand that casts an area spell, or caltrops and ball bearings
 * (utils/itemAreas.ts). In the open row, a soft button the row's width with its note under it; it opens the map's
 * Spell area card filled from the item. It spends no charge: Use does.
 */
export function PlaceItemArea({ name, symbol }: { name: string; symbol: { src: string; ring: string } }) {
  const campaignId = useContext(SpellAreaCampaign);
  return campaignId && makesArea(name) ? <PlaceItemAreaIn campaignId={campaignId} name={name} symbol={symbol} /> : null;
}

function PlaceItemAreaIn({ campaignId, name, symbol }: { campaignId: string; name: string; symbol: { src: string; ring: string } }) {
  const spells = useCampaignSpellsQuery(campaignId);
  const placed = spells.data ? itemAreaAoE(name, spells.data, symbol) : null;
  if (!placed) return null;
  return (<>
    <Button variant="soft" icon={Target} className="w-full" onClick={() => requestSpellArea(placed.aoe)} aria-label={`Place area of ${name}`}>Place area</Button>
    <Hint>{placed.hint}</Hint>
  </>);
}
