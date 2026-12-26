// Added for Mistwarden on 2026-12-26.
/** The creature editor's numbers that grow with the owner's level (utils/growthDrafts.ts), and the owner. */

import { useId, type ReactNode } from 'react';
import { Crosshair, Heart, Shield, ShieldCheck, Swords, Trash2 } from 'lucide-react';
import { EditorField } from './EditorWindow';
import { FIELD_BOX, SELECT_BOX } from './npcEditor/shared';
import { Select } from '@/components/ui/Input';
import { Block, Hint } from '@/components/ui/Block';
import IconButton from '@/components/ui/IconButton';
import { useCampaignCharacters } from '@/hooks/useCampaignCharacters';
import { GROWTH_FIELDS, IMPORTED, type GrowthDrafts, type GrowthKey } from '@/utils/growthDrafts';
import { cn } from '@/utils/cn';

const SYMBOLS: Record<GrowthKey, ReactNode> = { ac: <Shield />, hpMax: <Heart />, attack: <Crosshair />, saveDc: <ShieldCheck />, damage: <Swords /> };
const EXAMPLES: Record<GrowthKey, string> = { ac: '+ PB', hpMax: 'at least 4 x ranger level', attack: '+ PB', saveDc: '+ PB', damage: '+ PB' };

export default function GrowthFields({ campaignId, drafts, onChange }: { campaignId: string; drafts: GrowthDrafts; onChange: (drafts: GrowthDrafts) => void }) {
  const id = useId();
  const { characters } = useCampaignCharacters(campaignId);
  return (
    <Block>
      <div className="field-row grid grid-cols-2 gap-x-2 gap-y-6">
        {GROWTH_FIELDS.map(([key, label]) => (
          <EditorField key={key} label={label} icon={SYMBOLS[key]} htmlFor={`${id}-${key}`}>
            <div className="flex items-center gap-1">
              <input id={`${id}-${key}`} type="text" maxLength={80} value={drafts[key]} readOnly={drafts[key] === IMPORTED} placeholder={EXAMPLES[key]} onChange={(e) => onChange({ ...drafts, [key]: e.target.value })} className={cn(FIELD_BOX, 'w-full min-w-0 placeholder:text-xs', drafts[key] === IMPORTED ? 'px-0!' : 'px-2!')} />
              {drafts[key] === IMPORTED && <IconButton icon={Trash2} label={`Remove ${label}`} onClick={() => onChange({ ...drafts, [key]: '' })} />}
            </div>
          </EditorField>
        ))}
        <EditorField label="Owner" htmlFor={`${id}-owner`}>
          <Select id={`${id}-owner`} value={drafts.owner} onChange={(e) => onChange({ ...drafts, owner: e.target.value })} className={SELECT_BOX}>
            <option value="">None</option>
            {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            {drafts.owner && !characters.some((c) => c.id === drafts.owner) && <option value={drafts.owner}>Not in this campaign</option>}
          </Select>
        </EditorField>
      </div>
      <Hint>A number such as 11 + PB replaces the printed one. +&nbsp;PB is added to it, at least 20 takes the higher one. With no owner, the summoner or the player's character counts.</Hint>
    </Block>
  );
}
