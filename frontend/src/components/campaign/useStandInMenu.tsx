/**
 * The DM's stand-in actions for the Party tab: the menu entries' handlers and the window that names one. The roster
 * hears the outcome from the table (`roster.updated`), as every other page does.
 */

import { useState } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import StandInDialog from './StandInDialog';

export function useStandInMenu() {
  const { campaign, activeSession } = useCampaign();
  const { showToast } = useToast();
  const [choosing, setChoosing] = useState<string | null>(null);
  const character = campaign?.characters?.find((c) => c.id === choosing);
  const members = campaign?.memberships ?? [];
  const send = (sent: Promise<void>, failed: string) =>
    void sent.catch((error: unknown) => showToast(apiErrorMessage(error) || failed, 'error'));
  return {
    standIn: {
      choose: setChoosing,
      takeBack: (characterId: string) => { if (campaign) send(api.endStandIn(campaign.id, characterId), 'The stand-in could not be ended.'); },
    },
    dialog: campaign && character && (
      <StandInDialog
        characterName={character.name}
        ownerName={members.find((m) => m.userId === character.userId)?.user?.displayName ?? 'the player'}
        ownerId={character.userId}
        members={members}
        sessionOpen={!!activeSession}
        onConfirm={(userId, until) => {
          setChoosing(null);
          send(api.nameStandIn(campaign.id, character.id, { userId, until }), 'The stand-in could not be named.');
        }}
        onCancel={() => setChoosing(null)}
      />
    ),
  };
}
