/**
 * Campaign Invitation Modal
 */

import { useState, useEffect } from 'react';
import { Check, XCircle, Users } from 'lucide-react';
import { api } from '@/services/api';
import Toast, { useToast } from '@/components/Toast';
import { CampaignRole } from '@/types';
import type { CampaignInvitation, CharacterSummary } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { Block, BlockStack, Button, Hint, Modal } from '@/components/ui';
import { Row, RowGroup } from '@/components/ui/Row';
import { apiErrorMessage } from '@/utils/errors';
import { gameSystemName, playedGameSystem } from '@/constants/game-systems';
import { systemsCompatible } from '@/utils/gameSystemCompatibility';

interface InvitationModalProps {
  invitation: CampaignInvitation;
  onClose: () => void;
  onAccept: () => void;
  onDecline: () => void;
}

export default function InvitationModal({
  invitation,
  onClose,
  onAccept,
  onDecline,
}: InvitationModalProps) {
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  // Why the characters could not be loaded, so none is not taken for none owned.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const { toast, showToast, hideToast } = useToast();

  // Fetch user's characters
  useEffect(() => {
    const fetchCharacters = async () => {
      try {
        setLoading(true);
        const response = await api.listCharacters();

        // Unassigned characters the server will let join this campaign
        const compatible = response.characters.filter(
          (char: CharacterSummary) => !char.campaignId && systemsCompatible(char.gameSystem, playedGameSystem(invitation.campaign?.gameSystem))
        );

        setCharacters(compatible);
      } catch (error) {
        setLoadError(apiErrorMessage(error) || 'Please try again later');
      } finally {
        setLoading(false);
      }
    };

    fetchCharacters();
  }, [invitation.campaign?.gameSystem]);

  // Toggle character selection
  const toggleCharacter = (characterId: string) => {
    setSelectedCharacterIds((prev) =>
      prev.includes(characterId)
        ? prev.filter((id) => id !== characterId)
        : [...prev, characterId]
    );
  };

  // Handle accept invitation
  const handleAccept = async () => {
    try {
      setProcessing(true);
      await api.acceptInvitation(invitation.id, selectedCharacterIds);
      onAccept();
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Failed to accept invitation', 'error');
    } finally {
      setProcessing(false);
    }
  };

  // Handle decline invitation
  const handleDecline = async () => {
    try {
      setProcessing(true);
      await api.declineInvitation(invitation.id);
      onDecline();
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Failed to decline invitation', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const campaignName = invitation.campaign?.name;
  const gmName = invitation.campaign?.gm?.displayName;

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Campaign Invitation"
        icon={Users}
        size="lg"
        closeDisabled={processing}
        footer={
          <>
            <Button type="button" variant="danger" icon={XCircle} onClick={handleDecline} disabled={processing}>Decline</Button>
            <Button type="button" icon={Check} onClick={handleAccept} disabled={processing}>{processing ? 'Processing...' : 'Accept Invitation'}</Button>
          </>
        }
      >
        <BlockStack>
          {/* Campaign Details */}
          <Block>
            <Hint>You've been invited to join a campaign</Hint>
            <Row
              flush
              lead={<span className="grid size-10 place-items-center rounded-full bg-fill text-base font-semibold text-brand-ink" aria-hidden="true">{campaignName?.charAt(0).toUpperCase()}</span>}
              title={<h3 className="contents font-body text-ink">{campaignName}</h3>}
              line={
                <span className="library-row-parts">
                  <span>Game System: <span className="text-ink">{gameSystemName(invitation.campaign?.gameSystem || null)}</span></span>
                  {gmName && <span>{CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: <span className="text-ink">{gmName}</span></span>}
                </span>
              }
            />
            {invitation.campaign?.description && <Hint>{invitation.campaign.description}</Hint>}
          </Block>

          {/* Character Selection */}
          <RowGroup
            title="Select Characters (Optional)"
            note="Choose which characters you'd like to bring to this campaign. You can also join without characters and add them later."
          >
            {loading ? (
              <Hint>Loading characters...</Hint>
            ) : loadError ? (
              <Row flush title={`Your characters could not be loaded: ${loadError}`} line="You can still join without characters and add them later." />
            ) : characters.length === 0 ? (
              <Row flush title="No compatible characters available" line="Create a new character or unassign one from another campaign to bring it here." />
            ) : (
              <div className="-mx-2 flex max-h-64 flex-col overflow-y-auto px-2">
                {characters.map((character) => (
                  <Row
                    key={character.id}
                    as="label"
                    className="group -mx-2 px-2 hover:bg-fill has-[:checked]:bg-fill-on has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand cursor-pointer"
                    lead={character.tokenImageUrl ? (
                      <img src={character.tokenImageUrl} alt={character.name} className="size-10 rounded-full border border-moss-green/20 object-cover" />
                    ) : (
                      <span className="grid size-10 place-items-center rounded-full border border-moss-green/20 bg-moss-green/10 text-base font-semibold text-brand-ink">
                        {character.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    title={character.name}
                    line={character.gameSystem ? gameSystemName(character.gameSystem) : undefined}
                    trailing={<span className="row-slot"><Check className="size-5 text-brand-ink opacity-0 group-has-[:checked]:opacity-100" aria-hidden="true" /></span>}
                  >
                    {/* The row is the choice: the box hidden, the row filled and a check shown while chosen. */}
                    <input
                      type="checkbox"
                      checked={selectedCharacterIds.includes(character.id)}
                      onChange={() => toggleCharacter(character.id)}
                      className="sr-only"
                    />
                  </Row>
                ))}
              </div>
            )}
          </RowGroup>
        </BlockStack>
      </Modal>

      <Toast message={toast.message} type={toast.type} show={toast.show} onClose={hideToast} />
    </>
  );
}
