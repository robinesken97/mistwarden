// Added for Mistwarden on 2027-01-02.
/** A tool as a skill of a 5E sheet, as the server reads it (backend services/toolChecks.ts toolSkill): its own entry where it is proficient, else the Tools box or the proficiency lists. */
import { readCustomSkills, type FifthEditionAbilityName, type FifthEditionCustomSkill } from '@/utils/rules/fifthEdition';

export const THIEVES_TOOLS = "Thieves' Tools";
const THIEVES = /thie(?:f|ves)['’]?s?['’]? tools/i;

export function toolSkill(sheet: unknown, tool: string, ability: FifthEditionAbilityName): FifthEditionCustomSkill {
  const plain = (text: string) => ` ${text.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const named = (text: string) => (THIEVES.test(tool) ? THIEVES.test(text) : plain(text).includes(plain(tool)));
  const own = readCustomSkills(sheet).find((s) => named(s.name) && (s.proficient || s.expertise));
  if (own) return { ...own, ability };
  const data = sheet as { proficiencies?: unknown; proficienciesAndLanguages?: unknown } | null;
  const boxes = data?.proficiencies;
  const texts: unknown[] = [
    ...(Array.isArray(boxes) ? boxes : [(boxes as { tools?: unknown } | undefined)?.tools]),
    ...(Array.isArray(data?.proficienciesAndLanguages) ? data.proficienciesAndLanguages : []),
  ];
  return { name: tool, ability, proficient: texts.some((t) => typeof t === 'string' && named(t)) };
}
