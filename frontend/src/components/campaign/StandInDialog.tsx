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
import { CampaignRole, type CampaignMembership, type StandInView } from '@/types';
import { Avatar } from './LibraryRow';

export type StandInLasts = StandInView['until'];

export default function StandInDialog({ characterName, ownerName, ownerId, members, sessionOpen, onConfirm, onCancel }: {
  characterName: string;
  ownerName: string;
  ownerId: string;
  /** The campaign's members; its players but the owner are offered. */
  members: CampaignMembership[];
  /** Whether a session runs: without one there is none to stand in for. */
  sessionOpen: boolean;
  onConfirm: (userId: string, lasts: StandInLasts) => void;
  onCancel: () => void;
}) {
  const [userId, setUserId] = useState<string | null>(null);
  const [lasts, setLasts] = useState<StandInLasts>(sessionOpen ? 'session' : 'manual');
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
          {members.filter((m) => m.role === CampaignRole.PLAYER && m.userId !== ownerId).map((m) => (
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
          options={[...(sessionOpen ? [['session', 'For this session'] as const] : []), ['manual', 'Until I end it']]}
          onChange={setLasts}
        />
      </RowGroup>
    </ConfirmDialog>
  );
}
