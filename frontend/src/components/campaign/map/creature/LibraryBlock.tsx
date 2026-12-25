// Added for Mistwarden on 2026-12-25.
// A library creature's opened block: the creature head's own parts and both tabs' contents under each other, with
// nothing to roll or spend, since no token stands behind it.

import { Zap } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import HeadHitPoints from '@/components/sheet-head/HeadHitPoints';
import HeadFacts from '@/components/sheet-head/HeadFacts';
import HeadAbilities from '@/components/sheet-head/HeadAbilities';
import { abilityModifier, formatModifier } from '@/utils/rules/fifthEdition';
import { rolledRows } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import BlockTab from './BlockTab';
import InfoTab from './InfoTab';
import { ABILITY_KEYS, acAndSpeedFacts } from './CreatureSheet';
import { ABILITY_OF, initiativeBonus } from './model';

export default function LibraryBlock({ statBlock }: { statBlock: NpcStatBlock }) {
  const scores = statBlock.abilities;
  const facts = [...acAndSpeedFacts(statBlock)];
  facts.push({ id: 'init', figure: formatModifier(initiativeBonus(statBlock)), word: facts.length > 2 ? 'Init.' : 'Initiative', icon: <Zap className="size-3.5" aria-hidden="true" /> });
  return (
    <div>
      {statBlock.hpMax != null && <HeadHitPoints current={statBlock.hpMax} max={statBlock.hpMax} />}
      <HeadFacts facts={facts} />
      {scores && (
        <HeadAbilities
          creature
          abilities={ABILITY_KEYS.map((key) => ({ ability: ABILITY_OF[key], modifier: formatModifier(abilityModifier(scores[key] ?? 10)), score: scores[key] ?? 10 }))}
          saves={rolledRows(statBlock, 'saves').map((row) => ({ ability: ABILITY_OF[row.ability!], bonus: formatModifier(row.bonus), proficient: row.level !== 'none' }))}
        />
      )}
      <BlockTab statBlock={statBlock} />
      <InfoTab statBlock={statBlock} />
    </div>
  );
}
