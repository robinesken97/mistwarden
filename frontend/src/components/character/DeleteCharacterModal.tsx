// ============================================
// Delete Character Modal
// Confirmation dialog, warning when the character is in a campaign
// ============================================

import { useEffect, useState } from 'react';
import { Swords, Trash2 } from 'lucide-react';
import { Avatar } from '@/components/campaign/LibraryRow';
import { ListBody, ListGroup, PictureGroup } from '@/components/common/ChangeList';
import type { CharacterSummary, Campaign } from '@/types';
import { Button, Modal } from '@/components/ui';
import { apiErrorMessage } from '@/utils/errors';
import { gameSystemName } from '@/constants/game-systems';
import { OriginGlyph } from '@/components/campaign/OptionIcon';
import { api } from '@/services/api';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

interface DeleteCharacterModalProps {
  isOpen: boolean;
  character: CharacterSummary | null;
  campaign?: Campaign | null;
  onClose: () => void;
  onConfirm: (characterId: string) => Promise<void>;
}

/** The character's classes, from its sheet: the list the dialog opens from carries none. Empty until read, or without one. */
function useClasses(characterId: string | null | undefined): { name: string; level: number }[] {
  const [read, setRead] = useState<{ id: string; classes: { name: string; level: number }[] }>();
  useEffect(() => {
    if (!characterId) return;
    let stale = false;
    api.getCharacter(characterId).then(({ character }) => {
      const data = character.data as FifthEditionCharacterData;
      const classes = data.classes?.length ? data.classes : data.class ? [{ name: data.class, level: data.level }] : [];
      if (!stale) setRead({ id: characterId, classes });
    }).catch(() => undefined);
    return () => { stale = true; };
  }, [characterId]);
  return read && read.id === characterId ? read.classes : [];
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
  const classes = useClasses(isOpen && character?.gameSystem === 'FIFTH_EDITION' ? character.id : null);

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
      title="Delete character"
      subtitle={character.name}
      icon={Trash2}
      iconInk="text-danger-ink"
      size="sm"
      closeDisabled={loading}
      fitContent
      phoneSheet
      footer={
        <>
          <Button type="button" onClick={handleClose} disabled={loading} variant="secondary">
            Cancel
          </Button>
          <Button type="button" onClick={handleConfirm} loading={loading} variant="danger">
            {loading ? 'Deleting.' : 'Delete character'}
          </Button>
        </>
      }
    >
      <ListBody
        problem={error}
        lead={isInActiveCampaign
          ? `${character.name} is in a campaign being played. Deleting it takes it off the roster of ${campaign!.name} for everyone at the table. This cannot be undone.`
          : isInInactiveCampaign
            ? `This character is assigned to ${campaign!.name}. It is best to unassign it first. This cannot be undone.`
            : `Are you sure you want to delete "${character.name}"? This cannot be undone.`}
      >
        <PictureGroup name="Deleted" rows={[{ id: character.id, lead: <span className="size-10"><Avatar name={character.name} /></span>, title: character.name, line: classes.length
          ? <span className="library-row-parts">{classes.map((c) => <span key={c.name}><OriginGlyph kind="class" name={c.name}>{`${c.name} ${c.level}`}</OriginGlyph></span>)}<span>{gameSystemName(character.gameSystem)}</span></span>
          : gameSystemName(character.gameSystem) }]} />
        {campaign && (
          <ListGroup
            name="Campaign"
            rows={[{ id: campaign.id, symbol: <Swords aria-hidden="true" />, title: campaign.name, parts: [campaign.status.charAt(0) + campaign.status.slice(1).toLowerCase()] }]}
          />
        )}
      </ListBody>
    </Modal>
  );
}
