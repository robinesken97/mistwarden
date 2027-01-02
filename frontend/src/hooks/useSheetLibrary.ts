// Added for Mistwarden on 2027-01-01.
/**
 * The library rows a sheet's defaults are worked out from (utils/sheetDefaults.ts): the campaign's, or the instance's
 * without one. The classes are the builder's and the level-up's own read, so what one of them read is reused; without a provider
 * above (a sheet drawn on its own) nothing is read and the sheet alone decides.
 */

import { useContext, useMemo } from 'react';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { NO_CLIENT, useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { useHeldEntries, withHeld, withHeldOptions } from '@/hooks/useHeldEntries';
import api from '@/services/api';
import type { SheetLibrary } from '@/utils/sheetDefaults';

const KEPT = { staleTime: 5 * 60_000, retry: 1 } as const;

export function useSheetLibrary(campaignId: string | null): SheetLibrary {
  const client = useContext(QueryClientContext);
  const from = client ?? NO_CLIENT;
  const key = campaignId ?? 'instance';
  const classes = useQuery({ queryKey: ['campaign-classes', key], queryFn: () => api.listCampaignClasses(campaignId), ...KEPT, enabled: !!client }, from).data;
  const options = useQuery({ queryKey: ['character-options', key, 'numbers'], queryFn: () => api.listCampaignCharacterOptions(campaignId, 'numbers'), ...KEPT, enabled: !!client }, from).data;
  const mappings = useFeatureMappingsQuery().data;
  // What the sheet has of DM only entries, which the lists leave out for a player.
  const held = useHeldEntries();
  // On the editor's own page no campaign is at hand: its edition decides the slots of a half caster's first level.
  const here = useOptionalCampaign()?.campaign;
  const known = !!campaignId && here?.id === campaignId;
  const read = useQuery({ queryKey: ['campaign-edition', campaignId], queryFn: async () => (await api.getCampaign(campaignId!)).campaign.edition ?? null, ...KEPT, enabled: !!client && !!campaignId && !known }, from);
  const edition = (known ? here?.edition : read.data) ?? undefined;
  const waiting = !!campaignId && !known && read.isPending;
  return useMemo(() => ({
    classes: withHeld(classes?.classes, held?.classes), subclasses: withHeld(classes?.subclasses, held?.subclasses), options: withHeldOptions(options, held), mappings, edition, ...(waiting && { editionUnknown: true }),
  }), [classes, options, held, mappings, edition, waiting]);
}
