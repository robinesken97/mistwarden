// Added for Mistwarden on 2026-12-13.
// The character builder's Backstory label and "Write with AI": the trigger at
// the label's right, and under it the panel (AiHelp.tsx). Used from the
// character: name, species, class, background and alignment, as the chips
// show; the player adds keywords and a length. Only a campaign has the help.

import { useId, useState } from 'react';
import { Flag, Sparkles, User, Shield, Swords, ScrollText } from 'lucide-react';
import api from '@/services/api';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Input } from '@/components/ui/Input';
import { CAP, TRACK_SEG } from '@/components/ui/SettingsBlocks';
import { AiHelpPanel, AiOffNotice, AiTrigger, Chip, useAiHelpStatus } from './AiHelp';
import type { BackstoryRequest } from '@/types/aiHelp';

export type BackstoryFacts = Pick<BackstoryRequest, 'name' | 'species' | 'className' | 'background' | 'alignment'>;

const LENGTHS = [['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']] as const;

interface Props {
  campaignId: string | null;
  /** The id of the backstory field this labels. */
  fieldId: string;
  facts: BackstoryFacts;
  onUse: (text: string) => void;
}

export default function BackstoryHelp({ campaignId, fieldId, facts, onUse }: Props) {
  const { status, failed, afterDraft } = useAiHelpStatus(campaignId);
  const [open, setOpen] = useState(false);
  const [keywords, setKeywords] = useState('');
  const [length, setLength] = useState<BackstoryRequest['length']>('medium');
  const keywordsId = useId();
  const offId = useId();

  const label = (
    <label htmlFor={fieldId} className="text-[13px] text-ink-muted">Backstory</label>
  );
  // Without a campaign (a character of your own), or when this member cannot use it, the field is as it was.
  if (!campaignId || failed) return label;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        {label}
        <AiTrigger label="Write with AI" status={status} open={open} onToggle={() => setOpen((o) => !o)} describedBy={offId} />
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
          onUse={(text) => { onUse(text); setOpen(false); }}
          onClose={() => setOpen(false)}
          privacy="your keywords and your character's name, species, class, background and alignment. Nothing else."
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor={keywordsId} className="text-sm text-ink-muted">Keywords (optional)</label>
            <Input id={keywordsId} value={keywords} maxLength={500} onChange={(e) => setKeywords(e.target.value)} placeholder="A few words: hometown, a loss, a goal" className="h-12 rounded-[10px] bg-canvas! text-base" />
          </div>
          <div className="flex flex-col gap-1.5">
            <ChoiceSegments label="Length" value={length} options={LENGTHS} onChange={setLength} className={TRACK_SEG} />
            <p className="text-sm leading-5 text-ink-muted"><span className={CAP}>Short is about 80 words, medium 200, long 400.</span></p>
          </div>
        </AiHelpPanel>
      )}
    </div>
  );
}
