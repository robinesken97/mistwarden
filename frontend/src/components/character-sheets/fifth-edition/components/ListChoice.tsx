// Mistwarden, 2026-12-25.
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Select } from '@/components/ui/Input';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The class list a spell lesson is picked from: segments for up to five, a select beyond. */
export default function ListChoice({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (list: string) => void }) {
  if (options.length <= 5) return <ChoiceSegments label={label} value={value} options={options.map((o) => [o, capital(o)] as const)} onChange={onChange} />;
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="min-h-11">
      {options.map((o) => <option key={o} value={o}>{capital(o)}</option>)}
    </Select>
  );
}
