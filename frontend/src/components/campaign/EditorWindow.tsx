// Added for Mistwarden on 2026-12-25.
// ============================================
// EditorWindow: the one frame of the Library's editors (sketch bibliothek 9-editors): a 384 px window,
// groups under lined heads, label 14/600, 12 to the box, 24 to the next label, Cancel beside the verb.
// A form that was typed in asks before it is thrown away. One opened from another's form (an item's effect) is inside it for
// React, so a submit stays with its own form.
// ============================================

import { useId, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Button, Modal } from '@/components/ui';
import { Block, BlockHeader, BlockStack, Hint } from '@/components/ui/Block';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { SCROLL_TO_EDGE } from '@/components/ui/Modal';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';

export function EditorWindow({ icon, title, subtitle, verb, values, canSubmit, error, busy, onSubmit, onClose, children }: {
  icon: LucideIcon;
  title: string;
  /** What the window is about: the edited thing, or the campaign a new one goes to. */
  subtitle?: string;
  /** The submit button's word. */
  verb: string;
  /** Everything the form holds: closing asks first once it differs from what the window opened with. */
  values: unknown;
  canSubmit: boolean;
  /** Why the last save was refused: stays in sight above the footer. */
  error?: string | null;
  busy: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const formId = useId();
  const [opened] = useState(() => JSON.stringify(values));
  const [asking, setAsking] = useState(false);
  const { ref: bodyRef, more } = useScrollMore<HTMLFormElement>(undefined, 'y', 12);
  const close = () => (JSON.stringify(values) === opened ? onClose() : setAsking(true));

  return (
    <>
      <Modal
        icon={icon}
        open
        onClose={close}
        closeDisabled={busy}
        title={title}
        subtitle={subtitle}
        fitContent
        phoneSheet
        panelClassName="p-u16 border-float-edge bg-surface sm:max-w-[24rem] max-h-[calc(100dvh-2rem)]!"
        footer={<>
          {/* Two equal buttons at every width. */}
          <Button type="button" variant="soft" className="sm:grow! sm:basis-0!" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="soft-accent" className="sm:grow! sm:basis-0!" form={formId} loading={busy} disabled={!canSubmit}>{verb}</Button>
        </>}
      >
        <form ref={bodyRef} id={formId} noValidate onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); onSubmit(); }} className={
          // The 4 px at the foot keep a last note's descenders in sight: its box ends at the baseline.
          cn('fields-mid -mb-1 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1', SCROLL_TO_EDGE,
          // A first group head brings the whole 28 px under the window's line.
          'has-[>*>.group-head:first-child]:-mt-u16', scrollFade(more, { axis: 'y' }))}>
          <BlockStack>{children}</BlockStack>
        </form>
        {/* Outside the scroll area, so the fade never dims it. */}
        {error && <p role="alert" className="shrink-0 pt-3 text-sm leading-5 text-danger-ink">{error}</p>}
      </Modal>
      <ConfirmDialog
        isOpen={asking}
        title="Discard changes?"
        message="What you typed is not saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        variant="warning"
        onConfirm={onClose}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

/** A group head in an editor: 28 above it and 16 under it inside the 24 px column. */
export function EditorHead({ children }: { children: ReactNode }) {
  return <BlockHeader tone="sub" className="[--sub-above:1.5rem] [--sub-has:1.5rem]">{children}</BlockHeader>;
}

/** A label over its control, with an optional note under it. `icon`: the symbol of the game element the field holds, 14 px before the label. */
export function EditorField({ label, icon, htmlFor, hint, hintId, children }: { label: ReactNode; icon?: ReactNode; htmlFor?: string; hint?: ReactNode; hintId?: string; children: ReactNode }) {
  return (
    <Block className="min-w-0">
      <FieldLabel htmlFor={htmlFor} as={htmlFor ? 'label' : 'div'} icon={icon}>{label}</FieldLabel>
      {children}
      {hint && <Hint id={hintId}>{hint}</Hint>}
    </Block>
  );
}

/** An on/off setting: name and note, the switch at the right. */
export function EditorSwitch({ label, hint, checked, onChange, disabled }: {
  label: string; hint: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean;
}) {
  const hintId = useId();
  return (
    <SettingsRow bare label={label} hint={hint} hintId={hintId} className="gap-3! [&_.row-title]:text-sm">
      <OnOff label={label} checked={checked} onChange={onChange} disabled={disabled} describedBy={hintId} />
    </SettingsRow>
  );
}
