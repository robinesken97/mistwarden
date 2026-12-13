// Added for Mistwarden on 2026-12-13.
// "Summarize session" on a session note: two switches (your notes for the
// session, the chat and dice log you could see; both on), then the draft with
// Add to notes. The server reads only what the player could see (routes/campaignAi.ts).

import { useId, useState } from 'react';
import { FileText, MessagesSquare } from 'lucide-react';
import api from '@/services/api';
import { OnOff, ROW, RowLabel } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';
import { AiHelpPanel, AiOffNotice, AiTrigger, useAiHelpStatus } from './AiHelp';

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
  const offId = useId();
  if (failed) return null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm text-ink-muted">Summary of this session</span>
        <AiTrigger label="Summarize session" status={status} open={open} onToggle={() => setOpen((o) => !o)} describedBy={offId} />
      </div>
      <AiOffNotice status={status} id={offId} />
      {open && status && status.serverEnabled && status.allowed && (
        <AiHelpPanel
          title="Summarize session"
          status={status}
          writeLabel="Write summary"
          canWrite={useNotes || useLog}
          write={async () => { await beforeWrite(); return api.summarizeSession(campaignId, { noteId, useNotes, useLog }); }}
          onDrafted={afterDraft}
          useLabel="Add to notes"
          useHint="Add to notes puts the summary at the end of this note. Nothing is saved until you press it."
          onUse={(text) => { onAdd(text); setOpen(false); }}
          onClose={() => setOpen(false)}
          privacy="the text of your notes for this session and the chat and dice log lines you could see, as switched on above. Nothing else."
        >
          <p className="text-sm text-ink-muted">What goes in</p>
          <div className="-mt-3">
            <div className={cn(ROW, 'py-3')}>
              <RowLabel label={<span className="flex items-center gap-2"><FileText className="size-4 text-ink-muted" aria-hidden="true" />Your notes for this session</span>} hint="What you wrote in this note" />
              <OnOff label="Your notes for this session" checked={useNotes} onChange={setUseNotes} />
            </div>
            <div className={cn(ROW, 'py-3')}>
              <RowLabel label={<span className="flex items-center gap-2"><MessagesSquare className="size-4 text-ink-muted" aria-hidden="true" />Chat and dice log you could see</span>} hint="Only what was visible to you, no DM secrets" />
              <OnOff label="The session's chat and dice log you could see" checked={useLog} onChange={setUseLog} />
            </div>
          </div>
        </AiHelpPanel>
      )}
    </div>
  );
}
