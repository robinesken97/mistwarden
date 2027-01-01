/**
 * End Session Modal
 * Session State Management
 *
 * Confirmation modal for ending a session.
 * Allows GM to choose whether to keep a copy of the map's state and write a recap.
 * The session and how long it ran stand under the title
 * (nacht/skizzen/leiste-neu/3a, 2026-12-23).
 */

import { useState } from 'react';
import { Hourglass, Square } from 'lucide-react';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import { cn } from '@/utils/cn';
import { Block, BlockStack, Button, Hint, Modal, Textarea } from '@/components/ui';
import { ModalLead } from '@/components/ui/Modal';
import { formatDuration } from '@/utils/format';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import type { OpenSession } from '@/types';

const FORM_ID = 'end-session-form';
const NOTES_ID = 'end-session-notes';

/** How long, in milliseconds, the session has been open. */
function timePlayed({ startedAt, closedMs = 0 }: OpenSession): number {
  return Date.now() - new Date(startedAt).getTime() - closedMs;
}

// ============================================
// Props
// ============================================

interface EndSessionModalProps {
  session: OpenSession;
  onConfirm: (saveState: boolean, notes: string) => Promise<void>;
  onClose: () => void;
  isSubmitting: boolean;
  /** Why the last try to end it failed; the dialog stays open with what was typed. */
  error?: string;
}

// ============================================
// Component
// ============================================

export default function EndSessionModal({
  session,
  onConfirm,
  onClose,
  isSubmitting,
  error,
}: EndSessionModalProps) {
  const [saveState, setSaveState] = useState(true);
  const [notes, setNotes] = useState(session.notes ?? '');

  const duration = formatDuration(timePlayed(session), 'words');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfirm(saveState, notes);
  };

  return (
    <Modal mid
      open
      onClose={onClose}
      title="End session"
      subtitle={[`Session ${session.sessionNumber}`, <><Hourglass aria-hidden="true" className={cn('mr-1 inline-block size-4.5', ICON_ON_CAPS_18)} />{duration}</>]}
      icon={Square}
      size="sm"
      closeDisabled={isSubmitting}
      footer={
        <>
          <Button type="button" onClick={onClose} disabled={isSubmitting} variant="soft">
            Cancel
          </Button>
          {/* The footer stands outside the form, so the one submit button names it: Enter in the form still ends the session, and only this button submits. */}
          <Button type="submit" form={FORM_ID} variant="soft" loading={isSubmitting} className="text-danger-ink!">
            {isSubmitting ? 'Ending' : 'End session'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit}>
        <BlockStack>
          <ModalLead className="mb-0!">The campaign stays inactive until the next session.</ModalLead>

          {/* Save State Toggle */}
          <SettingsRow bare label="Keep a copy of the map's state" hint={<span className="block text-balance">The tokens of the current map, the time of day and the spirit layer, kept with this session’s record. Nothing is lost without it: play always continues from the live table.</span>} hintId="end-session-save-hint">
            <OnOff label="Keep a copy of the map's state" checked={saveState} onChange={setSaveState} disabled={isSubmitting} describedBy="end-session-save-hint" />
          </SettingsRow>

          {/* The recap */}
          <Block>
            <FieldLabel htmlFor={NOTES_ID}>
              Recap for everyone <span className="font-normal text-ink-muted">(optional)</span>
            </FieldLabel>
            <Textarea
              id={NOTES_ID}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isSubmitting}
              rows={3}
              maxLength={2000}
              placeholder="What happened this session?"
              className="h-24 rounded-[10px]! border-ink/20! bg-surface-dark! p-3! text-base leading-6"
            />
            <Hint className="text-right">{notes.length} / 2000</Hint>
            <Hint className="text-wrap!">Everyone in the campaign can read this, in Notes → Sessions. Keep your plans in My notes.</Hint>
          </Block>

          {error && <Hint role="alert" className="text-danger-ink!">{error}</Hint>}
        </BlockStack>
      </form>
    </Modal>
  );
}
