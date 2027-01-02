// Added for Mistwarden on 2026-12-22.
/** "Give" on a feature that hands another character a die (Bardic Inspiration): the party, one tap gives. */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import CombatantPicture from '@/components/campaign/CombatantPicture';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { RowGroup, RowText } from '@/components/ui/Row';
import { Hourglass } from 'lucide-react';
import { cn } from '@/utils/cn';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import type { FeatureUses } from '@/utils/featureEntries';
import type { GiveRefusal } from '@/components/character/useFeaturePools';
import api from '@/services/api';
import { grantedDieText, isInspirationDie } from '@/utils/rules/fifthEdition';

export default function GiveDie({ campaignId, selfId, name, die, uses, icon, onGive, onClose }: {
  campaignId: string;
  selfId: string;
  /** The feature giving. */
  name: string;
  /** The die it gives now, and its uses. */
  die?: number;
  uses?: FeatureUses;
  icon: React.ComponentProps<typeof Modal>['icon'];
  /** Resolves with why it was not given, or null. */
  onGive: (toCharacterId: string) => Promise<GiveRefusal | null>;
  onClose: () => void;
}) {
  // The roster lists only sheets the reader may read, so a name here is one they see today.
  const roster = useQuery({ queryKey: ['campaign-roster', campaignId], queryFn: () => api.getCampaignCharacters(campaignId), refetchOnMount: 'always' });
  // Bardic Inspiration: ten minutes, and one die per creature.
  const inspiration = isInspirationDie({ featureName: name });
  const party = useMemo(() => (roster.data?.roster ?? []).filter((m) => m.role === 'PLAYER').flatMap((m) =>
    m.characters.filter((c) => c.gameSystem === 'FIFTH_EDITION' && c.id !== selfId)), [roster.data, selfId]);
  const [giving, setGiving] = useState(false);
  const [problem, setProblem] = useState<GiveRefusal | null>(null);
  // No answer from the server: the die may be given, so nobody can be tapped again before the uses are checked.
  const lost = !!problem?.lost;
  const give = async (id: string) => {
    setGiving(true);
    setProblem(null);
    const refused = await onGive(id);
    if (refused === null) { onClose(); return; }
    setProblem(refused);
    setGiving(false);
  };
  return (
    <Modal icon={icon} open onClose={onClose} closeDisabled={giving} size="md" title={`Give ${name}`}
      subtitle={die ? [
        `d${die}`,
        ...(inspiration ? [<><Hourglass aria-hidden="true" className={cn('mr-1 inline-block size-4.5', ICON_ON_CAPS_18)} />10 min</>] : []),
        ...(uses ? [`${uses.max - uses.used} of ${uses.max} uses left`] : []),
      ] : undefined}
      footer={<Button type="button" variant="soft" className="sm:grow!" onClick={onClose} disabled={giving}>{lost ? 'Close' : 'Cancel'}</Button>}>
      {problem && <p role="alert" className="mb-3 text-sm text-danger-ink">{problem.error}</p>}
      {roster.isLoading && <p className="text-sm text-ink-muted">Loading characters</p>}
      {roster.isError && <p role="alert" className="text-sm text-danger-ink">The characters could not be loaded.</p>}
      {roster.data && party.length === 0 && <p className="text-sm text-ink-muted">There is no other character in the party.</p>}
      {party.length > 0 && (
        // -mb-3 takes back the last row's 12 px of air, so the dialog's own spacing counts from its ink.
        <RowGroup as="div" className="-mb-3" title="Party" count={party.length}>
          {party.map((c) => {
            const held = inspiration ? c.inspirationDie : undefined;
            return (
              <div key={c.id} data-row-item="">
                <button type="button" disabled={giving || lost || !!held} onClick={() => void give(c.id)} className={cn('row row-lead row-fill w-full text-left hover:before:bg-moss-green/10 disabled:hover:before:bg-transparent', held && 'row-off')}>
                  <span className="row-ring">
                    <CombatantPicture entry={{ name: c.name, imageUrl: c.tokenImageUrl ?? '', type: 'player', disposition: null, characterId: c.id }} down={false} slot decorative />
                  </span>
                  <RowText title={c.name} line={held && (
                    <>Holds a {grantedDieText(held)} from {held.from}</>
                  )} />
                </button>
              </div>
            );
          })}
        </RowGroup>
      )}
    </Modal>
  );
}
