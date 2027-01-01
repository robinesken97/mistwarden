// Added for Mistwarden on 2027-01-01.
/** The books that say different things of one name (utils/onePerName.ts), to choose between inside the opened entry; only for a name an administrator leaves to the players. */

import { Select } from '@/components/ui/Input';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { choosesVersion, rowVersions, type OnePerName } from '@/utils/onePerName';
import { useBookTitle } from '@/hooks/useBookTitle';

export default function VersionSelect<T extends { id: string; source: string; playersChoose?: boolean }>({ id, entry, value, onChange }: { id: string; entry: OnePerName<T> | undefined; value: string | undefined; onChange: (row: T) => void }) {
  const title = useBookTitle();
  if (!entry || !choosesVersion(entry)) return null;
  const rows = rowVersions<T>(entry);
  return (
    <EditorField label="Version" htmlFor={id}>
      <Select id={id} value={value ?? entry.id} onChange={(e) => onChange(rows.find((r) => r.id === e.target.value)!)} className={SELECT_BOX}>
        {rows.map((r) => <option key={r.id} value={r.id}>{title(r.source)}</option>)}
      </Select>
    </EditorField>
  );
}
