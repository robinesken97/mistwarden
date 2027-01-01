// Added for Mistwarden on 2027-01-01.
/** Which book an opened entry's words are from. The books that say different things of one name (utils/onePerName.ts), to choose between inside the opened entry; only for a name an administrator leaves to the players, or for the DM where one of them is DM only. */

import { Select } from '@/components/ui/Input';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { choosesVersion, rowVersions, type OnePerName } from '@/utils/onePerName';
import { useBookTitle } from '@/hooks/useBookTitle';

export default function VersionSelect<T extends { id: string; source: string; playersChoose?: boolean; dmOnly?: boolean | null; shownToPlayers?: boolean }>({ id, entry, value, onChange }: { id: string; entry: OnePerName<T> | undefined; value: string | undefined; onChange: (row: T) => void }) {
  const title = useBookTitle();
  if (!entry || !choosesVersion(entry)) return null;
  const rows = rowVersions<T>(entry);
  return (
    <EditorField label="Version" htmlFor={id} hint="Books differ here. Pick the one your table uses.">
      <Select id={id} value={value ?? entry.id} onChange={(e) => onChange(rows.find((r) => r.id === e.target.value)!)} className={SELECT_BOX}>
        {rows.map((r) => <option key={r.id} value={r.id}>{title(r.source)}{r.dmOnly && !r.shownToPlayers ? ' (DM only)' : ''}</option>)}
      </Select>
    </EditorField>
  );
}

/** The opened entry's last line: the book its words are from, and the one its subspecies or subclass is from where that is another. */
export function SourceLine({ sources }: { sources: (string | undefined)[] }) {
  const title = useBookTitle();
  const books = [...new Set(sources.filter((s): s is string => !!s))];
  return books.length > 0 && <p className="text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]"><b className="font-bold text-ink">Source:</b> {books.map(title).join(', ')}</p>;
}
