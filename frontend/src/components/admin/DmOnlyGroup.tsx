// Added for Mistwarden on 2027-01-01.
/**
 * Administration › Library › DM only: what of the server's library is kept from players. A switch for each book, which
 * covers what is imported into it later, then the single entries: those that differ from their book, or what a search
 * finds.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff } from 'lucide-react';
import api from '@/services/api';
import { useToast } from '@/contexts/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { apiErrorMessage } from '@/utils/errors';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { RingSymbol } from '@/components/common/ChangeList';
import { SearchBox } from '@/components/ui/SearchBox';
import type { AdminLibraryEntry } from '@/types/dmOnly';
import type { LibrarySource } from '@/types/librarySources';
import { facts, LoadError } from './adminShared';
import { countOf, KIND_ICONS, sourceName, tagLabel } from './adminLibrary';

const ENTRIES = 'admin-library-entries';
const capital = (word: string) => word.replace(/^./, (c) => c.toUpperCase());

/** `onChanged`: every list of the library reads again. `everyoneCreates`: whether the server lets everyone create a campaign. */
export default function DmOnlyGroup({ sources, everyoneCreates, onChanged }: { sources: LibrarySource[]; everyoneCreates: boolean; onChanged: () => void }) {
  const { showToast } = useToast();
  const client = useQueryClient();
  const [typed, setTyped] = useState('');
  const search = useDebounce(typed.trim(), 300);
  const [saving, setSaving] = useState<string | null>(null);
  const entries = useQuery({ queryKey: [ENTRIES, search], queryFn: () => api.listAdminLibraryEntries(search), placeholderData: (was) => was });

  const save = async (key: string, write: () => Promise<unknown>, done: string) => {
    setSaving(key);
    try {
      await write();
      showToast(done, 'success');
      await client.invalidateQueries({ queryKey: [ENTRIES] });
      onChanged();
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'The change could not be saved.', 'error');
    } finally {
      setSaving(null);
    }
  };
  const said = (name: string, dmOnly: boolean) => (dmOnly ? `${name} is DM only now.` : `Players may see ${name} now.`);
  const setBook = (s: LibrarySource, dmOnly: boolean) => void save(s.tag, () => api.updateAdminLibrarySource(s.tag, { dmOnly }), said(sourceName(s), dmOnly));
  const setEntry = (e: AdminLibraryEntry, dmOnly: boolean) => void save(e.id, () => api.setLibraryEntryDmOnly(e.kind, e.id, dmOnly), said(e.name, dmOnly));
  const found = entries.data?.entries ?? [];

  return (
    <RowGroup title="DM only" icon={EyeOff} headAs="h2" note="Players do not see these in any list. The DM of a campaign sees them there and can show an entry to the players. A book's switch also covers what is imported into it later.">
      {everyoneCreates && <p className="pb-3 text-sm text-ink-muted">Anyone who creates a campaign is its DM and sees these entries.</p>}
      {sources.map((s) => (
        <Row
          key={s.tag}
          title={sourceName(s)}
          line={s.dmOnly ? 'DM only' : 'Players may see it'}
          trailing={<OnOff label={`${sourceName(s)}: DM only`} checked={!!s.dmOnly} disabled={saving !== null} onChange={(on) => setBook(s, on)} />}
        />
      ))}
      <RowGroup as="div" headAs="h3" title="Single entries" count={search ? undefined : found.length || undefined} note={search ? undefined : 'Entries with a setting of their own. Search for any other entry by its name.'}>
        <div className="pb-2"><SearchBox aria-label="Search entries" placeholder="Search entries" value={typed} onChange={setTyped} /></div>
        {entries.isError && <LoadError message={apiErrorMessage(entries.error) ?? 'The entries could not be loaded.'} onRetry={() => void entries.refetch()} />}
        {entries.isSuccess && found.length === 0 && <Row title={search ? 'No entry has this name.' : 'Every entry follows its book.'} />}
        {found.map((e) => {
          const Icon = KIND_ICONS[e.kind];
          return (
            <Row
              key={e.id}
              lead={<RingSymbol><Icon aria-hidden="true" /></RingSymbol>}
              title={e.name}
              line={facts(capital(countOf(e.kind, 1).slice(2)), e.className, tagLabel(e.source), e.dmOnly ? 'DM only' : 'Players may see it')}
              trailing={<OnOff label={`${e.name}: DM only`} checked={e.dmOnly} disabled={saving !== null} onChange={(on) => setEntry(e, on)} />}
            />
          );
        })}
        {entries.data?.more && <p className="pt-2 text-sm text-ink-muted">Only the first {found.length} are listed. Type more of the name.</p>}
      </RowGroup>
    </RowGroup>
  );
}
