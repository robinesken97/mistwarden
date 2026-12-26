// Added for Mistwarden on 2026-12-13.
// "Summarize session" on a session note: two switches (your notes for the
// session, the chat and dice log you could see; both on), then the draft with
// Add to notes. The server reads only what the player could see (routes/campaignAi.ts).

import { useId, useState } from 'react';
import { FileText, MessagesSquare, Sparkles } from 'lucide-react';
import api from '@/services/api';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { Row } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { AiHelpPanel, AiOffNotice, unavailableReason, useAiHelpStatus } from './AiHelp';

interface Props {
  campaignId: string;
  noteId: string;
  /** Saves what is typed in the note first, as the server reads the saved note. */
  beforeWrite: () => Promise<void>;
  /** Puts the summary into the note. */
  onAdd: (text: string) => void;
}

export default function SessionSummaryHelp({ campaignId, noteId, beforeWrite, onAdd }: Props) {
  const { status, failed, afterDraft } = useAiHelpStatus(campaignId);
  const [open, setOpen] = useState(false);
  const [useNotes, setUseNotes] = useState(true);
  const [useLog, setUseLog] = useState(true);
  // A draft stands in the window: Escape, the X or the backdrop asks before it is lost.
  const [drafted, setDrafted] = useState(false);
  const [asking, setAsking] = useState(false);
  const close = () => { setOpen(false); setDrafted(false); setAsking(false); };
  const askClose = () => (drafted ? setAsking(true) : close());
  const offId = useId();
  if (failed) return null;
  const off = unavailableReason(status);

  return (
    <div className="flex flex-col gap-3">
      <Button variant="soft" icon={Sparkles} className="mt-4 w-full [&>svg]:size-[1.125rem]" disabled={!status || off !== null} aria-haspopup="dialog" aria-describedby={off ? offId : undefined} onClick={() => setOpen(true)}>
        Summarize session
      </Button>
      <AiOffNotice status={status} id={offId} />
      {status && status.serverEnabled && status.allowed && (
        <Modal open={open} onClose={askClose} title="Summarize session" icon={Sparkles} size="sm">
          <AiHelpPanel
            inline
            title="Summarize session"
            status={status}
            writeLabel="Write summary"
            canWrite={useNotes || useLog}
            write={async () => { setDrafted(false); await beforeWrite(); return api.summarizeSession(campaignId, { noteId, useNotes, useLog }); }}
            onDrafted={(left, limit) => { setDrafted(true); afterDraft(left, limit); }}
            useLabel="Add to notes"
            useHint="Add to notes puts the summary at the end of this note. Nothing is saved until you press it."
            onUse={(text) => { onAdd(text); close(); }}
            onClose={askClose}
            privacy="the text of your notes for this session and the chat and dice log lines you could see, as switched on above. Nothing else."
          >
            <Row lead={<RingSymbol><FileText aria-hidden="true" /></RingSymbol>} title="Your notes for this session" line="What you wrote in this note."
              trailing={<OnOff label="Your notes for this session" checked={useNotes} onChange={setUseNotes} />} />
            <Row lead={<RingSymbol><MessagesSquare aria-hidden="true" /></RingSymbol>} title="Chat and dice log you could see" line="Only what was visible to you, no DM secrets."
              trailing={<OnOff label="The session's chat and dice log you could see" checked={useLog} onChange={setUseLog} />} />
          </AiHelpPanel>
        </Modal>
      )}
      {asking && (
        <ConfirmDialog
          isOpen
          title="Discard the draft?"
          message="It has not been added to your notes. If you close now, it is lost."
          confirmLabel="Discard draft"
          cancelLabel="Keep editing"
          variant="quiet"
          onConfirm={close}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  );
}
