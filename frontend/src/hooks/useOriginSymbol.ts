// Added for Mistwarden on 2026-12-25.
/**
 * The drawing of a sheet's species or feat. A sheet knows both by name alone,
 * so the campaign's library row of that name gives the symbol an administrator
 * picked (a subspecies its species') or the feat's kind; without one (a name
 * typed by hand, offline, no provider) the name alone decides.
 */

import { useCallback, useContext, useMemo } from 'react';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import api from '@/services/api';
import { useHeldEntries, withHeldOptions } from '@/hooks/useHeldEntries';
import { NO_CLIENT } from '@/hooks/useFeatureMappings';
import { originSymbol } from '@/utils/optionIcons';

export function useOriginSymbol(campaignId: string | null) {
  const client = useContext(QueryClientContext);
  const held = useHeldEntries();
  const { data: listed } = useQuery({
    queryKey: ['character-options', campaignId ?? 'instance'],
    queryFn: () => api.listCampaignCharacterOptions(campaignId),
    staleTime: 5 * 60_000,
    retry: 1,
    enabled: !!client,
  }, client ?? NO_CLIENT);
  const data = useMemo(() => withHeldOptions(listed, held), [listed, held]);
  return useCallback((kind: 'species' | 'feat', name: string) => {
    const same = (other: string) => other.trim().toLowerCase() === name.trim().toLowerCase();
    const row = kind === 'feat'
      ? data?.feats?.find((f) => same(f.name))
      : data?.species?.find((s) => same(s.name)) ?? data?.species?.find((s) => s.data.subspecies?.some((sub) => same(sub.name)));
    // The sheet's own name still counts: a subrace takes its species' drawing by it.
    return originSymbol(kind, row ? { ...row, name } : { name });
  }, [data]);
}
