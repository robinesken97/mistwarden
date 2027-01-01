// Added for Mistwarden on 2027-01-01.
/**
 * The character chooser after joining by an invitation link: one of the
 * player's own characters that fits the campaign, or a new one made the ways
 * My characters makes them. Nothing opens for a player who has one here.
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, UserRound } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import characterService from '@/services/character.service';
import { queryClient } from '@/lib/queryClient';
import { queryKeys } from '@/hooks/queries';
import { GameSystem, type Campaign, type CharacterSummary } from '@/types';
import { Button, Modal } from '@/components/ui';
import { facts } from '@/components/common/rowParts';
import { RingSymbol } from '@/components/common/ChangeList';
import { characterRing, classFacts } from '@/components/character/characterFacts';
import RadioRow, { RadioList } from '@/components/character/RadioRow';
import NewCharacterChooser, { type StartWay } from '@/components/character/builder/NewCharacterChooser';
import CharacterBuilder from '@/components/character/builder/CharacterBuilder';
import NewCharacterModal from '@/components/character/NewCharacterModal';
import ImportCharacterModal from '@/components/character/ImportCharacterModal';
import { gameSystemName, playedGameSystem } from '@/constants/game-systems';
import { systemsCompatible } from '@/utils/gameSystemCompatibility';
import { apiErrorMessage } from '@/utils/errors';

const NEW = 'new';

export default function FirstCharacter({ campaign, onDone }: { campaign: Campaign; onDone: () => void }) {
  const { user } = useAuth();
  const { refreshCampaign } = useCampaign();
  const { showToast } = useToast();
  // Asked as it opens: a character made here must not close it under its own last message.
  const [hasOne] = useState(() => (campaign.characters ?? []).some((c) => c.userId === user?.id));
  const { data: characters, isPending } = useQuery({
    queryKey: [...queryKeys.characters, 'first', campaign.id],
    queryFn: async () => (await api.listCharacters()).characters,
    enabled: !hasOne,
    // Without the list a new character can still be made.
    retry: false,
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [makes, setMakes] = useState(false);
  const [way, setWay] = useState<{ way: StartWay; campaign: Campaign | null; join: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (hasOne || isPending) return null;

  const system = playedGameSystem(campaign.gameSystem);
  const own: CharacterSummary[] = (characters ?? []).filter((c) => !c.campaignId && systemsCompatible(c.gameSystem, system));

  const finish = (words: string) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.characters });
    void refreshCampaign();
    showToast(words, 'success');
    onDone();
  };

  if (own.length > 0 && !makes) {
    const choice = picked ?? own[0].id;
    const choose = async () => {
      if (choice === NEW) { setMakes(true); return; }
      setSaving(true);
      setError('');
      try {
        const character = await characterService.assignCharacter(choice, campaign.id);
        finish(`${character.name} is in the campaign.`);
      } catch (err) {
        setError(apiErrorMessage(err) || 'Failed to bring the character.');
        setSaving(false);
      }
    };
    return (
      <Modal open onClose={onDone} title="Choose your character" icon={UserRound} size="sm" closeDisabled={saving} fitContent
        footer={<>
          <Button type="button" variant="soft" onClick={onDone} disabled={saving}>Later</Button>
          <Button type="button" variant="soft-accent" onClick={() => void choose()} loading={saving}>{choice === NEW ? 'Continue' : 'Bring'}</Button>
        </>}>
        <RadioList label="Character for this campaign" scrolls="max-h-[60vh]">
          {own.map((c) => (
            <RadioRow key={c.id} name="first-character" value={c.id} quiet="brand" checked={choice === c.id} onChange={() => setPicked(c.id)} disabled={saving}
              lead={characterRing(c)} title={c.name} line={facts(...classFacts(c.classes), c.gameSystem && gameSystemName(c.gameSystem))} />
          ))}
          <RadioRow name="first-character" value={NEW} quiet="brand" checked={choice === NEW} onChange={() => setPicked(NEW)} disabled={saving}
            lead={<RingSymbol grey><Plus /></RingSymbol>} title="New character" line="Make one for this campaign." />
        </RadioList>
        {error && <p role="alert" className="pt-3 text-sm text-danger-ink">{error}</p>}
      </Modal>
    );
  }

  // The guided builder and the import are 5E's ways in the chooser; another system starts with its sheet.
  if (campaign.gameSystem === GameSystem.FIFTH_EDITION && !way) {
    return <NewCharacterChooser campaigns={[campaign]} onClose={onDone} onChoose={(chosen, from, join) => setWay({ way: chosen, campaign: from, join })} />;
  }
  if (way?.way === 'guided') {
    return <CharacterBuilder campaign={way.campaign} join={way.join} onClose={onDone} onCreated={(c) => finish(`${c.name} was created.`)} />;
  }
  if (way?.way === 'import') {
    return (
      <ImportCharacterModal
        onClose={onDone}
        existingCharacterNames={(characters ?? []).map((c) => c.name)}
        onImport={async (data) => {
          const character = await characterService.createCharacter({ name: data.name, data: data.data, gameSystem: data.gameSystem as GameSystem | null, campaignId: campaign.id });
          finish(`${character.name} is in the campaign.`);
        }}
      />
    );
  }
  return <NewCharacterModal isOpen campaign={campaign} onClose={onDone} onSuccess={(c) => finish(`${c.name} was created.`)} />;
}
