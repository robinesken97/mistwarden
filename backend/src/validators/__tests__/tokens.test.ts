import { keptHiddenConditions, validateTokenShapes, withHiddenConditions } from '../tokens';

/**
 * Every field a token carries is checked, not only the JSON-valued ones.
 *
 * The map routes hand-checked a few fields and stored the rest as sent: a
 * player's `position` kept whatever keys arrived beside x and y, `rotation`
 * took any JSON value, and the GM's `visible`, `showHpBar`, `initiative`,
 * `controlledBy` and `characterId` were never typed at all. Whatever was
 * stored then went to every member on each map fetch.
 */
const USER = '5d0d4c6e-7c2b-4f7e-9a1a-3f2c1b0a9e8d';

const ok = (body: Record<string, unknown>) => {
  const result = validateTokenShapes(body);
  if (!result.ok) throw new Error(result.message);
  return result.value;
};
const refused = (body: Record<string, unknown>) => {
  const result = validateTokenShapes(body);
  return result.ok ? null : result.message;
};

describe('validateTokenShapes', () => {
  // Mistwarden, 2026-12-25.
  it('takes what an object is made of, each value within its bounds and nothing else', () => {
    const object = { substance: 'stone', sturdiness: 'resilient', ac: 18, damageThreshold: 10, breakDc: 25, takesAreas: true };
    expect(validateTokenShapes({ object })).toMatchObject({ ok: true, value: { object } });
    expect(validateTokenShapes({ object: null })).toMatchObject({ ok: true, value: { object: null } });
    expect(validateTokenShapes({})).not.toHaveProperty('value.object');
    for (const bad of [{ substance: 'cheese' }, { sturdiness: 'firm' }, { ac: 0 }, { damageThreshold: 101 }, { damageThreshold: -1 }, { breakDc: 0 }, { breakDc: 31 }, { takesAreas: 'yes' }, { hp: 5 }]) {
      expect(validateTokenShapes({ object: { ...object, ...bad } })).toMatchObject({ ok: false, message: expect.stringMatching(/object/) });
    }
  });

  describe('position', () => {
    it('is rebuilt from x and y, so nothing sent alongside them is stored', () => {
      expect(ok({ position: { x: 1, y: 2, junk: 'x'.repeat(2000), nested: { a: [1] } } }).position).toEqual({ x: 1, y: 2 });
    });

    it.each([
      [{ x: '1', y: 2 }],
      [{ x: 1 }],
      [[1, 2]],
      ['1,2'],
      [null],
    ])('refuses %j', (position) => {
      expect(refused({ position })).toMatch(/position/);
    });

    // Whether one may lie between squares is the route's call, from the map
    // and the mover's role (tokenFootprint.e2e.test.ts); the shape takes it.
    it('takes a position between squares', () => {
      expect(ok({ position: { x: 5.5, y: 0.25 } }).position).toEqual({ x: 5.5, y: 0.25 });
    });
  });

  describe('rotation', () => {
    it.each([0, 90, 360])('accepts %d degrees', (rotation) => {
      expect(ok({ rotation }).rotation).toBe(rotation);
    });

    it.each([[-1], [361], ['north'], [{ evil: 'x' }], [null]])('refuses %j', (rotation) => {
      expect(refused({ rotation })).toMatch(/rotation/);
    });
  });

  describe('booleans', () => {
    it('accepts true and false for visible and showHpBar', () => {
      expect(ok({ visible: false, showHpBar: true })).toMatchObject({ visible: false, showHpBar: true });
    });

    // 'false' is the case that matters: a truthy string stored as `visible`
    // showed players a token the GM believed hidden.
    it.each([['visible', 'false'], ['visible', 1], ['showHpBar', 'no'], ['showHpBar', null]])(
      'refuses %s = %j', (field, value) => {
        expect(refused({ [field]: value })).toMatch(new RegExp(field));
      }
    );
  });

  describe('ids', () => {
    it.each(['controlledBy', 'characterId', 'creatureTemplateId'])('%s takes a UUID or null', (field) => {
      expect(ok({ [field]: USER })[field as 'controlledBy']).toBe(USER);
      expect(ok({ [field]: null })[field as 'controlledBy']).toBeNull();
    });

    it.each([
      ['controlledBy', { $ne: null }],
      ['characterId', ['x']],
      ['creatureTemplateId', 'not-a-uuid'],
      ['controlledBy', ''],
    ])('refuses %s = %j', (field, value) => {
      expect(refused({ [field]: value })).toMatch(new RegExp(field));
    });
  });

  describe('initiative', () => {
    it('takes a number or null', () => {
      expect(ok({ initiative: 17 }).initiative).toBe(17);
      expect(ok({ initiative: null }).initiative).toBeNull();
    });

    it.each([['abc'], [{ value: 3 }], [[17]]])('refuses %j', (initiative) => {
      expect(refused({ initiative })).toMatch(/initiative/);
    });
  });

  describe('text', () => {
    it('takes a name, notes and an image address as strings', () => {
      expect(ok({ name: 'Goblin', notes: 'sneaky', imageUrl: '/api/assets/tokens/x' })).toMatchObject({
        name: 'Goblin', notes: 'sneaky', imageUrl: '/api/assets/tokens/x',
      });
    });

    it.each([
      ['an object', 'name', { evil: true }],
      ['201 characters', 'name', 'x'.repeat(201)],
      ['an array', 'notes', ['x']],
      ['5001 characters', 'notes', 'x'.repeat(5001)],
      ['an object', 'imageUrl', { src: 'x' }],
    ])('refuses %s as %s', (_what, field, value) => {
      expect(refused({ [field]: value })).toMatch(new RegExp(field));
    });
  });

  it('checks only what the payload carries', () => {
    expect(ok({})).toEqual({ hp: undefined, statBlock: undefined, sightRadius: undefined });
  });
});

describe('DM-only conditions (Mistwarden, 2026-12-13)', () => {
  it('keeps only those the token carries, and none on a token bound to a character', () => {
    expect(keptHiddenConditions(['Baned', 'Hasted'], ['Poisoned', 'baned '], null)).toEqual(['Baned']);
    expect(keptHiddenConditions(['Baned'], ['Baned'], 'char-1')).toEqual([]);
    expect(keptHiddenConditions(undefined, ['Baned'], null)).toEqual([]);
  });

  it('puts back the DM-only conditions a player\'s list could not hold', () => {
    const current = { conditions: ['Poisoned', 'Baned'], hiddenConditions: ['Baned'] };
    expect(withHiddenConditions(['Poisoned', 'Prone'], current)).toEqual(['Poisoned', 'Prone', 'Baned']);
    expect(withHiddenConditions([], current)).toEqual(['Baned']);
    expect(withHiddenConditions(['baned'], current)).toEqual(['baned']);
  });

  it('takes blindsight and truesight in squares like darkvision, and the two sense flags as booleans', () => {
    expect(validateTokenShapes({ blindsightRadius: 6, truesightRadius: 12.5, seesInvisible: true, ignoresMagicalDarkness: false }))
      .toMatchObject({ ok: true, value: { blindsightRadius: 6, truesightRadius: 12.5, seesInvisible: true, ignoresMagicalDarkness: false } });
    expect(validateTokenShapes({ blindsightRadius: null })).toMatchObject({ ok: true, value: { blindsightRadius: null } });
    for (const bad of [{ blindsightRadius: -1 }, { truesightRadius: 201 }, { blindsightRadius: '6' }, { seesInvisible: 'yes' }, { ignoresMagicalDarkness: 1 }]) {
      expect(validateTokenShapes(bad).ok).toBe(false);
    }
  });

  it('takes a height in whole feet, 0 or more', () => {
    expect(validateTokenShapes({ elevation: 30 })).toMatchObject({ ok: true, value: { elevation: 30 } });
    expect(validateTokenShapes({ elevation: -5 }).ok).toBe(false);
    expect(validateTokenShapes({ elevation: 2.5 }).ok).toBe(false);
  });
});

describe('the spell that summoned a token (Mistwarden, 2026-12-25)', () => {
  const summon = { casterCharacterId: '3b0f1c1e-6f0e-4b52-9d8d-0a1b2c3d4e5f', spell: 'Conjure Animals', concentration: true };

  it('takes who cast what, trims the name, and null for none', () => {
    const full = { ...summon, casterTokenId: 'tok-1', slotLevel: 5, rounds: 600 };
    expect(validateTokenShapes({ summon: { ...full, spell: ' Conjure Animals ' } })).toMatchObject({ ok: true, value: { summon: full } });
    expect(validateTokenShapes({ summon: null })).toMatchObject({ ok: true, value: { summon: null } });
    expect(validateTokenShapes({})).not.toHaveProperty('value.summon');
  });

  it('takes the fields the server stores, which a copy of a token sends back', () => {
    expect(validateTokenShapes({ summon: { ...summon, casterTokenId: null, slotLevel: null, effectId: null, castAt: null, released: true } }).ok).toBe(true);
  });

  it.each([
    ['no caster', { casterCharacterId: undefined }], ['a caster that is no id', { casterCharacterId: 'someone' }], ['no spell', { spell: ' ' }], ['a long name', { spell: 'x'.repeat(101) }],
    ['slot 0', { slotLevel: 0 }], ['slot 10', { slotLevel: 10 }], ['half a slot', { slotLevel: 1.5 }], ['a word for concentration', { concentration: 'yes' }],
    ['no rounds left', { rounds: 0 }], ['too many rounds', { rounds: 14401 }], ['a field it does not know', { note: 'x' }],
  ])('refuses %s', (_what, change) => {
    expect(validateTokenShapes({ summon: { ...summon, ...change } })).toMatchObject({ ok: false, message: expect.stringMatching(/summon/) });
  });

  it.each([['x'], [[summon]], [true]])('refuses %j', (value) => {
    expect(validateTokenShapes({ summon: value }).ok).toBe(false);
  });
});
