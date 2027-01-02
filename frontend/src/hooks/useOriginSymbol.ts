// Added for Mistwarden on 2026-12-25.
/**
 * The drawing of a sheet's species or feat. A sheet knows both by name alone,
 * so the campaign's library row of that name gives the symbol an administrator
 * picked (a subspecies its species'), from the first row that has one where several books
 * have the name, or the feat's kind; without one (a name
 * typed by hand, offline, no provider) the name alone decides.
 */

import { useCallback, useContext, useMemo } from 'react';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import api from '@/services/api';
import { useHeldEntries, withHeldOptions } from '@/hooks/useHeldEntries';
import { NO_CLIENT } from '@/hooks/useFeatureMappings';
import type { FeatRow, SpeciesRow } from '@/types/characterOptions';
import { originSymbol } from '@/utils/optionIcons';
import { sameName as same } from '@/utils/onePerName';

export function useOriginSymbol(campaignId: string | null) {
  const client = useContext(QueryClientContext);
  const held = useHeldEntries();
  const { data: listed } = useQuery({
    queryKey: ['character-options', campaignId ?? 'instance', 'all'],
    queryFn: () => api.listCampaignCharacterOptions(campaignId, true),
    staleTime: 5 * 60_000,
    retry: 1,
    enabled: !!client,
  }, client ?? NO_CLIENT);
  const data = useMemo(() => withHeldOptions(listed, held), [listed, held]);
  return useCallback((kind: 'species' | 'feat', name: string) => {
    const all: ReadonlyArray<FeatRow | SpeciesRow> = (kind === 'feat' ? data?.feats : data?.species) ?? [];
    const own = all.some((r) => same(r.name, name)) ? name : kind === 'species' && data?.species?.find((s) => s.data?.subspecies?.some((sub) => same(sub.name, name)))?.name;
    const rows = own ? all.filter((r) => same(r.name, own)) : [];
    const row = rows.find((r) => r.icon) ?? rows[0];
    // The sheet's own name still counts: a subrace takes its species' drawing by it.
    return originSymbol(kind, row ? { ...row, name } : { name });
  }, [data]);
}
