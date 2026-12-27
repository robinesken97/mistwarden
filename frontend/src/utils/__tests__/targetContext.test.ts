// Added for Mistwarden on 2026-12-14.
import { describe, expect, it } from 'vitest';
import { OPTIONAL_RULE_DEFAULTS } from '../rules/optionalRules';
import { appliesOnTarget, attackSituation, targetContext, tokenDistanceFt, type ContextMap, type ContextToken } from '../rules/targetContext';
import { applyRollMode, targetModeFor } from '../rollModes';
import { tokenSentTo, type MaskableToken } from '../tokenMask';
import type { EffectView } from '@/types/effects';
import { collectModifiers, recklessEffect } from '../rules/effects';
import { TokenLayer } from '@/types';

const tok = (id: string, x: number, y: number, extra: Partial<ContextToken> = {}): ContextToken => ({
  id, position: { x, y }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token' as ContextToken['layer'], ...extra,
});
const map = (tokens: ContextToken[], feetPerSquare = 5): ContextMap => ({ feetPerSquare, diagonalRule: 'flat', tokens });

const rogue = tok('rogue', 0, 0, { disposition: 'friendly' as ContextToken['disposition'] });
const rogueSheet = { classes: [{ name: 'Rogue', level: 3 }] };

describe('distance', () => {
  it('counts squares on a 5 ft map: adjacent 5 ft, one between 10 ft, diagonal as one', () => {
    const m = map([]);
    expect(tokenDistanceFt(rogue, tok('t', 1, 0), m)).toBe(5);
    expect(tokenDistanceFt(rogue, tok('t', 2, 0), m)).toBe(10);
    expect(tokenDistanceFt(rogue, tok('t', 1, 1), m)).toBe(5);
    expect(tokenDistanceFt(rogue, tok('t', 0, 0), m)).toBe(0);
  });

  it('counts the nearest squares of a Large token', () => {
    const big = tok('ogre', 2, 0, { size: { width: 2, height: 2 } });
    expect(tokenDistanceFt(rogue, big, map([]))).toBe(10);
    expect(tokenDistanceFt(tok('r', 4, 1), big, map([]))).toBe(5);
  });

  it('counts squares of the map on a 10 ft map: adjacent is 10 ft, beyond 5 ft', () => {
    const m = map([], 10);
    const half = { width: 0.5, height: 0.5 };
    const a = tok('a', 0, 0, { size: half });
    expect(tokenDistanceFt(a, tok('t', 1, 0, { size: half }), m)).toBe(10);
    expect(tokenDistanceFt(a, tok('t', 0, 0, { size: half }), m)).toBe(0);
    const ctx = targetContext(a, tok('t', 1, 0, { size: half, conditions: ['Prone'] }), m);
    expect(ctx.distanceFt).toBe(10);
    expect(ctx.tags).not.toContain('targetWithin5ft');
    expect(ctx.suggestedMode).toBe('disadvantage');
  });

  it('counts elevation as a third axis', () => {
    expect(tokenDistanceFt(rogue, tok('bat', 1, 0, { elevation: 30 }), map([]))).toBe(30);
  });

  it('follows the alternating diagonal rule', () => {
    expect(tokenDistanceFt(rogue, tok('t', 3, 3), { ...map([]), diagonalRule: 'alternating' })).toBe(20);
  });
});

describe('target conditions', () => {
  it('a prone target within 5 ft gives advantage', () => {
    const ctx = targetContext(rogue, tok('t', 1, 0, { conditions: ['prone'] }), map([]));
    expect(ctx.suggestedMode).toBe('advantage');
    expect(ctx.reasons).toContainEqual({ label: 'Target prone', effect: 'adv' });
    expect(ctx.tags).toContain('targetWithin5ft');
  });

  it('a prone target beyond 5 ft gives disadvantage', () => {
    const ctx = targetContext(rogue, tok('t', 6, 0, { conditions: ['prone'] }), map([]));
    expect(ctx.distanceFt).toBe(30);
    expect(ctx.suggestedMode).toBe('disadvantage');
    expect(ctx.reasons).toContainEqual({ label: 'Target prone', effect: 'dis' });
  });

  it.each(['restrained', 'blinded', 'paralyzed', 'stunned', 'unconscious'])('a %s target gives advantage at any distance', (condition) => {
    const ctx = targetContext(rogue, tok('t', 8, 0, { conditions: [condition[0].toUpperCase() + condition.slice(1)] }), map([]));
    expect(ctx.conditions).toEqual([condition]);
    expect(ctx.suggestedMode).toBe('advantage');
  });

  it('counts a condition the table\'s effects give the target', () => {
    const held: Pick<EffectView, 'effect' | 'targetTokenId'> = {
      targetTokenId: 't',
      effect: { name: 'Hold Person', source: { kind: 'spell', name: 'Hold Person' }, modifiers: [{ kind: 'condition', condition: 'paralyzed' }] },
    };
    const ctx = targetContext(rogue, tok('t', 3, 0), map([]), [held]);
    expect(ctx.conditions).toEqual(['paralyzed']);
    expect(ctx.suggestedMode).toBe('advantage');
    expect(targetContext(rogue, tok('t', 3, 0), map([]), [{ ...held, hidden: true }]).suggestedMode).toBe('normal');
  });

  it('counts what the table\'s effects give attacks on the target: Reckless advantage, Dodging disadvantage', () => {
    const reckless: Pick<EffectView, 'effect' | 'targetCharacterId'> = { targetCharacterId: 'char-barb', effect: recklessEffect('Reckless Attack') };
    const barbarian = tok('t', 1, 0, { characterId: 'char-barb' });
    const ctx = targetContext(rogue, barbarian, map([]), [reckless]);
    expect(ctx.against).toEqual([{ label: 'Target reckless', effect: 'adv' }]);
    expect(ctx.suggestedMode).toBe('advantage');
    const rolled = applyRollMode('1d20+5', 'Dagger Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: 'auto' }, target: { conditions: ctx.conditions, distanceFt: ctx.distanceFt, against: ctx.against } });
    expect(rolled.expression).toBe('2d20kh1+5');
    expect(rolled.purpose).toContain('Target reckless');
    // A pending proposal is not in force yet; a DM-only one is never counted.
    expect(targetContext(rogue, barbarian, map([]), [{ ...reckless, pending: true }]).suggestedMode).toBe('normal');
    expect(targetContext(rogue, barbarian, map([]), [{ ...reckless, hidden: true }]).suggestedMode).toBe('normal');
    const dodging = { targetTokenId: 't', effect: { name: 'Dodging', source: { kind: 'feature' as const, name: 'Dodge' }, modifiers: [{ kind: 'roll' as const, on: { kind: 'attackAgainst' as const }, mode: 'dis' as const }] } };
    expect(targetContext(rogue, tok('t', 1, 0), map([]), [dodging]).suggestedMode).toBe('disadvantage');
  });

  it('the attacker\'s own conditions count as today, and cancel with the target\'s', () => {
    const poisoned = { ...rogue, conditions: ['Poisoned'] };
    expect(targetContext(poisoned, tok('t', 1, 0), map([])).suggestedMode).toBe('disadvantage');
    const ctx = targetContext(poisoned, tok('t', 1, 0, { conditions: ['restrained'] }), map([]));
    expect(ctx.suggestedMode).toBe('normal');
    expect(ctx.reasons.map((r) => r.label)).toEqual(['Poisoned', 'Target restrained']);
  });

  it('reads disposition, creature type and size', () => {
    const ctx = targetContext(rogue, tok('t', 1, 0, { disposition: 'hostile' as ContextToken['disposition'], statBlock: { name: 'Goblin', creatureType: 'Small humanoid (goblinoid), neutral evil' } as unknown as ContextToken['statBlock'] }), map([]));
    expect(ctx).toMatchObject({ disposition: 'hostile', creatureType: 'humanoid', size: 'Small' });
    expect(targetContext(rogue, tok('t', 1, 0, { size: { width: 2, height: 2 } }), map([])).size).toBe('Large');
  });
});

describe('Sneak Attack (appliesOnTarget)', () => {
  const goblin = tok('gob', 2, 0, { disposition: 'hostile' as ContextToken['disposition'] });

  it('applies with advantage', () => {
    const ctx = targetContext(rogue, { ...goblin, conditions: ['restrained'] }, map([rogue, goblin]));
    expect(appliesOnTarget(rogueSheet, ctx)).toEqual([{ feature: 'Sneak Attack', applies: true, reason: 'Advantage' }]);
  });

  it('applies with an ally within 5 ft of the target and no disadvantage', () => {
    const fighter = tok('fighter', 3, 0, { type: 'player' as ContextToken['type'] });
    // Whose sheet it is has to be known: a villain's stands there as a player's kind of token too (utils/tokenSides.ts).
    const near = (sides?: ReadonlyMap<string, 'party' | 'hostile'>) => targetContext(rogue, goblin, { ...map([rogue, goblin, fighter]), sides });
    expect([near(), near(new Map([['fighter', 'hostile']]))].map((c) => c.tags.includes('allyNearTarget'))).toEqual([false, false]);
    const ctx = near(new Map([['fighter', 'party']]));
    expect(ctx.tags).toContain('allyNearTarget');
    expect(appliesOnTarget(rogueSheet, ctx)[0]).toMatchObject({ applies: true, reason: 'Ally within 5 ft of the target' });
  });

  it('does not apply with an ally near but disadvantage', () => {
    const fighter = tok('fighter', 3, 0, { disposition: 'friendly' as ContextToken['disposition'] });
    const ctx = targetContext({ ...rogue, conditions: ['poisoned'] }, goblin, map([rogue, goblin, fighter]));
    expect(appliesOnTarget(rogueSheet, ctx)[0]).toMatchObject({ applies: false, reason: 'Disadvantage' });
  });

  it('does not apply with no ally near: the ally too far, an enemy, an incapacitated ally, the rogue itself', () => {
    const far = tok('far', 5, 0, { disposition: 'friendly' as ContextToken['disposition'] });
    const orc = tok('orc', 3, 0, { disposition: 'hostile' as ContextToken['disposition'] });
    const out = tok('out', 2, 1, { disposition: 'friendly' as ContextToken['disposition'], conditions: ['Unconscious'] });
    const adjacentRogue = { ...rogue, position: { x: 1, y: 0 } };
    const ctx = targetContext(adjacentRogue, goblin, map([adjacentRogue, goblin, far, orc, out]));
    expect(ctx.tags).not.toContain('allyNearTarget');
    expect(appliesOnTarget(rogueSheet, ctx)[0]).toMatchObject({ applies: false });
  });

  it('lists nothing for a sheet without the Rogue class', () => {
    const ctx = targetContext(rogue, { ...goblin, conditions: ['restrained'] }, map([]));
    expect(appliesOnTarget({ classes: [{ name: 'Fighter', level: 3 }] }, ctx)).toEqual([]);
  });
});

describe('privacy: a DM-only condition', () => {
  const gmToken: MaskableToken & ContextToken = {
    id: 'gob', name: 'Goblin', imageUrl: '', rotation: 0, metadata: {}, layer: TokenLayer.TOKEN, visible: true,
    position: { x: 1, y: 0 }, size: { width: 1, height: 1 },
    conditions: ['restrained'], hiddenConditions: ['Restrained'], disposition: 'hostile' as ContextToken['disposition'],
  };

  it('gives no advantage to a player sent the token, and names nothing', () => {
    const sent = tokenSentTo(gmToken, false);
    expect(sent.conditions).toEqual([]);
    const ctx = targetContext(rogue, sent, map([rogue, sent]));
    expect(ctx.suggestedMode).toBe('normal');
    expect(ctx.conditions).toEqual([]);
    expect(JSON.stringify(ctx).toLowerCase()).not.toContain('restrained');
  });

  it('is not counted on the GM\'s client either, so a public roll\'s log cannot name it', () => {
    const ctx = targetContext(rogue, gmToken, map([rogue, gmToken]));
    expect(ctx.suggestedMode).toBe('normal');
    expect(JSON.stringify(ctx).toLowerCase()).not.toContain('restrained');
    const rolled = applyRollMode('1d20+5', 'Dagger Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', target: ctx });
    expect(rolled.purpose.toLowerCase()).not.toContain('restrained');
  });

  it('a hidden effect\'s condition is not counted', () => {
    const view = { targetTokenId: 'gob', hidden: true as const, effect: { name: 'Web', source: { kind: 'spell' as const, name: 'Web' }, modifiers: [{ kind: 'condition' as const, condition: 'restrained' as const }] } };
    expect(targetContext(rogue, { ...gmToken, conditions: [], hiddenConditions: [] }, map([]), [view]).suggestedMode).toBe('normal');
  });
});

describe('conditionsOnRolls', () => {
  const prone = targetContext(rogue, tok('t', 1, 0, { conditions: ['prone'] }), map([]));

  it('auto sets the mode', () => {
    expect(targetModeFor(prone, { conditionsOnRolls: 'auto' })).toMatchObject({ mode: 'advantage', highlight: null });
    expect(targetModeFor(prone, undefined, 'disadvantage').mode).toBe('normal');
    const rolled = applyRollMode('1d20+5', 'Dagger Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: 'auto' }, target: prone });
    expect(rolled.expression).toBe('2d20kh1+5');
    expect(rolled.purpose).toBe('Dagger Attack (Advantage: Target prone)');
  });

  it('suggest highlights the mode only', () => {
    expect(targetModeFor(prone, { conditionsOnRolls: 'suggest' })).toMatchObject({ mode: 'normal', highlight: 'advantage' });
    expect(targetModeFor(prone, { conditionsOnRolls: 'suggest' }, 'advantage').highlight).toBeNull();
    const rolled = applyRollMode('1d20+5', 'Dagger Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: 'suggest' }, target: prone });
    expect(rolled.expression).toBe('1d20+5');
    expect(rolled.ruledMode).toBe('advantage');
  });

  it('manual gives the reason only', () => {
    const m = targetModeFor(prone, { conditionsOnRolls: 'manual' });
    expect(m).toMatchObject({ mode: 'normal', highlight: null });
    expect(m.reasons).toContainEqual({ label: 'Target prone', effect: 'adv' });
    const rolled = applyRollMode('1d20+5', 'Dagger Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: 'manual' }, target: prone });
    expect(rolled).toEqual({ expression: '1d20+5', purpose: 'Dagger Attack', reasons: [{ label: 'Target prone', effect: 'adv' }] });
  });
});

describe("the holder's own attacks while Reckless", () => {
  const sheet = { classes: [{ name: 'Barbarian', level: 2 }] };
  const effects = collectModifiers({ sheet, applied: [recklessEffect('Reckless Attack')] });
  const roll = (conditionsOnRolls: string) => applyRollMode('1d20+5', 'Greatsword Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls }, sheet, effects });

  it('roll with advantage where the campaign counts conditions on rolls (Auto), named in the log', () => {
    const rolled = roll('auto');
    expect(rolled.expression).toBe('2d20kh1+5');
    expect(rolled.purpose).toContain('Reckless Attack');
  });

  it('are only suggested in Suggest, and left to the player By hand', () => {
    expect(roll('suggest')).toMatchObject({ expression: '1d20+5', ruledMode: 'advantage' });
    expect(roll('manual').expression).toBe('1d20+5');
  });
});

describe('the conditions of the scene in a ranged attack', () => {
  const rules = OPTIONAL_RULE_DEFAULTS;
  const bow = { range: { normal: 80, long: 320 } };
  const archer = tok('archer', 0, 0);
  const deer = tok('deer', 4, 0);
  const scene = (shown: boolean | undefined, effects = ['rangedDisadvantage']): ContextMap => ({ ...map([archer, deer]), sceneConditions: [{ label: 'Ashfall', effects, ...(shown !== undefined && { shown }) }] });

  it('gives disadvantage by its label where players know of it: their copy says nothing of shown', () => {
    for (const shown of [true, undefined]) {
      expect(attackSituation(archer, deer, scene(shown), bow, rules)).toMatchObject({ ranged: true, reasons: [{ label: 'Ashfall', effect: 'dis' }], ignored: [] });
    }
  });

  it('is only told to the DM where it is hidden, for the roll names its reasons', () => {
    expect(attackSituation(archer, deer, scene(false), bow, rules)).toMatchObject({ reasons: [], ignored: ['Ashfall would give disadvantage'] });
  });

  it('says nothing of a melee attack, of another effect or beyond long range', () => {
    expect(attackSituation(archer, tok('near', 1, 0), scene(true), { reach: 5 }, rules).reasons).toEqual([]);
    expect(attackSituation(archer, deer, scene(true, ['hotWeather']), bow, rules).reasons).toEqual([]);
    expect(attackSituation(archer, deer, scene(true), { range: { normal: 5, long: 10 } }, rules)).toMatchObject({ outOfRange: expect.any(String), reasons: [] });
  });
});

describe('the size of a creature whose species the caller has', () => {
  const at = (id: string, x: number, extra: object = {}) => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], ...extra }) as ContextToken;
  const size = (extra: object) => targetContext(at('a', 0), at('b', 1, extra), { feetPerSquare: 5, tokens: [] }).size;

  it('is Small for a halfling and a gnome, and its footprint for any other', () => {
    expect([size({ species: 'Lightfoot Halfling' }), size({ species: 'gnome' }), size({ species: 'Dwarf' }), size({})]).toEqual(['Small', 'Small', 'Medium', 'Medium']);
  });

  it('does not count a sleep the token does not show: who is immune to it is not told', () => {
    const effect = (sleep?: true) => ({ targetTokenId: 'b', effect: { name: 'Sleep', source: { kind: 'spell' as const, name: 'Sleep' }, modifiers: [{ kind: 'condition' as const, condition: 'unconscious' as const, ...(sleep && { sleep }) }] } });
    const read = (sleep: true | undefined, conditions: string[]) => targetContext(at('a', 0), at('b', 1, { conditions }), { feetPerSquare: 5, tokens: [] }, [effect(sleep)]).conditions;
    expect([read(true, []), read(true, ['Unconscious']), read(undefined, [])]).toEqual([[], ['unconscious'], ['unconscious']]);
  });
});

describe('a mark on the attacker that hinders it against others', () => {
  const orc = tok('orc', 0, 0);
  const knight = tok('knight', 1, 0, { characterId: 'k' });
  const squire = tok('squire', 0, 1);
  const mark = (when: string[], over: Partial<EffectView> = {}) => ({
    id: 'm', targetTokenId: 'orc', targetCharacterId: null, sourceTokenId: 'knight', sourceCharacterId: 'k', pending: false,
    effect: { name: 'Test Mark', source: { kind: 'feature', name: 'Test Mark' }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'dis', when }] }, ...over,
  }) as unknown as EffectView;
  const against = (target: ContextToken, who: ContextToken, effect: EffectView) => targetContext(orc, target, map([orc, who, squire]), [effect]).reasons;
  const hindered = [{ label: 'Test Mark', effect: 'dis' }];

  it('counts against everyone but who marked it', () => {
    expect(against(squire, knight, mark(['notVsMarker']))).toEqual(hindered);
    expect(against(knight, knight, mark(['notVsMarker']))).toEqual([]);
  });

  it('holds only within 5 feet of one that can act, where the text says so', () => {
    const near = mark(['notVsMarker', 'markerWithin5ft']);
    expect(against(squire, knight, near)).toEqual(hindered);
    expect(against(squire, { ...knight, position: { x: 4, y: 0 } }, near)).toEqual([]);
    expect(against(squire, { ...knight, conditions: ['Stunned'] }, near)).toEqual([]);
  });

  it('from an aura hinders attacks on others than its holder, not the holder\'s own, and never names it', () => {
    const aura = (holder: string) => mark(['notVsMarker'], { sourceTokenId: undefined, sourceCharacterId: undefined, effect: { name: 'Test Pull', source: { kind: 'area', name: 'Test Pull', id: `aura:m:${holder}:g-test-pull` }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'dis', when: ['notVsMarker'] }] } } as Partial<EffectView>);
    expect(against(squire, knight, aura('knight'))).toEqual([{ label: 'In an aura', effect: 'dis' }]);
    expect(against(knight, knight, aura('knight'))).toEqual([]);
    expect(against(squire, knight, aura('orc'))).toEqual([]);
    expect(against(squire, { ...knight, visible: false }, aura('knight'))).toEqual([]);
  });

  it('says nothing where who marked it is unseen, gone, down or not known, or the mark is hidden or waits', () => {
    const m = mark(['notVsMarker']);
    for (const who of [{ ...knight, visible: false }, { ...knight, obscured: true }, { ...knight, conditions: ['Unconscious'] }, { ...knight, id: 'other', characterId: 'x' }]) expect(against(squire, who as ContextToken, m)).toEqual([]);
    for (const over of [{ hidden: true as const }, { pending: true }, { sourceTokenId: undefined, sourceCharacterId: undefined }]) expect(against(squire, knight, mark(['notVsMarker'], over))).toEqual([]);
  });

  it('is counted once in a roll from the sheet the mark is on', () => {
    const m = mark(['notVsMarker']);
    const ctx = targetContext(orc, squire, map([orc, knight, squire]), [m]);
    const own = collectModifiers({ sheet: {}, applied: [m.effect] });
    const { reasons } = applyRollMode('1d20', 'Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', sheet: {}, effects: own, target: { conditions: ctx.conditions, distanceFt: ctx.distanceFt, against: ctx.against } });
    expect(reasons?.filter((r) => r.label.startsWith('Test Mark'))).toEqual(hindered);
  });
});
