// Added for Mistwarden on 2026-12-13.
// The instance's feature mappings and the library origins of a sheet's names
// (backend routes/featureMappings.ts), read by any signed-in user. Its own
// module, not hooks/queries, so a test that stubs that one for the sheet need
// not know these.

import { useContext } from 'react';
import { keepPreviousData, QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import api from '@/services/api';
import type { OriginNames } from '@/utils/featureGroups';

/** Stands in where no provider is above (a sheet drawn on its own); its query is disabled, so it never reads. */
export const NO_CLIENT = new QueryClient();

const keys = {
  mappings: ['feature-mappings'] as const,
  origins: (names: OriginNames, campaignId: string | null) => ['feature-origins', campaignId, names] as const,
};

/**
 * The instance's feature mappings, read by the level-up and the builder
 * before the SRD table; undefined while they load or if the read fails (the
 * SRD table alone then). They change when an admin edits one, so a read is
 * kept for a few minutes only.
 */
export function useFeatureMappingsQuery() {
  const client = useContext(QueryClientContext);
  return useQuery({
    queryKey: keys.mappings,
    queryFn: () => api.listFeatureMappings(),
    staleTime: 5 * 60_000,
    retry: 1,
    // Without a provider above (a dialog drawn on its own), nothing is read: the SRD table alone.
    enabled: !!client,
  }, client ?? NO_CLIENT);
}

/** The library rows a sheet's names point at, for the feature groups; undefined while it loads or offline (the groups fall back to the SRD table). */
export function useFeatureOriginsQuery(names: OriginNames, campaignId: string | null, enabled = true) {
  const client = useContext(QueryClientContext);
  return useQuery({
    queryKey: keys.origins(names, campaignId),
    queryFn: () => api.getFeatureOrigins(names, campaignId),
    staleTime: 5 * 60_000,
    retry: 1,
    enabled: enabled && !!client,
    // The sheet's names change as it is edited: keep the last answer meanwhile, so the groups do not flicker back to the SRD table.
    placeholderData: keepPreviousData,
  }, client ?? NO_CLIENT);
}
