// Added for Mistwarden on 2026-12-25.
// The sheet editor's "Story" section: appearance, personality, backstory, allies and notes.

import { RowGroup } from '@/components/ui/Row';
import { EditorHead } from '@/components/campaign/EditorWindow';
import { SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import { AreaEntry, TextEntry, type EditorForm } from './shared';

const APPEARANCE = [
  ['age', 'Age', ''], ['height', 'Height', `e.g. 5'7"`], ['weight', 'Weight', 'e.g. 130 lbs'],
  ['eyes', 'Eyes', ''], ['skin', 'Skin', ''], ['hair', 'Hair', ''],
] as const;
const PERSONALITY = [
  ['traits', 'Personality Traits', "Describe your character's personality traits."],
  ['ideals', 'Ideals', 'What drives your character? What do they believe in?'],
  ['bonds', 'Bonds', 'What connections does your character have?'],
  ['flaws', 'Flaws', "What are your character's weaknesses or flaws?"],
] as const;

export default function StorySection({ form }: { form: EditorForm }) {
  const { data, update } = form;
  return (
    <>
      <EditorHead>Appearance</EditorHead>
      <div className="field-row grid grid-cols-3 gap-x-2 gap-y-6">
        {APPEARANCE.map(([key, label, placeholder]) => (
          <TextEntry key={key} label={label} id={`fifth-edition-appearance-${key}`} placeholder={placeholder} maxLength={SHEET_SHORT_TEXT_MAX}
            value={String(data.appearance?.[key] || '')} onChange={(value) => update(`appearance.${key}`, value)} />
        ))}
      </div>

      <RowGroup title="Personality">
        <div className="flex flex-col gap-6">
          {PERSONALITY.map(([key, label, placeholder]) => (
            <AreaEntry key={key} label={label} id={`fifth-edition-personality-${key}`} placeholder={placeholder}
              value={data.personality?.[key] || ''} onChange={(value) => update(`personality.${key}`, value)} />
          ))}
        </div>
      </RowGroup>

      <RowGroup title="Story">
        <AreaEntry label="Backstory" id="fifth-edition-backstory" rows={6} placeholder="Tell your character's story."
          value={data.backstory || ''} onChange={(value) => update('backstory', value)} />
      </RowGroup>

      <RowGroup title="Allies and organizations">
        <div className="flex flex-col gap-6">
          <TextEntry label="Name" id="fifth-edition-allies-name" placeholder="e.g., The Riverside Guild"
            value={data.alliesAndOrganizations?.name || ''} onChange={(value) => update('alliesAndOrganizations.name', value)} />
          <AreaEntry label="Description" id="fifth-edition-allies-description" placeholder="Describe your allies and organizations."
            value={data.alliesAndOrganizations?.description || ''} onChange={(value) => update('alliesAndOrganizations.description', value)} />
        </div>
      </RowGroup>

      <RowGroup title="Treasure and other notes">
        <AreaEntry label="Notes" id="fifth-edition-treasure" aria-label="Treasure & Other Notes" rows={4} placeholder="Special items, treasure or other important notes."
          value={data.treasure || ''} onChange={(value) => update('treasure', value)} />
      </RowGroup>
    </>
  );
}
