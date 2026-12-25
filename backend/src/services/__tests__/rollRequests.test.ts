/** The rules of the DM's roll requests that need no database (services/rollRequests.ts, validators/rollRequests.ts). */

import { blockCheckBonus, checkLabel, groupVerdict } from '../rollRequests';
import { CheckAnswerSchema, CheckRequestSchema } from '../../validators/rollRequests';

describe('groupVerdict (SRD 5.1, Group Checks)', () => {
  it.each([[1, 1, 'success'], [1, 0, 'failure'], [3, 1, 'failure'], [3, 2, 'success'], [4, 1, 'failure'], [4, 2, 'success'], [5, 2, 'failure'], [5, 3, 'success']])(
    'of %i asked, %i succeed: %s', (asked, successes, verdict) => expect(groupVerdict(asked, successes)).toBe(verdict));
});

describe('blockCheckBonus', () => {
  const block = { abilities: { str: 18, dex: 14, cha: 8 }, skills: { intimidation: 3, 'Sleight of Hand': 6 } };
  it('takes the listed total for the skill\'s own ability', () => {
    expect(blockCheckBonus(block, 'cha', 'intimidation')).toBe(3);
    expect(blockCheckBonus(block, 'dex', 'sleightOfHand')).toBe(6);
  });
  it('puts another ability\'s modifier in the place of the skill\'s own', () => {
    // 3 listed, Charisma 8 (-1) out, Strength 18 (+4) in.
    expect(blockCheckBonus(block, 'str', 'intimidation')).toBe(8);
  });
  it('takes the plain ability modifier where the skill is not listed, and for an ability check', () => {
    expect(blockCheckBonus(block, 'dex', 'stealth')).toBe(2);
    expect(blockCheckBonus(block, 'str', 'stealth')).toBe(4);
    expect(blockCheckBonus(block, 'cha')).toBe(-1);
  });
  it('reads a bonus kept as text, and skills kept as one text', () => {
    expect(blockCheckBonus({ ...block, skills: { stealth: '+6' } }, 'dex', 'stealth')).toBe(6);
    expect(blockCheckBonus({ ...block, skills: 'Sleight of Hand +5, Stealth +6' }, 'str', 'sleightOfHand')).toBe(7);
  });
  it('is null where the scores it needs are not there', () => {
    expect(blockCheckBonus(block, 'wis', 'perception')).toBeNull();
    expect(blockCheckBonus({ skills: { stealth: 5 } }, 'str', 'stealth')).toBeNull();
    expect(blockCheckBonus(undefined, 'str')).toBeNull();
  });
});

it('names the ability and the skill', () => {
  expect(checkLabel({ kind: 'skill', ability: 'str', skill: 'intimidation' })).toBe('Strength (Intimidation) Check');
  expect(checkLabel({ kind: 'ability', ability: 'wis' })).toBe('Wisdom Check');
  expect(checkLabel({ kind: 'save', ability: 'dex' })).toBe('Dexterity Save');
});

describe('the payloads', () => {
  const asks = (over: object) => CheckRequestSchema.safeParse({ targets: [{ characterId: 'a' }], check: { kind: 'ability', ability: 'wis' }, ...over }).success;
  it('take the three kinds of check, and a DC to show only where there is one', () => {
    expect(asks({})).toBe(true);
    expect(asks({ check: { kind: 'skill', skill: 'stealth' } })).toBe(true);
    expect(asks({ check: { kind: 'skill', skill: 'juggling' } })).toBe(false);
    expect(asks({ check: { kind: 'save' } })).toBe(false);
    expect(asks({ check: { kind: 'ability', ability: 'wis', skill: 'stealth' } })).toBe(false);
    expect(asks({ showDc: true })).toBe(false);
    expect(asks({ showDc: true, dc: 15 })).toBe(true);
    expect(asks({ targets: [] })).toBe(false);
  });
  it('take a d20 from 1 to 20, without a mode', () => {
    const answers = (over: object) => CheckAnswerSchema.safeParse({ requestId: 'r', creatureId: 'c', ...over }).success;
    expect([0, 1, 20, 21, 10.5].map((face) => answers({ face }))).toEqual([false, true, true, false, false]);
    expect(answers({ mode: 'advantage' })).toBe(true);
    expect(answers({ face: 12, mode: 'advantage' })).toBe(false);
  });
});
