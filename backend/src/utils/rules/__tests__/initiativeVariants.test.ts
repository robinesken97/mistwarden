// Added for Mistwarden on 2027-01-01.
/** The optional initiative variants (rules/initiative.ts) and the order of a second turn in the first round. */
import { hasSecondTurn, initiativeSide, resolveCharacterInitiative, resolveStatBlockInitiative, setInitiativeValue, speedFactorTerms, toFirstTurn, toSecondTurn, type SecondTurnEntry } from '../initiative';
import { tableRulesOf } from '../tableRules';

const s = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (extra: Record<string, unknown> = {}) => ({ stats: { dexterity: s(16) }, ...extra });
const under = (initiativeVariant: string) => ({ rules: { initiativeVariant } });

describe('initiative variants', () => {
  it('is the SRD d20 unless a campaign says otherwise', () => {
    expect(tableRulesOf({}).initiativeVariant).toBe('standard');
    expect(tableRulesOf({ initiativeVariant: 'nonsense' }).initiativeVariant).toBe('standard');
    expect(resolveCharacterInitiative('FIFTH_EDITION', sheet(), { rules: {} })).toMatchObject({ kind: 'roll', expression: '1d20+3' });
  });

  it('fixed score: 10 plus the modifier, 5 more with advantage and less with disadvantage, nothing rolled', () => {
    const value = (data: unknown, tokenConditions: string[] = []) => resolveCharacterInitiative('FIFTH_EDITION', data, { ...under('fixed'), tokenConditions });
    expect(value(sheet())).toEqual({ kind: 'fixed', value: 13, label: 'Score 13' });
    expect(value(sheet({ initiativeAdvantage: true }))).toMatchObject({ value: 18 });
    expect(value(sheet(), ['poisoned'])).toMatchObject({ value: 8 });
    expect(resolveStatBlockInitiative('FIFTH_EDITION', { abilities: { dex: 14 } }, under('fixed'))).toMatchObject({ kind: 'fixed', value: 12 });
  });

  it('side: a plain d20 for anyone', () => {
    expect(resolveCharacterInitiative('FIFTH_EDITION', sheet({ initiativeAdvantage: true }), under('side'))).toMatchObject({ expression: '1d20' });
    expect(initiativeSide({ type: 'player' })).toBe('party');
    expect(initiativeSide({ type: 'npc', disposition: 'friendly' })).toBe('party');
    expect(initiativeSide({ type: 'npc', disposition: 'neutral' })).toBe('others');
  });

  it('speed factor: size and the held weapon count', () => {
    const terms = (size: string | null, properties: string[]) => speedFactorTerms(size, properties).reduce((sum, t) => sum + t.amount, 0);
    expect(terms('Medium', [])).toBe(0);
    expect(terms('Huge', ['heavy', 'two-handed'])).toBe(-9);
    expect(terms('Small', ['finesse', 'light'])).toBe(4);
    const held = (name: string) => resolveCharacterInitiative('FIFTH_EDITION', sheet({ inventory: [{ name, equipped: true }] }), under('speedFactor'));
    expect(held('Dagger')).toMatchObject({ expression: '1d20+5' });
    // A ranged weapon counts for loading alone, a melee one never for it.
    expect(held('Heavy Crossbow')).toMatchObject({ expression: '1d20-2' });
    expect(held('Longbow')).toMatchObject({ expression: '1d20+3' });
    expect(held('Greatsword')).toMatchObject({ expression: '1d20-1' });
    expect(resolveStatBlockInitiative('FIFTH_EDITION', { creatureType: 'Large beast', abilities: { dex: 10 } }, under('speedFactor'))).toMatchObject({ expression: '1d20-2' });
  });
});

describe('a second turn in the first round', () => {
  const entry = (tokenId: string, initiative: number, secondTurn?: SecondTurnEntry['secondTurn']): SecondTurnEntry => ({ tokenId, initiative, ...(secondTurn && { secondTurn }) });
  const ids = (order: SecondTurnEntry[]) => order.map((c) => `${c.tokenId} ${c.initiative}`);

  it('is Thief\'s Reflexes\' alone', () => {
    const rogue = (name: string) => ({ classes: [{ name: 'Rogue', level: 17 }], featuresAndTraits: [{ name }] });
    expect(hasSecondTurn(rogue("Thief's Reflexes"))).toBe(true);
    expect(hasSecondTurn(rogue('Evasion'))).toBe(false);
  });

  it('stands at initiative minus 10, and comes back', () => {
    const order = [entry('thief', 18, { first: 18 }), entry('orc', 12), entry('ogre', 8), entry('bat', 2)];
    const second = toSecondTurn(order, 'thief');
    // After whoever has as much.
    expect(ids(second)).toEqual(['orc 12', 'ogre 8', 'thief 8', 'bat 2']);
    expect(ids(toFirstTurn(second, 'thief'))).toEqual(['thief 18', 'orc 12', 'ogre 8', 'bat 2']);
  });

  it('finds its place from where it stands, so an order sorted by hand keeps everyone\'s turn', () => {
    const order = [entry('orc', 3), entry('thief', 18, { first: 18 }), entry('ogre', 20), entry('bat', 2)];
    const second = toSecondTurn(order, 'thief');
    expect(ids(second)).toEqual(['orc 3', 'ogre 20', 'thief 8', 'bat 2']);
    expect(ids(toFirstTurn(second, 'thief'))).toEqual(['orc 3', 'thief 18', 'ogre 20', 'bat 2']);
  });

  it('comes back to its exact place among equals, two of them too', () => {
    const order = [entry('orc', 18), entry('a', 18, { first: 18 }), entry('b', 18, { first: 18 }), entry('ogre', 18)];
    const moved = toSecondTurn(toSecondTurn(order, 'a'), 'b');
    expect(moved.map((c) => c.tokenId)).toEqual(['orc', 'ogre', 'a', 'b']);
    for (const back of [['a', 'b'], ['b', 'a']]) {
      const copy = moved.map((c) => ({ ...c, ...(c.secondTurn && { secondTurn: { ...c.secondTurn } }) }));
      expect(toFirstTurn(toFirstTurn(copy, back[0]), back[1]).map((c) => c.tokenId)).toEqual(['orc', 'a', 'b', 'ogre']);
    }
  });

  it('comes back behind one that joined since with a higher value', () => {
    const second = toSecondTurn([entry('orc', 20), entry('thief', 15, { first: 15 }), entry('bat', 2)], 'thief');
    const joined = [second[0], entry('new', 18), ...second.slice(1)];
    expect(toFirstTurn(joined, 'thief').map((c) => c.tokenId)).toEqual(['orc', 'new', 'thief', 'bat']);
  });

  it('keeps the first turn\'s value in step with a new one, the second 10 below', () => {
    const thief: SecondTurnEntry = { tokenId: 'thief', initiative: 8, secondTurn: { first: 18, now: true } };
    setInitiativeValue(thief, 14);
    expect(thief).toMatchObject({ initiative: 4, secondTurn: { first: 14 } });
    setInitiativeValue(thief, null);
    expect(thief).toEqual({ tokenId: 'thief', initiative: null });
  });
});
