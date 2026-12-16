/**
 * Campaign Invitation Modal
 */

import { useState, useEffect, useId } from 'react';
import { Check, XCircle, Users } from 'lucide-react';
import { api } from '@/services/api';
import Toast, { useToast } from '@/components/Toast';
import { CampaignRole } from '@/types';
import type { CampaignInvitation, CharacterSummary } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { Block, BlockStack, Button, Hint, Modal } from '@/components/ui';
import { Row, RowGroup } from '@/components/ui/Row';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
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
  const campaignTitleId = useId();
  const { toast, showToast, hideToast } = useToast();
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');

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
        fitContent
        footer={
          // One child, so the layout cannot flip with the label: "Accept Invitation" does not fit half a phone's row (181 px of button in 150),
          // so below 640 px the two stand one over the other in every state, from there up side by side at the right, as every Modal footer.
          <div className="flex flex-col gap-u12 sm:flex-row sm:justify-end">
            <Button type="button" variant="soft" className="text-danger-ink!" icon={XCircle} onClick={handleDecline} disabled={processing}>Decline</Button>
            <Button type="button" variant="soft-accent" className="sm:min-w-46!" icon={Check} onClick={handleAccept} disabled={processing}>{processing ? 'Processing' : 'Accept Invitation'}</Button>
          </div>
        }
      >
        {/* The body scrolls between the head and the buttons, and fades where there is more (as AssignCharacterModal's); 12 px of room each side for a row's fill (CheckList), 4 above and below so the trimmed first line keeps its tops. The Block spaces the error line, outside the scroller, 12 px under it. */}
        <Block className="min-h-0 flex-1">
        <div ref={bodyRef} className={cn('-mx-3 -my-1 min-h-0 overflow-y-auto px-3 py-1', scrollFade(more, { axis: 'y' }))}>
        <BlockStack>
          <Hint>You've been invited to join a campaign</Hint>

          {/* The campaign is the thing offered, so it stands in a frame of its own (as the settings' framed cards), apart from the words around it. */}
          <section aria-labelledby={campaignTitleId} className="rounded-xl border border-ink/12 p-4">
            <Block>
              <h3 id={campaignTitleId} className="m-0 text-lg leading-6 font-semibold text-brand-ink [overflow-wrap:anywhere] [text-box:trim-both_cap_alphabetic]">{campaignName}</h3>
              {invitation.campaign?.description && <Hint>{invitation.campaign.description}</Hint>}
              <div className="row-line mt-0! text-sm">
                <span className="library-row-parts">
                  <span>Game System: <span className="text-ink">{gameSystemName(invitation.campaign?.gameSystem || null)}</span></span>
                  {gmName && <span>{CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: <span className="text-ink">{gmName}</span></span>}
                </span>
              </div>
            </Block>
          </section>

          {/* Character Selection: several can come along, so each is a CheckRow */}
          <RowGroup
            title="Select Characters (Optional)"
            note="Choose which characters you'd like to bring to this campaign. You can also join without characters and add them later."
          >
            {loading ? (
              <Hint>Loading characters</Hint>
            ) : loadError ? (
              <Hint>You can still join without characters and add them later.</Hint>
            ) : characters.length === 0 ? (
              <Row flush title="No compatible characters available" line="Create a new character or unassign one from another campaign to bring it here." />
            ) : (
              <CheckList label="Characters to bring">
                {characters.map((character) => (
                  <CheckRow
                    key={character.id}
                    checked={selectedCharacterIds.includes(character.id)}
                    onChange={() => toggleCharacter(character.id)}
                    lead={character.tokenImageUrl ? (
                      <img src={character.tokenImageUrl} alt={character.name} className="size-10 rounded-full border border-moss-green/20 object-cover" />
                    ) : (
                      <span className="grid size-10 place-items-center rounded-full border border-moss-green/20 bg-moss-green/10 text-base font-semibold text-brand-ink">
                        {character.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    title={character.name}
                    line={character.gameSystem ? gameSystemName(character.gameSystem) : undefined}
                  />
                ))}
              </CheckList>
            )}
          </RowGroup>
        </BlockStack>
        </div>
        {/* Outside the scroller, above the buttons: a refusal shows wherever the list stands. */}
        {loadError && <Hint role="alert" className="shrink-0 text-danger-ink!">Your characters could not be loaded: {loadError}</Hint>}
        </Block>
      </Modal>

      <Toast message={toast.message} type={toast.type} show={toast.show} onClose={hideToast} />
    </>
  );
}
