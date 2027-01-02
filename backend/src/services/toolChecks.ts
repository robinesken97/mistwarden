// Added for Mistwarden on 2027-01-01.
/** What a 5E sheet says of a tool (SRD 5.1, Tools): whether it is carried and whether the character is proficient with it. For `door.try` and the checks a DM asks for. */

import { gearKey } from '../utils/rules/gearRules';
import { readCustomSkills, type FifthEditionAbilityName, type FifthEditionCustomSkill } from '../utils/rules/fifthEdition';
import { isThievesTools } from '../validators/rollRequests';

export const THIEVES_TOOLS = "Thieves' Tools";
const THIEVES = /thie(?:f|ves)['’]?s?['’]? tools/i;

/** Whether the sheet carries a row of this gear. */
export const carries = (sheet: unknown, name: string): boolean => {
  const rows = (sheet as { inventory?: unknown } | null)?.inventory;
  return Array.isArray(rows) && rows.some((r: { name?: unknown; quantity?: unknown } | null) => typeof r?.name === 'string' && gearKey(r.name) === gearKey(name) && r.quantity !== 0);
};

/** Whether a text names the tool: as a word of its own, so that a flute is no lute. */
function names(tool: string): (text: string) => boolean {
  if (isThievesTools(tool)) return (text) => THIEVES.test(text);
  const plain = (text: string) => ` ${text.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  return (text) => plain(text).includes(plain(tool));
}

/** The tool as a skill of the sheet's: its own entry where it is proficient, else the Tools box or the proficiency lists; null without proficiency. */
export function toolSkill(sheet: unknown, tool: string, ability: FifthEditionAbilityName): FifthEditionCustomSkill | null {
  const named = names(tool);
  const own = readCustomSkills(sheet).find((s) => named(s.name) && (s.proficient || s.expertise));
  if (own) return { ...own, ability };
  const data = sheet as { proficiencies?: unknown; proficienciesAndLanguages?: unknown } | null;
  const boxes = data?.proficiencies;
  const texts = [
    ...(Array.isArray(boxes) ? boxes : [(boxes as { tools?: unknown } | undefined)?.tools]),
    ...(Array.isArray(data?.proficienciesAndLanguages) ? data.proficienciesAndLanguages : []),
  ];
  return texts.some((t) => typeof t === 'string' && named(t)) ? { name: tool, ability, proficient: true } : null;
}
