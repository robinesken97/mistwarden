// Added for Mistwarden on 2026-12-25.
import { useEffect, useState } from 'react';
import type { Token } from '@/types';
import { api } from '@/services/api';
import { useOptionalCampaign } from '@/contexts/CampaignContext';

/** The library's creature this token was placed from: its description, its picture and where it comes from. */
export function useLibraryCreature(token?: Pick<Token, 'creatureTemplateId'>) {
  const campaignId = useOptionalCampaign()?.campaign?.id;
  const [found, setFound] = useState<{ id: string; description?: string; source?: string; imageUrl?: string | null } | null>(null);
  const id = token?.creatureTemplateId;
  useEffect(() => {
    if (!id || !campaignId) return;
    let stale = false;
    api.getCreature(campaignId, id).then(
      (creature) => { if (!stale) setFound({ id, description: creature.statBlock?.description, source: creature.source, imageUrl: creature.imageUrl }); },
      // A creature that cannot be read leaves the group out.
      () => {},
    );
    return () => { stale = true; };
  }, [campaignId, id]);
  return found && found.id === id ? found : null;
}
