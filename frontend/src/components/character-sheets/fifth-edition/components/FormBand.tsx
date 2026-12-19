// Added for Mistwarden on 2026-12-18.
// ============================================
// FormBand: the band at the top of a 5E sheet while the character is in a
// form (Wild Shape, Polymorph): one effect row, the form's name over what
// started it and the time left, "Revert" in the row's action slot. The same
// EffectRow as Active Effects, so its slot stands where theirs do.
// ============================================

import { PawPrint } from 'lucide-react';
import EffectRow from '@/components/ui/EffectRow';
import { spellSymbol } from '@/utils/libraryRowContent';
import type { FifthEditionForm } from '@/types/game-systems/fifthEdition';
import { SHEET_ROWS } from '../sheetStyle';
import type { SheetForm } from '../sheetForm';

const RING = spellSymbol(null).ring;

export function FormBand({ form, view }: { form: FifthEditionForm; view: SheetForm }) {
  return (
    <section aria-label="Form" data-form-band className="@container rounded-xl border border-(--sheet-accent)/25 bg-(--sheet-accent-bg) px-3 py-3">
      <ul className={SHEET_ROWS}>
        <EffectRow
          icon={<PawPrint className="size-5" aria-hidden="true" />} ring={RING} name={form.name}
          parts={[form.source.name, view.timeLeft, form.permanent ? 'Permanent' : undefined].filter((p): p is string => !!p)}
          actions={[view.onRevert ? { label: 'Revert', onClick: view.onRevert, ariaLabel: `Revert from ${form.name}` } : null]} slotWidth={80}
        />
      </ul>
    </section>
  );
}
