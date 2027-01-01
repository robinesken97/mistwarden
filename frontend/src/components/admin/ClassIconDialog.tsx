// Added for Mistwarden on 2026-12-11.
/** Change icon: a class's, species' or feat's symbol, one of its kind's drawings or Default. */

import { originWords } from '@/utils/originWords';
import { useState } from 'react';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { CLASS_ICON_KEYS, classSymbol } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';
import { FEAT_ICONS, originSymbol, SRD_SPECIES_NAMES } from '@/utils/optionIcons';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { Shapes } from 'lucide-react';

const CELL = 'flex h-[88px] flex-col items-center justify-center gap-2 rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
const KINDS = {
  class: { keys: CLASS_ICON_KEYS, auto: 'From name', lead: 'Default uses the icon for the class name, or the generic one.', src: (icon: string) => classSymbol({ name: '', icon }).src, save: (id: string, icon: string | null) => api.setClassIcon(id, icon) },
  species: { keys: SRD_SPECIES_NAMES, auto: 'From name', lead: `Default uses the icon for the ${originWords().one} name, or the generic one.`, src: (icon: string) => originSymbol('species', { name: '', icon }).src, save: (id: string, icon: string | null) => api.setOptionIcon('species', id, icon) },
  feat: { keys: FEAT_ICONS, auto: 'From text', lead: 'Default picks the icon from what the feat does.', src: (icon: string) => originSymbol('feat', { name: '', icon }).src, save: (id: string, icon: string | null) => api.setOptionIcon('feat', id, icon) },
};
const keyLabel = (key: string) => (key === 'armour' ? 'Armor' : key.replace(/(^|-)./g, (m) => m.toUpperCase()));

/** Rendered while open, keyed by the row, so each opening starts from its stored icon. */
export default function ClassIconDialog({ kind = 'class', row, onClose, onSaved }: { kind?: keyof typeof KINDS; row: { id: string; name: string; icon?: string | null }; onClose: () => void; onSaved: () => void }) {
  const { keys, auto, lead, src, save: store } = KINDS[kind];
  const [icon, setIcon] = useState<string | null>(row.icon && (keys as readonly string[]).includes(row.icon) ? row.icon : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cells: Array<string | null> = [null, ...keys];

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await store(row.id, icon);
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
      <ModalLead>{lead}</ModalLead>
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
                ? <span className="flex h-[26px] items-center text-base font-semibold text-ink">Default</span>
                : <img src={src(key)} alt="" className="size-[26px]" draggable={false} />}
              <span className="text-[13px] text-ink-muted">{key === null ? auto : keyLabel(key)}</span>
            </button>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </Modal>
  );
}
