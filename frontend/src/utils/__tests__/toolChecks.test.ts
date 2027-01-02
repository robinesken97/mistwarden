// Added for Mistwarden on 2027-01-02.
import { expect, it } from 'vitest';
import { THIEVES_TOOLS, toolSkill } from '../toolChecks';

it.each([
  ['the Tools box', { proficiencies: { tools: 'Thieves’ tools, dice set' } }, true],
  ['the proficiency list', { proficienciesAndLanguages: ['Common', "Thieves' Tools"] }, true],
  ['nothing', { proficiencies: { tools: "Smith's tools" } }, false],
  ['no sheet', null, false],
])('reads proficiency with thieves\' tools from %s', (_, sheet, proficient) => {
  expect(toolSkill(sheet, THIEVES_TOOLS, 'dexterity')).toMatchObject({ ability: 'dexterity', proficient });
});
