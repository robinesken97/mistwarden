// Added for Mistwarden on 2026-12-25.
import fs from 'fs';
import path from 'path';
import { castingRounds, sameSpell } from '../castingTime';

const root = path.resolve(__dirname, '../../../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('castingTime', () => {
  it('is the same file on the server and the client', () => {
    expect(read('frontend/src/utils/rules/castingTime.ts')).toBe(read('backend/src/utils/rules/castingTime.ts'));
  });

  it.each([['1 minute', 10], ['10 minutes', 100], ['1 hour', 600], ['8 hours', 4800], ['1 Minute', 10]])('%s takes the action of %i turns', (time, rounds) => {
    expect(castingRounds(time)).toBe(rounds);
  });

  it.each(['1 action', '1 bonus action', '1 reaction, which you take when you fall', '', null, 'Special'])('%s takes no turns in a row', (time) => {
    expect(castingRounds(time)).toBeNull();
  });

  it('takes 10 minutes more as a ritual', () => {
    expect([castingRounds('1 action', true), castingRounds('1 minute', true)]).toEqual([100, 110]);
  });

  it('knows a spell again by its id where both have one, else by its name in any case', () => {
    expect(sameSpell({ id: 'a', name: 'Slow Rite' }, { id: 'a', name: 'My Rite' })).toBe(true);
    expect(sameSpell({ id: 'a', name: 'Slow Rite' }, { id: 'b', name: 'Slow Rite' })).toBe(false);
    expect(sameSpell({ id: 'a', name: 'Slow Rite' }, { name: ' slow rite' })).toBe(true);
    expect(sameSpell({ name: 'Slow Rite' }, { name: 'My Rite' })).toBe(false);
  });
});
