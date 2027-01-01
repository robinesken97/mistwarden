// Added for Mistwarden on 2027-01-01.
/** The optional initiative variants (rules/initiative.ts) and the order of a second turn in the first round. */
import { hasSecondTurn, initiativeSide, resolveCharacterInitiative, resolveStatBlockInitiative, speedFactorTerms, toFirstTurn, toSecondTurn, type SecondTurnEntry } from '../initiative';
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
    expect(held('Heavy Crossbow')).toMatchObject({ expression: '1d20-6' });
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
});
