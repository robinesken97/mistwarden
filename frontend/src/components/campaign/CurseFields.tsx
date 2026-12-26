// Added for Mistwarden on 2026-12-25.
/** What the DM writes of a curse: the fields the sheet's Curse window and the Library's Give item window share. */

import { Field, Textarea } from '@/components/ui';
import { Select } from '@/components/ui/Select';
import { CampaignRole } from '@/types';
import type { ItemCurse } from '@/types/itemSecrets';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { EditorSwitch } from './EditorWindow';
import { AREA_BOX, SELECT_BOX } from './npcEditor/shared';

const DM = CAMPAIGN_ROLE_SHORT[CampaignRole.GM];
/** The server's limit (backend validators/itemSecrets.ts). */
const CURSE_TEXT_MAX = 5000;

/** What a curse starts as. */
export const NEW_CURSE: ItemCurse = { text: '', bindsAttunement: true, bindsWearing: false, revealOn: 'attune' };
/** Asked where a curse says nothing: the server takes none without a text. */
export const CURSE_NEEDS_TEXT = 'Say what the curse does.';

export function CurseFields({ curse, onChange, problem, shown = false, hint = shown ? 'The player reads this.' : 'The player reads this once the curse shows itself.' }: {
  curse: ItemCurse;
  onChange: (curse: ItemCurse) => void;
  /** What is wrong with the text. */
  problem?: string;
  /** The player knows it already, so what reveals it is no question. */
  shown?: boolean;
  /** The note under the text. */
  hint?: string;
}) {
  return (
    <>
      <Field label="What it does" error={problem} hint={hint}>
        {(props) => <Textarea {...props} className={AREA_BOX} rows={4} maxLength={CURSE_TEXT_MAX} value={curse.text} onChange={(e) => onChange({ ...curse, text: e.target.value })} />}
      </Field>
      <EditorSwitch label="Holds the attunement" hint={`Only the ${DM} can end the attunement.`} checked={curse.bindsAttunement} onChange={(bindsAttunement) => onChange({ ...curse, bindsAttunement })} />
      <EditorSwitch label="Cannot be taken off" hint="Once worn or held, it stays on." checked={curse.bindsWearing} onChange={(bindsWearing) => onChange({ ...curse, bindsWearing })} />
      {!shown && (
        <Field label="Shows itself">
          {(props) => (
            <Select {...props} className={SELECT_BOX} value={curse.revealOn} onChange={(e) => onChange({ ...curse, revealOn: e.target.value as ItemCurse['revealOn'] })}>
              <option value="attune">When attuned</option>
              <option value="equip">When worn or held</option>
              <option value="dm">{`When the ${DM} reveals it`}</option>
            </Select>
          )}
        </Field>
      )}
    </>
  );
}
