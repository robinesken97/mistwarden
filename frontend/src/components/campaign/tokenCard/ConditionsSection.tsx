// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's conditions (approved token mock, cards 7 and 8): a header
// with the count, then one effect row per condition the token carries, its
// symbol in a ring of its kind's colour, its name as the token carries it,
// and the condition's few words (constants/conditionTexts.ts) as its line 2.
// One the GM keeps from the players carries a Hidden chip; a player is never
// sent it (utils/tokenMask.ts). Under Charmed and Frightened the DM's open
// card has From, who did it (ConditionSource.tsx). In the creature's block
// (`stands`) a Prone creature in the fight stands up from its row; the card
// has that in its movement block.
// ============================================

import { conditionKey } from '@/utils/conditions';
import { conditionState } from '@/utils/tokenStates';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';
import { Block, BlockHeader } from '@/components/ui/Block';
import EffectRow from '@/components/ui/EffectRow';
import { useTableChrome } from '@/stores/tableChromeStore';
import StatusPill from '@/components/ui/StatusPill';
import { KIND_RING } from '@/utils/spellKinds';
import { StateDisc } from './stateTone';
import ConditionSource, { sourcedCondition } from './ConditionSource';
import { useStandUp } from './moveModes';
import type { TokenCardSlotProps } from './slotProps';

/** A condition's few words, by its name in any spelling ("poisoned", "Exhaustion"). */
const SUMMARIES = new Map(Object.entries(CONDITION_TEXTS).map(([name, { summary }]) => [conditionKey(name), summary]));
SUMMARIES.set('exhaustion', CONDITION_TEXTS.Exhausted.summary);

export default function ConditionsSection({ token, gmView, interactive, stands }: TokenCardSlotProps & { stands?: boolean }) {
  const standUp = useStandUp(token.id);
  const previewing = useTableChrome((s) => s.playerPreview);
  const hidden = new Set((token.hiddenConditions ?? []).map(conditionKey));
  // A player is never sent a hidden one; the DM's player preview still holds them.
  const conditions = (token.conditions ?? []).filter((c) => c.trim() !== '' && (!previewing || !hidden.has(conditionKey(c))));
  if (conditions.length === 0) return null;
  return (
    <Block>
      <BlockHeader tone="sub" as="div" count={conditions.length}>Conditions</BlockHeader>
      <ul aria-label="Conditions">
        {conditions.map((condition) => {
          const state = conditionState(condition, hidden.has(conditionKey(condition)));
          const ring = state.ring;
          const summary = SUMMARIES.get(conditionKey(condition));
          const sourced = gmView && interactive ? sourcedCondition(conditionKey(condition)) : null;
          const pill = state.dmOnly && <StatusPill size="md" tone="warn">Hidden</StatusPill>;
          const up = stands && interactive && conditionKey(condition) === 'prone' ? standUp : null;
          const stand = up && (up.refused ?? up.refusal ?? (up.cost && `${up.cost} to stand up`));
          return (
            <EffectRow
              // With the token: a refusal said of one creature does not stay for the next.
              key={`${token.id}:${condition}`}
              icon={<StateDisc icon={state.icon} kind={ring} />}
              ring={KIND_RING[ring]}
              bare
              name={condition}
              parts={[summary, stand].filter(Boolean)}
              actions={up ? [{ label: 'Stand up', ariaLabel: 'Stand up', onClick: up.stand, disabled: up.pending, reason: up.refusal ?? undefined }] : undefined}
              slotWidth={96}
              chips={sourced ? <ConditionSource token={token} condition={sourced} before={pill} /> : pill || undefined}
            />
          );
        })}
      </ul>
    </Block>
  );
}
