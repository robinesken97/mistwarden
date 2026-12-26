// Added for Mistwarden on 2026-12-26.
// The sheets of the characters that are dodging, for the DM's creature: whether the Dodge counts turns on what the dodger
// sees, and its token does not carry all of it (utils/rules/targetContext.ts). Read only while someone is dodging.

import { useContext } from 'react';
import { QueryClientContext, useQueries } from '@tanstack/react-query';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { NO_CLIENT } from '@/hooks/useFeatureMappings';
import api from '@/services/api';
import { isDodge } from '@/utils/rules/targetContext';
import type { ContextEffect } from '@/utils/rules/targetContext';

export function useDodgerSheets(effects: readonly ContextEffect[], enabled: boolean): (characterId: string) => unknown {
  const client = useContext(QueryClientContext);
  const ids = enabled ? [...new Set(effects.flatMap((e) => (e.targetCharacterId && isDodge(e.effect) ? [e.targetCharacterId] : [])))] : [];
  const reads = useQueries({
    queries: ids.map((id) => ({ queryKey: turnSheetKey(id), queryFn: async () => (await api.getCharacter(id)).character.data as unknown, enabled: !!client })),
  }, client ?? NO_CLIENT);
  return (characterId) => reads[ids.indexOf(characterId)]?.data;
}
