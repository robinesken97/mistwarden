// Added for Mistwarden on 2027-01-01.
/** An item whose magic only some can use (effects/itemGate.ts). Invented items. */

import { gateRefusal } from '../effects/itemGate';
import { collectModifiers, collectTriggers } from '../effects/evaluate';
import { effectSchema } from '../../../validators/effects';
import type { Modifier } from '../effects/model';

const gate = (over: object) => ({ kind: 'itemGate', ...over }) as Modifier;
const row = (over: object, more: object = {}) => ({
  name: 'Ember Rod', equipped: true, ...more,
  effects: [
    { name: 'Ember Rod', source: { kind: 'item', name: 'Ember Rod' }, modifiers: [{ kind: 'bonus', target: 'spellAttack', amount: 1 }], trigger: { on: 'hit', action: { heal: 1 } } },
    { name: 'Ember Rod', source: { kind: 'item', name: 'Ember Rod' }, modifiers: [gate(over)] },
  ],
});
const sheet = (classes: Array<{ name: string; level: number }>, over: object, more: object = {}, extra: object = {}) => ({ classes, level: classes.reduce((n, c) => n + c.level, 0), inventory: [row(over, more)], ...extra });
const counts = (data: object) => [collectModifiers({ sheet: data }).some((m) => m.source.name === 'Ember Rod'), collectTriggers({ sheet: data }, 'hit').length > 0];
const why = (data: { inventory: object[] }) => gateRefusal(data, data.inventory[0]);

describe('an item for some holders alone', () => {
  it('works for one of its classes and does nothing for another', () => {
    const mixed = [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2 }];
    expect(counts(sheet(mixed, { classes: ['wizard', 'sorcerer'] }))).toEqual([true, true]);
    const fighter = sheet([{ name: 'Fighter', level: 5 }], { classes: ['Wizard', 'Sorcerer'] });
    expect([counts(fighter), why(fighter)]).toEqual([[false, false], 'Ember Rod is for a Wizard or Sorcerer']);
  });

  it('asks for a level, of its classes where it names any', () => {
    const mixed = [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2 }];
    expect(why(sheet(mixed, { level: 5 }))).toBeNull();
    expect(why(sheet(mixed, { level: 6 }))).toBe('Ember Rod needs level 6');
    expect(why(sheet(mixed, { classes: ['Wizard'], level: 3 }))).toBe('Ember Rod is for a Wizard of level 3 or higher');
  });

  it('asks for attunement', () => {
    const mage = [{ name: 'Wizard', level: 1 }];
    expect(why(sheet(mage, { attuned: true }, { requiresAttunement: true }))).toBe('Ember Rod needs attunement');
    expect(why(sheet(mage, { attuned: true }, { requiresAttunement: true, attuned: true }))).toBeNull();
  });

  it('is open to a thief with Use Magic Device, attunement aside', () => {
    const thief = { features: [{ name: 'Use Magic Device' }] };
    expect(why(sheet([{ name: 'Rogue', level: 13 }], { classes: ['Wizard'], level: 15 }, {}, thief))).toBeNull();
    expect(why(sheet([{ name: 'Rogue', level: 13 }], { attuned: true }, {}, thief))).toBe('Ember Rod needs attunement');
  });

  it('leaves the armor itself alone, and is stored only with something to ask', () => {
    const plate = { ...row({ classes: ['Paladin'] }), name: 'Chain Mail', armor: { kind: 'heavy', base: 16 } };
    expect(collectModifiers({ sheet: { classes: [{ name: 'Wizard', level: 1 }], inventory: [plate] } }).some((m) => m.source.name.startsWith('Chain Mail'))).toBe(true);
    const stored = (m: object) => effectSchema.safeParse({ name: 'x', source: { kind: 'item', name: 'x' }, modifiers: [gate(m)] }).success;
    expect([stored({ level: 3 }), stored({ classes: ['Wizard'], attuned: true }), stored({}), stored({ level: 21 }), stored({ classes: [] })]).toEqual([true, true, false, false, false]);
  });
});
