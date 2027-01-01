// Added for Mistwarden on 2027-01-01.
/** Under the editor's CR: what follows from it, and the figures typical for it (utils/crTables.ts). */

import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import type { NpcStatBlock } from '@/types';
import { passivePerceptionOf, typicalFor } from '@/utils/crTables';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { getProficiencyBonus } from './statBlockProficiency';

export default function CrFacts({ statBlock, onChange }: { statBlock: NpcStatBlock; onChange: (next: NpcStatBlock) => void }) {
  const typical = typicalFor(statBlock.challengeRating);
  return (
    <div>
      <Hint>{`Proficiency ${formatModifier(getProficiencyBonus(statBlock))}, passive Perception ${passivePerceptionOf(statBlock)}.`}</Hint>
      {typical && (
        <>
          <Hint>{`Typical for CR ${statBlock.challengeRating}: AC ${typical.ac}, ${typical.hp} hit points, ${formatModifier(typical.toHit)} to hit, ${typical.damage} damage a round, save DC ${typical.saveDc}.`}</Hint>
          <Button type="button" variant="soft" size="sm" className="mt-1" onClick={() => onChange({ ...statBlock, ac: typical.ac, hpMax: typical.hp })}>Use typical AC and hit points</Button>
        </>
      )}
    </div>
  );
}
