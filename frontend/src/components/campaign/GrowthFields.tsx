// Added for Mistwarden on 2026-12-26.
/** The creature editor's numbers that grow with the owner's level (utils/growthDrafts.ts), and the owner. */

import { useId, type ReactNode } from 'react';
import { Crosshair, Heart, Shield, ShieldCheck, Swords } from 'lucide-react';
import { EditorField } from './EditorWindow';
import { FIELD_BOX, SELECT_BOX } from './npcEditor/shared';
import { Select } from '@/components/ui/Input';
import { Block, Hint } from '@/components/ui/Block';
import { useCampaignCharacters } from '@/hooks/useCampaignCharacters';
import { GROWTH_FIELDS, type GrowthDrafts, type GrowthKey } from '@/utils/growthDrafts';
import { cn } from '@/utils/cn';

const SYMBOLS: Record<GrowthKey, ReactNode> = { ac: <Shield />, hpMax: <Heart />, attack: <Crosshair />, saveDc: <ShieldCheck />, damage: <Swords /> };
const EXAMPLES: Record<GrowthKey, string> = { ac: '11 + PB', hpMax: '5 x ranger level', attack: '2 + PB', saveDc: '8 + PB', damage: 'PB' };

export default function GrowthFields({ campaignId, drafts, onChange }: { campaignId: string; drafts: GrowthDrafts; onChange: (drafts: GrowthDrafts) => void }) {
  const id = useId();
  const { characters } = useCampaignCharacters(campaignId);
  return (
    <Block>
      <div className="field-row grid grid-cols-2 gap-x-2 gap-y-6">
        {GROWTH_FIELDS.map(([key, label]) => (
          <EditorField key={key} label={label} icon={SYMBOLS[key]} htmlFor={`${id}-${key}`}>
            <input id={`${id}-${key}`} type="text" maxLength={80} value={drafts[key]} placeholder={EXAMPLES[key]} onChange={(e) => onChange({ ...drafts, [key]: e.target.value })} className={cn(FIELD_BOX, 'w-full')} />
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
      <Hint>A number here, such as 11 + PB or 5 x ranger level, replaces the printed one. With no owner, the summoner or the player's character counts.</Hint>
    </Block>
  );
}
