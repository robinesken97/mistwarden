// A choice in a list of rows (ui/Row): a real radio over the whole row, hidden, so a click anywhere, the arrows and a
// screen reader work as on any radio group; the check stands in the trailing button slot's column (as ItemEditor's Material).
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Row } from '@/components/ui/Row';

interface RadioRowProps {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  /** What a screen reader calls the choice. */
  label: string;
  title: ReactNode;
  line?: ReactNode;
  lead?: ReactNode;
  /** Before the check, in the row's trailing slots. */
  trailing?: ReactNode;
  disabled?: boolean;
}

export default function RadioRow({ name, value, checked, onChange, label, title, line, lead, trailing, disabled }: RadioRowProps) {
  return (
    <Row
      lead={lead}
      title={title}
      line={line}
      className="relative has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand"
      trailing={<>{trailing}<span className="row-slot" aria-hidden="true">{checked && <Check className="size-5 text-brand-ink" />}</span></>}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} disabled={disabled} aria-label={label}
        className="absolute inset-0 m-0 size-full cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed" />
    </Row>
  );
}
