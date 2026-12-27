import api from '@/services/api';

/** One spell's full entry, as an opened row reads it and as its press down asks for it ahead. */
export const spellTextQuery = (campaignId: string | null, id: string) => ({ queryKey: ['campaign-spell', campaignId, id], queryFn: () => api.getCampaignSpell(campaignId, id) });
