// Added for Mistwarden on 2026-12-25.
/** One switch with its name and what it does; the hint describes the switch, and only a change is reported. */

import { useId } from 'react';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';

export default function Switch({ title, label = title, hint, checked, disabled, onChange }: { title: string; label?: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  const hintId = useId();
  return (
    <SettingsRow label={title} hint={hint} hintId={hint ? hintId : undefined}>
      <OnOff label={label} checked={checked} disabled={disabled} describedBy={hint ? hintId : undefined} onChange={(on) => { if (on !== checked) onChange(on); }} />
    </SettingsRow>
  );
}
