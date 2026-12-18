/**
 * End Session Modal
 * Session State Management
 *
 * Confirmation modal for ending a session.
 * Allows GM to choose whether to save game state and add session notes.
 * Shows session summary (duration, session number).
 */

import { useState } from 'react';
import { Square, Clock, Hash } from 'lucide-react';
import { Block, BlockStack, Button, Hint, Modal, Textarea } from '@/components/ui';
import { FactTile, FactTiles } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { formatDuration } from '@/utils/format';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';

const FORM_ID = 'end-session-form';
const NOTES_ID = 'end-session-notes';

/** How long ago, in milliseconds, the session started. */
function timeSince(startedAt: string): number {
  return Date.now() - new Date(startedAt).getTime();
}

// ============================================
// Props
// ============================================

interface EndSessionModalProps {
  session: {
    id: string;
    sessionNumber: number;
    startedAt: string;
  };
  onConfirm: (saveState: boolean, notes: string) => Promise<void>;
  onClose: () => void;
  isSubmitting: boolean;
}

// ============================================
// Component
// ============================================

export default function EndSessionModal({
  session,
  onConfirm,
  onClose,
  isSubmitting,
}: EndSessionModalProps) {
  const [saveState, setSaveState] = useState(true);
  const [notes, setNotes] = useState('');

  const duration = formatDuration(timeSince(session.startedAt), 'hoursMinutes');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfirm(saveState, notes);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="End Session"
      icon={Square}
      size="sm"
      closeDisabled={isSubmitting}
      footer={
        <>
          <Button type="button" onClick={onClose} disabled={isSubmitting} variant="secondary">
            Cancel
          </Button>
          {/* The footer stands outside the form, so the one submit button names it: Enter in the form still ends the session, and only this button submits. */}
          {/* [C] 9.25rem: as wide as "End Session" (146 px), so Cancel stays where it is while it ends. */}
          <Button type="submit" form={FORM_ID} variant="danger" loading={isSubmitting} icon={Square} className="min-w-37!">
            {isSubmitting ? 'Ending' : 'End Session'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit}>
        <BlockStack>
          <Hint>Campaign will become inactive until the next session.</Hint>

          {/* Session Summary */}
          <RowGroup as="div" headAs="div" title="Session summary">
            <FactTiles>
              <FactTile icon={Hash} label="Session" value={`#${session.sessionNumber}`} />
              <FactTile icon={Clock} label="Duration" value={duration} />
            </FactTiles>
          </RowGroup>

          {/* Save State Toggle */}
          <SettingsRow bare label="Save game state" hint="Keeps a snapshot of the current map's tokens, the time of day and the spirit layer with this session's record. Play always continues from the live table." hintId="end-session-save-hint">
            <OnOff label="Save game state" checked={saveState} onChange={setSaveState} disabled={isSubmitting} describedBy="end-session-save-hint" />
          </SettingsRow>

          {/* Session Notes */}
          <Block>
            <FieldLabel htmlFor={NOTES_ID}>
              Session Notes <span className="font-normal text-ink-muted">(optional)</span>
            </FieldLabel>
            <Textarea
              id={NOTES_ID}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isSubmitting}
              rows={3}
              maxLength={2000}
              placeholder="What happened this session? Any notes for next time..."
              className="text-sm"
            />
            <Hint className="text-right">{notes.length}/2000</Hint>
            <Hint>
              Saved with this session and shown to everyone in the campaign under
              <span className="font-medium"> Session → Past Sessions</span>, so your players
              can read back what happened.
            </Hint>
          </Block>
        </BlockStack>
      </form>
    </Modal>
  );
}
