// Added for Mistwarden on 2027-01-01.
/**
 * Show and Hide of a DM only entry in a campaign's Library, as Items has them (ItemLibrary.tsx): the DM shows one of the
 * server's entries to the players of this campaign, or hides it again. An entry players may see anyway has neither.
 */

import { Eye, EyeOff } from 'lucide-react';
import { useContext } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import api from '@/services/api';
import type { MenuItem } from '@/components/ui/menu';
import { queryKeys } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';
import type { DmOnlyMark, ShownEntryKind } from '@/types/dmOnly';

/** Every list an entry may stand in, by key prefix. */
const LISTS = ['campaign-spells', 'campaign-spell', 'campaign-classes', 'campaign-class', 'character-options'];

type Entry = DmOnlyMark & { id: string; name: string };

export function useShownEntry(campaignId: string | null) {
  // None where a tab is drawn on its own: it then keeps its list itself.
  const client = useContext(QueryClientContext);
  /** Writes the change; what to say of it. */
  const toggle = async (kind: ShownEntryKind, entry: Entry): Promise<string> => {
    const shown = !entry.shownToPlayers;
    await api.setShownEntry(campaignId!, kind, entry.id, shown);
    if (kind === 'spells' && client) {
      // One mark of one row is another: shown at once, where reading all spells again would keep it waiting. A read on its way
      // may be older than the change, so it is asked for again; whoever opens the list next reads it anew.
      const queryKey = queryKeys.campaignSpells(campaignId);
      const reading = client.isFetching({ queryKey, exact: true }) > 0;
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<SpellSummary[]>(queryKey, (list) => list?.map((s) => (s.id === entry.id ? { ...s, shownToPlayers: shown } : s)));
      await client.invalidateQueries({ queryKey, exact: true, refetchType: reading ? 'active' : 'none' });
      await client.invalidateQueries({ queryKey: ['campaign-spell', campaignId] });
    } else if (kind !== 'creatures') {
      // The creatures' own list is the tab's (CreatureLibrary), and stands in none of these.
      await Promise.all(LISTS.map((key) => client?.invalidateQueries({ queryKey: [key, campaignId] })));
    }
    return shown ? `Players can see ${entry.name}.` : `${entry.name} is hidden from players.`;
  };
  return { toggle };
}

/** The menu's Show or Hide for a DM only entry; none for any other. */
export const shownCommand = (entry: DmOnlyMark, run: () => void, disabled = false): MenuItem[] => (entry.dmOnly
  ? [{ kind: 'command', id: 'shown', label: entry.shownToPlayers ? 'Hide from players' : 'Show to players', icon: entry.shownToPlayers ? EyeOff : Eye, disabled, run }]
  : []);
