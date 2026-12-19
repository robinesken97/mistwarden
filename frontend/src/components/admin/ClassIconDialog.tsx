// Added for Mistwarden on 2026-12-11.
/** Change icon: a class's symbol, one of the fourteen or Auto (its name's own, else the generic one). */

import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { CLASS_ICON_KEYS, classSymbol } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import type { ClassListRow } from '@/types/classes';
import { Shapes } from 'lucide-react';

const CELL = 'flex h-[88px] flex-col items-center justify-center gap-2 rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
const known = (icon: string | null | undefined) => (icon && (CLASS_ICON_KEYS as readonly string[]).includes(icon) ? icon : null);

/** Rendered while open, keyed by the class, so each opening starts from its stored icon. */
export default function ClassIconDialog({ row, onClose, onSaved }: { row: ClassListRow; onClose: () => void; onSaved: () => void }) {
  const [icon, setIcon] = useState<string | null>(known(row.icon));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cells: Array<string | null> = [null, ...CLASS_ICON_KEYS];

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.setClassIcon(row.id, icon);
      onSaved();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The icon could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      icon={Shapes}
      open
      onClose={onClose}
      title={`Icon for ${row.name}`}
      size="lg"
      closeDisabled={saving}
      phoneSheet
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving}>Save</Button>
        </>
      }
    >
      <p className="-mt-2 mb-4 text-sm text-ink-muted">Auto uses the icon for the class name, or the generic one.</p>
      <div role="radiogroup" aria-label="Icon" className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
        {cells.map((key) => {
          const on = key === icon;
          return (
            <button
              key={key ?? 'auto'}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setIcon(key)}
              className={cn(CELL, on ? 'border-2 border-brand bg-brand/15' : 'border-ink/15 bg-surface-light hover:bg-brand/10')}
            >
              {key === null
                ? <span className="flex h-[26px] items-center text-base font-semibold text-ink">Auto</span>
                : <img src={classSymbol({ name: '', icon: key }).src} alt="" className="size-[26px]" draggable={false} />}
              <span className="text-[13px] text-ink-muted">{key === null ? 'From name' : key.charAt(0).toUpperCase() + key.slice(1)}</span>
            </button>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </Modal>
  );
}
