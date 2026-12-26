// Added for Mistwarden on 2026-12-06.
/**
 * "New character: how do you want to start?" (sketch nacht/skizzen/bauen, the chooser):
 * Guided (the builder, with a 5E campaign's sources or, with no campaign,
 * the instance library's), Blank sheet (the dialog that was there before) or
 * Import file, as rows to choose one of.
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, FileText, Upload, User, WandSparkles, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { CHOICE_RING } from '@/utils/optionIcons';
import api from '@/services/api';
import { GameSystem, type Campaign } from '@/types';
import { sourceAbbreviation } from '@/utils/sourceAbbreviation';
import { PartsLine } from '@/components/ui/TermParts';
import { ChoiceList, ChoiceRow } from './lists';

export type StartWay = 'guided' | 'blank' | 'import';

const WAYS: Array<{ id: StartWay; title: string; text: string; icon: LucideIcon }> = [
  { id: 'guided', title: 'Guided', text: 'Species, class, background, abilities, skills, equipment and spells step by step.', icon: WandSparkles },
  { id: 'blank', title: 'Blank sheet', text: 'Fill in everything yourself, for finished characters from paper.', icon: FileText },
  { id: 'import', title: 'Import file', text: 'A Mistwarden character file (JSON) from a backup or another instance.', icon: Upload },
];

/** A source as the campaign's pills name it. */
export const sourceName = (source: string) => (source === 'srd' ? 'SRD 5.1' : source === 'custom' ? 'Custom' : sourceAbbreviation(source.replace(/^custom:/, '')));

export interface NewCharacterChooserProps {
  campaigns: Campaign[];
  onClose: () => void;
  /** campaign null: the instance library, no campaign. join: whether the built character belongs to the campaign, or only takes its books. */
  onChoose: (way: StartWay, campaign: Campaign | null, join: boolean) => void;
}

export default function NewCharacterChooser({ campaigns, onClose, onChoose }: NewCharacterChooserProps) {
  const fifth = campaigns.filter((c) => c.gameSystem === GameSystem.FIFTH_EDITION);
  const [way, setWay] = useState<StartWay>('guided');
  // '': the instance library, the first choice and the one taken without a 5E campaign.
  const [campaignId, setCampaignId] = useState(fifth[0]?.id ?? '');
  const campaign = campaigns.find((c) => c.id === campaignId) ?? null;
  const [join, setJoin] = useState(true);

  const sources = useQuery({
    queryKey: ['campaign-sources', campaignId || 'instance'],
    queryFn: async () => {
      const [options, classes] = await Promise.all([api.listCampaignCharacterOptions(campaignId || null), api.listCampaignClasses(campaignId || null)]);
      const all = [...options.species, ...options.backgrounds, ...options.feats, ...classes.classes].map((r) => r.source);
      // SRD first, the books by tag, the table's own last.
      return [...new Set(all)].sort((a, b) => (a === 'srd' ? -1 : b === 'srd' ? 1 : a === 'custom' ? 1 : b === 'custom' ? -1 : a.localeCompare(b)));
    },
  });

  return (
    <Modal open onClose={onClose} title="New character" icon={User} size="sm"
      footer={<>
        <Button type="button" variant="soft" onClick={onClose}>Cancel</Button>
        <Button type="button" variant="primary" onClick={() => onChoose(way, campaign, join)}>Let&apos;s go</Button>
      </>}>
      <RowGroup title="How to start">
        <div role="radiogroup" aria-label="How to start">
          <ChoiceList>
            {WAYS.map((w) => (
              <ChoiceRow key={w.id} radio selected={w.id === way} onClick={() => setWay(w.id)} onDoubleClick={() => onChoose(w.id, campaign, join)}
                lead={<SymbolDisc icon={w.icon} ring={CHOICE_RING} className="size-10" />} title={w.title} line={w.text} />
            ))}
          </ChoiceList>
        </div>
      </RowGroup>
      {way === 'guided' && (
        <div className="fields-mid mt-6 flex flex-col gap-6">
          <EditorField label="Books from">
            <Select aria-label="Books from" value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className={SELECT_BOX}>
              <option value="">Instance library (no campaign)</option>
              {fifth.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </EditorField>
          {campaign && (
            <SettingsRow bare label="Add to this campaign" hint={join ? undefined : 'Only its books are used. The character stays your own.'}>
              <OnOff label="Add to this campaign" checked={join} onChange={setJoin} />
            </SettingsRow>
          )}
        </div>
      )}
      {way === 'guided' && (
        <RowGroup title={campaign ? 'Sources of this campaign' : 'Sources of the instance library'} icon={BookOpen}>
          {sources.data?.length === 0
            ? <Row lead={<RingSymbol grey><BookOpen /></RingSymbol>} off title="No books yet" line="An administrator imports the SRD from the Spell Library's import menu." />
            : <PartsLine center spoken parts={(sources.data ?? []).map(sourceName)} />}
        </RowGroup>
      )}
    </Modal>
  );
}
