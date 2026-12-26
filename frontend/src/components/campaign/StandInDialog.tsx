/**
 * Who plays a character while its owner is away: the members as rows, then how long it lasts. Asked from a character's
 * menu in the Party tab.
 */

import { useState } from 'react';
import { Gamepad2 } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import RadioRow, { RadioList } from '@/components/character/RadioRow';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { RowGroup } from '@/components/ui/Row';
import { CampaignRole, type CampaignMembership } from '@/types';
import { Avatar } from './LibraryRow';

export type StandInLasts = 'session' | 'manual';

export default function StandInDialog({ characterName, ownerName, ownerId, members, onConfirm, onCancel }: {
  characterName: string;
  ownerName: string;
  ownerId: string;
  /** The campaign's members; the DM and the owner are not offered. */
  members: CampaignMembership[];
  onConfirm: (userId: string, lasts: StandInLasts) => void;
  onCancel: () => void;
}) {
  const [userId, setUserId] = useState<string | null>(null);
  const [lasts, setLasts] = useState<StandInLasts>('session');
  return (
    <ConfirmDialog
      isOpen
      variant="info"
      icon={Gamepad2}
      title="Stand-in"
      subtitle={characterName}
      message={`Who plays ${characterName} while ${ownerName} is away?`}
      confirmLabel="Done"
      confirmDisabled={!userId}
      onConfirm={() => { if (userId) onConfirm(userId, lasts); }}
      onCancel={onCancel}
      list
    >
      <RowGroup title="Members">
        <RadioList label="Members">
          {members.filter((m) => m.role !== CampaignRole.GM && m.userId !== ownerId).map((m) => (
            <RadioRow
              key={m.userId}
              name="stand-in"
              value={m.userId}
              quiet="brand"
              checked={userId === m.userId}
              onChange={() => setUserId(m.userId)}
              lead={<span className="size-10"><Avatar name={m.user?.displayName ?? '?'} /></span>}
              title={m.user?.displayName ?? 'Unknown'}
            />
          ))}
        </RadioList>
      </RowGroup>
      <RowGroup title="How long">
        <ChoiceSegments<StandInLasts>
          label="How long"
          hideLabel
          fit
          value={lasts}
          options={[['session', 'For this session'], ['manual', 'Until I end it']]}
          onChange={setLasts}
        />
      </RowGroup>
    </ConfirmDialog>
  );
}
