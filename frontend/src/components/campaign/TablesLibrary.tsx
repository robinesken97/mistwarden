// Added for Mistwarden on 2027-01-01.
/**
 * Library › Tables: the campaign's random tables and the library's, for the DM alone (RollTables.tsx), a tab of its own beside the
 * Options they were a category of. It asks the server for nothing while it is closed, nor for anyone but the DM.
 */

import { useState } from 'react';
import { Dices } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import { FILTER_SCOPES, spellScope } from '@/utils/spells';
import { SourceFilter, useLibrarySources } from './LibraryRow';
import { LibraryFilterRow, LibrarySearch } from './LibraryControls';
import { LibraryScroll } from './LibraryScroll';
import { useRollTables } from './RollTables';
import { LIST_SCROLL } from './panelList';

// shortcut: the first 200 matches are drawn, as in the other tabs.
const SHOWN_MAX = 200;

export default function TablesLibrary({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <SlideOver open={isOpen} onClose={onClose} side="left" backdropClassName="bg-black/40" className="max-w-md bg-paper-white shadow-2xl flex flex-col">
      <TablesLibraryContent />
    </SlideOver>
  );
}

function TablesLibraryContent() {
  const { campaign, userRole } = useCampaign();
  const campaignId = campaign?.id ?? null;
  const { titles } = useLibrarySources(campaignId);
  const [search, setSearch] = useState('');
  const [picks, setPicks] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const isGM = userRole === 'GM';
  const tables = useRollTables({ campaignId: campaignId ?? '', enabled: !!campaignId && isGM, gives: campaign?.gameSystem === 'FIFTH_EDITION', search, picks, titles, openId, onOpen: setOpenId, max: SHOWN_MAX });
  if (!isGM) return null;
  const scopes = FILTER_SCOPES.filter((k) => tables.sources.some((from) => spellScope(from) === k));
  return (
    <>
      <SlideOverHeader icon={Dices} title="Tables" />
      {tables.status}
      <LibraryScroll className={LIST_SCROLL} head={(
        <LibrarySearch
          noun="tables"
          value={search}
          onChange={setSearch}
          imports={tables.imports}
          filters={tables.sources.length > 0 ? (
            <LibraryFilterRow>
              <SourceFilter campaignId={campaignId} scopes={scopes} sources={tables.sources.map((from) => from.source)} picks={picks} onPicks={setPicks} />
            </LibraryFilterRow>
          ) : undefined}
        >{tables.input}</LibrarySearch>
      )}>
        {tables.list}
      </LibraryScroll>
      {tables.windows}
    </>
  );
}
