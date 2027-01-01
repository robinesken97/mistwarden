/**
 * End Session Modal
 * Session State Management
 *
 * Confirmation modal for ending a session.
 * The GM may add session notes.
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
import { FieldLabel } from '@/components/ui/SettingsBlocks';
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
  onConfirm: (notes: string) => Promise<void>;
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
  const [notes, setNotes] = useState(session.notes ?? '');

  const duration = formatDuration(timePlayed(session), 'words');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfirm(notes);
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
          <ModalLead className="mb-0!">Players cannot move their tokens until you start the next session.</ModalLead>

          {/* Session Notes */}
          <Block>
            <FieldLabel htmlFor={NOTES_ID}>
              Session notes <span className="font-normal text-ink-muted">(optional)</span>
            </FieldLabel>
            <Textarea
              id={NOTES_ID}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isSubmitting}
              rows={3}
              maxLength={2000}
              placeholder="What happened this session? Any notes for next time."
              className="h-24 rounded-[10px]! border-ink/20! bg-surface-dark! p-3! text-base leading-6"
            />
            <Hint className="text-right">{notes.length} / 2000</Hint>
            <Hint className="text-wrap!">Saved with this session. Everyone in the campaign can read it in Notes → Sessions.</Hint>
          </Block>

          {error && <Hint role="alert" className="text-danger-ink!">{error}</Hint>}
        </BlockStack>
      </form>
    </Modal>
  );
}
