// Added for Mistwarden on 2027-01-01.
/**
 * The character chooser after joining by an invitation link, for a player who
 * has characters already: one of theirs that fits the campaign, or a new one,
 * made where every new character is (enterCampaign). Nothing opens for a
 * player who has one here.
 */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Plus, UserRound } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { enterCampaign } from '@/hooks/useTable';
import { api } from '@/services/api';
import characterService from '@/services/character.service';
import { queryClient } from '@/lib/queryClient';
import { queryKeys } from '@/hooks/queries';
import type { Campaign } from '@/types';
import { Button, Modal } from '@/components/ui';
import { facts } from '@/components/common/rowParts';
import { RingSymbol } from '@/components/common/ChangeList';
import { characterRing, classFacts } from '@/components/character/characterFacts';
import RadioRow, { RadioList } from '@/components/character/RadioRow';
import { gameSystemName, playedGameSystem } from '@/constants/game-systems';
import { systemsCompatible } from '@/utils/gameSystemCompatibility';
import { apiErrorMessage } from '@/utils/errors';

const NEW = 'new';

export default function FirstCharacter({ campaign, onDone }: { campaign: Campaign; onDone: () => void }) {
  const { user } = useAuth();
  const { refreshCampaign } = useCampaign();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const hasOne = (campaign.characters ?? []).some((c) => c.userId === user?.id);
  const { data: characters } = useQuery({
    queryKey: [...queryKeys.characters, 'first', campaign.id],
    queryFn: async () => (await api.listCharacters()).characters,
    enabled: !hasOne,
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const own = characters?.filter((c) => !c.campaignId && systemsCompatible(c.gameSystem, playedGameSystem(campaign.gameSystem)));
  // None of theirs fits this campaign's system: a new one is all there is to choose.
  const noneFits = !hasOne && own?.length === 0;
  useEffect(() => {
    if (!noneFits) return;
    // Answered first, so Back from the new character shows the table and not this again.
    onDone();
    enterCampaign(navigate, campaign.id, true);
  }, [noneFits, navigate, campaign.id, onDone]);

  if (hasOne || !own?.length) return null;

  const choice = picked ?? own[0].id;
  const choose = async () => {
    if (choice === NEW) { onDone(); enterCampaign(navigate, campaign.id, true); return; }
    setSaving(true);
    setError('');
    try {
      const character = await characterService.assignCharacter(choice, campaign.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.characters });
      void refreshCampaign();
      showToast(`${character.name} is in the campaign.`, 'success');
      onDone();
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
