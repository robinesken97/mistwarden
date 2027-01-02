// Added for Mistwarden on 2027-01-02.
/**
 * The library a change of class, species or background is worked out from (utils/originChange.ts): the lists as the campaign
 * shows them, what the sheet has of DM only entries, and the classes in question whole. One object as long as nothing in it
 * changes, for the plan keeps what it worked out by it.
 */
import { useMemo } from 'react';
import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { useHeldEntriesRead, withHeld, withHeldOptions } from '@/hooks/useHeldEntries';
import api from '@/services/api';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { ClassDetail } from '@/types/classes';
import { withClassFields } from '@/utils/characterBuilder';
import { heldSubclassRow } from '@/utils/levelUp';
import { rowVersions, sameName } from '@/utils/onePerName';
import type { ChangeLibrary } from '@/utils/originChange';

const whole = (results: Array<UseQueryResult<ClassDetail>>) => ({ rows: results.map((r) => r.data), loading: results.some((r) => r.isLoading), error: results.find((r) => r.error)?.error ?? null });

export function useChangeLibrary(sheet: FifthEditionCharacterData, campaignId: string | null, edition: string | undefined, pickedClass: string | undefined) {
  const key = campaignId ?? 'instance';
  const classes = useQuery({ queryKey: ['campaign-classes', key], queryFn: () => api.listCampaignClasses(campaignId) });
  const options = useQuery({ queryKey: ['character-options', key], queryFn: () => api.listCampaignCharacterOptions(campaignId) });
  const spells = useCampaignSpellsQuery(campaignId, true);
  const items = useCampaignItemsQuery(campaignId, true);
  // Mappings that cannot be read hold nothing up: the SRD table then counts alone.
  const mappings = useFeatureMappingsQuery();
  // Whether the change can be undone hangs on it too: without it a DM only background would pass for one anybody can give back.
  const heldRead = useHeldEntriesRead();
  const held = heldRead.data;
  const classRows = useMemo(() => withHeld(classes.data?.classes ?? [], held?.classes), [classes.data, held]);
  const ids = useMemo(() => {
    const names = sheet.classes?.length ? sheet.classes.map((c) => c.name) : [sheet.class ?? ''];
    const own = names.flatMap((name) => classRows.find((c) => sameName(c.name, name))?.id ?? []);
    return [...new Set([...own, ...(pickedClass ? [pickedClass] : [])])];
  }, [sheet.classes, sheet.class, classRows, pickedClass]);
  const details = useQueries({ queries: ids.map((id) => ({ queryKey: ['campaign-class', key, id], queryFn: () => api.getCampaignClass(campaignId, id) })), combine: whole });

  const library = useMemo<ChangeLibrary>(() => {
    const read = details.rows.flatMap((d) => (d ? [withClassFields(d)] : []));
    const all = withHeldOptions(options.data, held);
    return {
      species: all?.species ?? [], backgrounds: all?.backgrounds ?? [], feats: all?.feats, mappings: mappings.data, spells: spells.data, items: items.data, edition,
      classes: classRows.map((c) => read.find((d) => d.id === c.id) ?? c),
      subclasses: [
        ...read.flatMap((d) => d.subclasses.flatMap((s) => {
          const mine = sheet.classes?.find((c) => sameName(c.name, d.name) && !!c.subclass && sameName(c.subclass, s.name));
          // The sheet's own version stands before the one the list shows first.
          const version = mine && heldSubclassRow([...rowVersions(s), ...(d.sameNamed ?? []).filter((r) => sameName(r.name, s.name))], sheet, s.name, mine.level);
          return version ? [version, s] : [s];
        })),
        ...withHeld(classes.data?.subclasses ?? [], held?.subclasses),
      ],
    };
  }, [details.rows, options.data, held, mappings.data, spells.data, items.data, edition, classRows, classes.data, sheet]);

  const failed = [classes, options, spells, items, heldRead].find((q) => q.isError)?.error ?? details.error;
  return {
    library, failed, held,
    loading: classes.isLoading || options.isLoading || spells.isLoading || items.isLoading || mappings.isLoading || heldRead.isLoading,
    /** The class just picked is still on its way: what it gives is not known yet. */
    reading: details.loading,
    /** What a person is offered: without what the DM keeps back. */
    offered: { classes: classes.data?.classes ?? [], subclasses: classes.data?.subclasses ?? [], species: options.data?.species ?? [], backgrounds: options.data?.backgrounds ?? [] },
    details: details.rows,
  };
}
