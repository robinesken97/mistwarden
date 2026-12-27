// Added for Mistwarden on 2026-12-25.
/** "Update features" in the sheet's menu: first what the library would change (a dry run of the server's), then "Update" makes it so. */

import { useEffect, useState } from 'react';
import { Feather, Package, PenLine, RefreshCw, TriangleAlert } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { ListGroup, type ListRow } from '@/components/common/ChangeList';
import { api, type FeatureSync } from '@/services/api';
import type { Character } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';

type Change = FeatureSync['changes'][number];

const PART: Record<Change['key'], string> = {
  uses: 'Uses', pool: 'Points', grant: 'Die to give', reroll: 'Reroll', rider: 'Extra damage', die: 'Its die', cost: 'Cost', effects: 'Effects', listSpells: 'Spells', note: 'What is done by hand', origin: 'Where it comes from',
};
const REASON: Record<FeatureSync['unmapped'][number]['reason'], string> = {
  none: 'Not in the library', ambiguous: 'Several in the library', repeated: 'Twice on the sheet',
};

/** "Uses 1 to 2" where both are counts, else what is new, removed or changed. */
function changeWords({ key, before, after }: Change): string {
  // Uses the mapping counts from a level not reached (rules/effects/resync.ts), or no longer counts at all.
  if (after === 'later') return 'Uses begin at a later level';
  if (before === 'later') return 'Uses unlimited';
  const max = (value: unknown) => (value as { max?: unknown } | null | undefined)?.max;
  const [from, to] = [max(before), max(after)];
  if (typeof from === 'number' && typeof to === 'number' && from !== to) return `${PART[key]} ${from} to ${to}`;
  const none = (value: unknown) => value === undefined || value === null;
  return `${PART[key]} ${none(before) ? 'added' : none(after) ? 'removed' : 'changed'}`;
}

const conflictName = ({ kind, key }: FeatureSync['otherConflicts'][number]) => (kind === 'initiative' ? 'Initiative'
  : kind === 'save' ? `${(ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.findIndex((name) => name === key)] ?? key).toUpperCase()} save`
    : FIFTH_EDITION_SKILLS.find((s) => s.key === key)?.label ?? key);

function rowsOf({ changes, unmapped, otherConflicts }: FeatureSync): Record<'changes' | 'unmapped' | 'conflicts', ListRow[]> {
  // An item's place in the inventory is another list's than a feature's.
  const placeOf = (change: Change) => `${change.item ? 'item' : 'change'}-${change.index}`;
  const byPlace = new Map<string, Change[]>();
  for (const change of changes) byPlace.set(placeOf(change), [...(byPlace.get(placeOf(change)) ?? []), change]);
  return {
    changes: [...byPlace].map(([id, list]) => ({ id, symbol: list[0].item ? <Package aria-hidden="true" /> : <Feather aria-hidden="true" />, title: list[0].feature, parts: list.map(changeWords) })),
    unmapped: unmapped.map((u) => ({ id: `unmapped-${u.index}`, symbol: <PenLine aria-hidden="true" />, title: u.feature, parts: [REASON[u.reason]] })),
    conflicts: otherConflicts.map((c) => ({
      id: `${c.kind}-${c.key}`, symbol: <TriangleAlert aria-hidden="true" />, title: conflictName(c), parts: [`Other ${c.other < 0 ? c.other : `+${c.other}`} beside ${c.effects.join(', ')}`],
    })),
  };
}

export default function FeatureSyncWindow({ characterId, onChanged, onClose }: { characterId: string; onChanged: (character: Character) => void; onClose: () => void }) {
  const [found, setFound] = useState<FeatureSync | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    api.syncFeatures(characterId, true).then(
      (answer) => { if (!gone) setFound(answer); },
      (error: unknown) => { if (!gone) setProblem(apiErrorMessage(error) || 'The features could not be checked.'); },
    );
    return () => { gone = true; };
  }, [characterId]);
  const rows = found && rowsOf(found);
  const changes = found?.changes.length ?? 0;
  const update = async () => {
    if (!changes) { onClose(); return; }
    setBusy(true);
    setProblem(null);
    try {
      const { character } = await api.syncFeatures(characterId, false);
      if (character) onChanged(character);
      onClose();
    } catch (error) {
      setProblem(apiErrorMessage(error) || 'The features could not be updated.');
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog isOpen list title="Update features" icon={RefreshCw} variant="info" confirmLabel={found && !changes ? 'Done' : 'Update'} isLoading={busy || (!found && !problem)} problem={problem}
      message={!found ? (problem ? 'Nothing was changed.' : 'Checking the features.') : changes ? 'This brings the features to what the library says now. What you typed by hand and what is spent stay.' : 'The features are up to date.'}
      onCancel={onClose} onConfirm={() => void update()}>
      {rows && (
        <>
          <ListGroup name="Changes" rows={rows.changes} />
          <ListGroup name="Stay as they are" rows={rows.unmapped} />
          <ListGroup name="Check by hand" note="A number typed as Other may already hold what is counted beside it." rows={rows.conflicts} />
        </>
      )}
    </ConfirmDialog>
  );
}
