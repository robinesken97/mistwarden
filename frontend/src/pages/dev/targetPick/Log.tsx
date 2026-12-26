// Added for Mistwarden on 2026-12-18.
// ============================================
// The log of /dev/target-pick: the cast and the saves it asked for as the table's log draws them (components/campaign/log), fed as the live
// logs feed it: the event as the viewer is sent it and the event's rolls.
// ============================================

import LogStream from '@/components/campaign/log/LogStream';
import { logBlocks } from '@/components/campaign/log/logBlocks';
import type { CombatEvent } from '@/utils/rules/effects/combatEvent';
import { rollsOf, sentTo, type SpellKey, type TableFlags, type Viewer } from './data';

/** The cast and its saves, as `viewer` is sent it (with the campaign's switches). */
export function LogList({ event, spell, viewer = 'gm', flags }: { event: CombatEvent; spell: SpellKey; viewer?: Viewer; flags?: TableFlags }) {
  const isGm = viewer === 'gm';
  const sent = sentTo(event, viewer, flags);
  const blocks = logBlocks([{ kind: 'event', key: sent.id, event: sent, rolls: rollsOf(spell, event) }], { isGm, lookup: () => null, controls: () => isGm });
  return <LogStream blocks={blocks} />;
}
