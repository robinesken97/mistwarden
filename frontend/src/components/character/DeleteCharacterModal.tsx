// ============================================
// Delete Character Modal
// Confirmation dialog, warning when the character is in a campaign
// ============================================

import { useState } from 'react';
import { Swords, Trash2 } from 'lucide-react';
import { Avatar } from '@/components/campaign/LibraryRow';
import { ListBody, ListGroup, PictureGroup } from '@/components/common/ChangeList';
import type { CharacterSummary, Campaign } from '@/types';
import { Button, Modal } from '@/components/ui';
import { apiErrorMessage } from '@/utils/errors';
import { gameSystemName } from '@/constants/game-systems';

interface DeleteCharacterModalProps {
  isOpen: boolean;
  character: CharacterSummary | null;
  campaign?: Campaign | null;
  onClose: () => void;
  onConfirm: (characterId: string) => Promise<void>;
}

export default function DeleteCharacterModal({
  isOpen,
  character,
  campaign,
  onClose,
  onConfirm,
}: DeleteCharacterModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleClose = () => {
    if (!loading) {
      setError('');
      onClose();
    }
  };

  if (!character) return null;

  // Check if character is in an active or paused campaign
  const isInActiveCampaign = campaign && (
    campaign.status === 'ACTIVE' || campaign.status === 'PAUSED'
  );

  // Check if character is in preparation/completed/archived campaign
  const isInInactiveCampaign = campaign && (
    campaign.status === 'PREPARATION' ||
    campaign.status === 'COMPLETED' ||
    campaign.status === 'ARCHIVED'
  );

  // An owner may delete a character in a campaign being played, as the
  // server allows; the dialog warns, naming the campaign.
  const handleConfirm = async () => {
    setError('');
    setLoading(true);

    try {
      await onConfirm(character.id);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to delete character.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title="Delete Character"
      icon={Trash2}
      size="sm"
      closeDisabled={loading}
      fitContent
      phoneSheet
      footer={
        <>
          <Button type="button" onClick={handleClose} disabled={loading} variant="secondary">
            Cancel
          </Button>
          <Button type="button" onClick={handleConfirm} loading={loading} icon={Trash2} variant="danger">
            {loading ? 'Deleting...' : 'Delete Character'}
          </Button>
        </>
      }
    >
      <ListBody
        lead={isInActiveCampaign
          ? `${character.name} is in a campaign being played. Deleting it takes it off the roster of ${campaign!.name} for everyone at the table. This cannot be undone.`
          : isInInactiveCampaign
            ? `This character is assigned to ${campaign!.name}. It is best to unassign it first. This cannot be undone.`
            : `Are you sure you want to delete "${character.name}"? This cannot be undone.`}
      >
        <PictureGroup name="Deleted" rows={[{ id: character.id, lead: <span className="size-10"><Avatar name={character.name} /></span>, title: character.name, line: gameSystemName(character.gameSystem) }]} />
        {campaign && (
          <ListGroup
            name="Campaign"
            rows={[{ id: campaign.id, symbol: <Swords aria-hidden="true" />, title: campaign.name, parts: [campaign.status.charAt(0) + campaign.status.slice(1).toLowerCase()] }]}
          />
        )}
        {error && <p role="alert" className="mt-4 text-sm text-danger-ink">{error}</p>}
      </ListBody>
    </Modal>
  );
}
