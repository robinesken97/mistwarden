// Added for Mistwarden on 2026-12-13.
// The character builder's Backstory label and "Write with AI": the trigger at
// the label's right, and under it the panel (AiHelp.tsx). Used from the
// character: name, species, class, background and alignment, as the chips
// show; the player adds keywords and a length. Only a campaign has the help.

import { useOriginWords } from '@/hooks/useOriginWords';
import { useEffect, useId, useState } from 'react';
import { Flag, Sparkles, User, Shield, Swords, ScrollText } from 'lucide-react';
import api from '@/services/api';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Input } from '@/components/ui/Input';
import { CAP, FieldLabel, TRACK_SEG } from '@/components/ui/SettingsBlocks';
import { AiHelpPanel, AiOffNotice, AiTrigger, Chip, useAiHelpStatus } from './AiHelp';
import type { BackstoryRequest } from '@/types/aiHelp';
import { useUnsaved } from '@/components/common/useUnsaved';

export type BackstoryFacts = Pick<BackstoryRequest, 'name' | 'species' | 'className' | 'background' | 'alignment'>;

const LENGTHS = [['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']] as const;

interface Props {
  campaignId: string | null;
  /** The id of the backstory field this labels. */
  fieldId: string;
  facts: BackstoryFacts;
  onUse: (text: string) => void;
  /** Says whether something written stands in the help that the backstory does not hold, for the builder's question on leaving. */
  onWritten?: (written: boolean) => void;
}

export default function BackstoryHelp({ campaignId, fieldId, facts, onUse, onWritten }: Props) {
  const words = useOriginWords();
  const { status, failed, afterDraft } = useAiHelpStatus(campaignId);
  const [open, setOpen] = useState(false);
  // A draft stands in the panel: Escape, the X or the trigger asks before it is lost.
  const [drafted, setDrafted] = useState(false);
  const close = () => { setOpen(false); setDrafted(false); };
  const [keywords, setKeywords] = useState('');
  const [length, setLength] = useState<BackstoryRequest['length']>('medium');
  // Keywords whose draft was used or thrown away are written off: they no longer hold the builder.
  const [spent, setSpent] = useState('');
  const done = () => { setSpent(keywords); close(); };
  const unsaved = useUnsaved(drafted, done, { message: 'It has not been put into your backstory. If you close now, it is lost.' });
  const keywordsId = useId();
  const offId = useId();
  const written = drafted || (keywords.trim() !== '' && keywords !== spent);
  useEffect(() => {
    onWritten?.(written);
    return () => onWritten?.(false);
  }, [written, onWritten]);

  const label = (
    <FieldLabel htmlFor={fieldId}>Backstory</FieldLabel>
  );
  // Without a campaign (a character of your own), or when this member cannot use it, the field is as it was.
  if (!campaignId || failed) return label;

  return (
    // Escape is the panel's while a draft stands, not the builder's around it. The open question has its own: it is a
    // portal, whose keys still pass through here.
    <div className="flex flex-col gap-3" onKeyDown={(e) => { if (e.key === 'Escape' && drafted && !unsaved.asking) { e.stopPropagation(); unsaved.close(); } }}>
      {/* Three columns keep the label on the middle; where the button would push it aside, it stands under the label. */}
      <div className="@container">
        <div className="grid min-h-11 items-center justify-items-center gap-3 @min-[26rem]:grid-cols-[1fr_auto_1fr]">
          <span className="hidden @min-[26rem]:block" />
          {label}
          <span className="@min-[26rem]:justify-self-end"><AiTrigger label="Write with AI" status={status} open={open} onToggle={() => (open ? unsaved.close() : setOpen(true))} describedBy={offId} /></span>
        </div>
      </div>
      <AiOffNotice status={status} id={offId} />
      {open && status && status.serverEnabled && status.allowed && (
        <AiHelpPanel
          title="AI writing help"
          status={status}
          used={(
            <div>
              <p className="mb-1.5 text-sm text-ink-muted">Used from your character</p>
              <div className="flex flex-wrap gap-1.5">
                {facts.name && <Chip icon={User}>{facts.name}</Chip>}
                {facts.species && <Chip icon={Sparkles}>{facts.species}</Chip>}
                {facts.className && <Chip icon={Swords}>{facts.className}</Chip>}
                {facts.background && <Chip icon={ScrollText}>{facts.background}</Chip>}
                {facts.alignment && <Chip icon={Flag}>{facts.alignment}</Chip>}
                {!facts.name && !facts.species && !facts.className && !facts.background && !facts.alignment && (
                  <Chip icon={Shield}>Nothing chosen yet</Chip>
                )}
              </div>
            </div>
          )}
          writeLabel="Write draft"
          write={() => api.writeBackstory(campaignId, { ...facts, keywords: keywords.trim(), length })}
          onDrafted={afterDraft}
          useLabel="Use draft"
          useHint="Edit the text freely. Nothing is saved until you press Use draft. Your own text in the field is kept if you discard."
          onUse={(text) => { onUse(text); done(); }}
          onClose={drafted ? unsaved.close : close}
          onDiscard={done}
          onDraftChange={setDrafted}
          privacy={`your keywords and your character's name, ${words.one}, class, background and alignment. Nothing else.`}
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor={keywordsId} className="text-sm text-ink-muted">Keywords (optional)</label>
            <Input id={keywordsId} value={keywords} maxLength={500} onChange={(e) => setKeywords(e.target.value)} placeholder="Hometown, a loss, a goal" className="h-12 rounded-[10px] bg-canvas! text-base" />
          </div>
          <div className="flex flex-col gap-1.5">
            <ChoiceSegments label="Length" value={length} options={LENGTHS} onChange={setLength} className={TRACK_SEG} />
            <p className="text-sm leading-5 text-ink-muted"><span className={CAP}>Short is about 80 words, medium 200, long 400.</span></p>
          </div>
        </AiHelpPanel>
      )}
      {unsaved.dialog}
    </div>
  );
}
