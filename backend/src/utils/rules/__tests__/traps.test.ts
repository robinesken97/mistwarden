import { meetsDc, noticesTrap, sensedLine, trapChecks, trapNature } from '../traps';

describe('who notices a trap in passing', () => {
  it('a passive Perception at the DC does: a tie notices', () => {
    expect([14, 15, 16].map((passive) => noticesTrap({ passive, light: 'clear' }, 15))).toEqual([false, true, true]);
    expect([14, 15].map((total) => meetsDc(total, 15))).toEqual([false, true]);
  });
  it('is unknown, never no, without a passive, without a DC or where the square is not seen', () => {
    expect(noticesTrap({ passive: null, light: 'clear' }, 15)).toBeNull();
    expect(noticesTrap({ passive: 20, light: 'clear' }, null)).toBeNull();
    expect(noticesTrap({ passive: 5, light: 'dark' }, 15)).toBeNull();
  });
  it('is never one that is unaware of its surroundings', () => {
    expect(noticesTrap({ passive: 30, light: 'clear', unaware: true }, 1)).toBe(false);
    expect(noticesTrap({ passive: null, light: 'dark', unaware: true }, 1)).toBe(false);
  });
});

describe('what is said of a trap', () => {
  it('Arcana serves for a magic trap only', () => {
    expect(trapChecks(true).join()).toMatch(/Arcana/);
    for (const plain of [false, null, undefined]) expect(trapChecks(plain).join()).not.toMatch(/Arcana/);
  });
  it('its nature is its damage, else its condition, else magic', () => {
    expect(trapNature({ damage: '4d10', damageType: 'fire', condition: 'prone', magical: true })).toBe('fire damage');
    expect(trapNature({ condition: 'restrained', magical: true })).toBe('restrained');
    expect([{ magical: true }, { storedSpellName: 'Hold Person' }, { spellId: 's' }].map(trapNature)).toEqual(['magic', 'magic', 'magic']);
    expect([{ damage: '1d6' }, {}].map(trapNature)).toEqual(['damage', 'danger']);
  });
  it('a second kind of damage, a condition no save prevents and attack rolls are read too', () => {
    expect(trapNature({ damage: '1', extraDamage: '2d10', extraDamageType: 'poison' })).toBe('poison damage');
    expect(trapNature({ conditionAlways: 'restrained', condition: 'prone' })).toBe('restrained');
    expect([{ attack: { bonus: 8 } }, { attack: { bonus: 8 }, extraDamage: '3' }].map(trapNature)).toEqual(['attack', 'damage']);
  });
  it('the line names each nature once, and neither count nor place', () => {
    expect(sensedLine(['magic', 'fire damage', 'magic'])).toBe('You sense the presence of a trap: fire damage, magic.');
    expect(sensedLine([])).toBe('You sense no trap.');
  });
});
