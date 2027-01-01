// Added for Mistwarden on 2026-12-25.
/**
 * What water and sight give an attack (rules/targetContext.ts attackSituation, AttackSurroundings), the weapon it is made
 * with (rules/attackAutomation.ts attackerWeapon), and the conditions an effect against its holder waits for. The twins
 * are compared by src/__tests__/keepInStep.test.ts. SRD 5.1: Underwater Combat, Unseen Attackers and Targets.
 */
import { attackReach } from '../effects/attacks';
import type { Effect, When } from '../effects/model';
import { OPTIONAL_RULE_DEFAULTS } from '../optionalRules';
import { TABLE_RULE_DEFAULTS } from '../tableRules';
import { moveIsSlowed, moveMultiplier } from '../../movementCost';
import { rollModeFor } from '../fifthEdition';
import { attackOutcome, attackerWeapon } from '../attackAutomation';
import { attackSituation, targetContext, targetReasons, withSituation, type AttackSurroundings, type ContextArea, type ContextEffect, type ContextMap, type ContextToken } from '../targetContext';
import { auraGrantEffect, type Side } from '../effects/aura';

const tok = (id: string, x: number, extra: Partial<ContextToken> = {}): ContextToken => ({
  id, position: { x, y: 10 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token', type: 'npc', ...extra,
});
const hero = (extra: Partial<ContextToken> = {}) => tok('hero', 2, { controlledBy: 'ana', characterId: 'c', type: 'player', disposition: 'friendly', ...extra });
const orc = (x = 3, extra: Partial<ContextToken> = {}) => tok('orc', x, { disposition: 'hostile', ...extra });
const board = (...tokens: ContextToken[]): ContextMap => ({ feetPerSquare: 5, diagonalRule: 'flat', width: 60, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, tokens });
/** A sphere of `sizeFt` around the centre of square (x, 10). */
const area = (x: number, sizeFt: number, extra: Partial<ContextArea> = {}): ContextArea => ({
  shape: 'sphere', anchorX: (x + 0.5) * 50, anchorY: 9.5 * 50, angle: 0, sizeFt, widthFt: null, exact: true, element: 'none', effect: 'none', audience: 'ALL', kind: 'area', spellId: null, followTokenId: null, ...extra,
});
const water = (extra: Partial<ContextArea> = {}) => area(2, 10, { element: 'water', ...extra });
const darkness = (x: number, extra: Partial<ContextArea> = {}) => area(x, 5, { effect: 'magicalDarkness', spellId: 'darkness', ...extra });

const SWORD = attackReach({ range: 5, properties: [] });
const TRIDENT = attackReach({ range: 5, properties: ['thrown (20/60)'] });
const LONGBOW = attackReach({ range: 150, properties: ['range 150/600'] });
const CROSSBOW = attackReach({ range: 80, properties: ['range 80/320'] });

const situation = (attacker: ContextToken, target: ContextToken, attack: Parameters<typeof attackSituation>[3], around: Partial<AttackSurroundings>) =>
  attackSituation(attacker, target, board(attacker, target), attack, OPTIONAL_RULE_DEFAULTS, { areas: [], weapon: null, ...around });
const reasons = (...args: Parameters<typeof situation>) => situation(...args).reasons.map((r) => `${r.label}:${r.effect}`);

const effect = (name: string, modifiers: Effect['modifiers'] = []): Effect => ({ name, source: { kind: 'spell', name }, modifiers });
const on = (target: string, e: Effect, extra: Partial<ContextEffect> = {}): ContextEffect => ({ effect: e, targetTokenId: target, ...extra });

describe('an attack under water', () => {
  const swims = { moving: 'swim' as const };
  const weapon = (name: string, swimSpeedFt: number | null = 0) => ({ name, swimSpeedFt });

  it.each([
    ['a longsword without a swimming speed', SWORD, 3, weapon('Longsword'), ['No swimming speed underwater:dis']],
    ['a longsword with one', SWORD, 3, weapon('Longsword', 30), []],
    ['a longsword of a form whose speed is unknown', SWORD, 3, weapon('Longsword', null), []],
    ['a trident', TRIDENT, 3, weapon('Trident'), []],
    ['a thrown trident in normal range', TRIDENT, 6, weapon('Trident'), []],
    ['a thrown trident beyond it', TRIDENT, 10, weapon('Trident'), ['Beyond normal range underwater:fail']],
    ['a longbow in normal range', LONGBOW, 20, weapon('Longbow'), ['Ranged weapon underwater:dis']],
    ['a longbow beyond it', LONGBOW, 40, weapon('Longbow', 30), ['Beyond normal range underwater:fail']],
    ['a light crossbow in normal range', CROSSBOW, 10, weapon('Light Crossbow'), []],
    ['a spell attack', SWORD, 3, null, []],
  ])('%s', (_name, attack, x, by, expected) => {
    expect(reasons(hero(), orc(x), attack, { ...swims, weapon: by })).toEqual(expected);
  });

  it('says nothing more of a target out of long range', () => {
    const s = situation(hero(), orc(20), TRIDENT, { ...swims, weapon: weapon('Trident') });
    expect(s.outOfRange).not.toBeNull();
    expect(s.reasons).toEqual([]);
  });

  it('counts swimming and an area of water the table sees, and nothing else', () => {
    const by = { weapon: weapon('Longsword') };
    const wet = ['No swimming speed underwater:dis'];
    expect(reasons(hero(), orc(), SWORD, by)).toEqual([]);
    expect(reasons(hero(), orc(), SWORD, { ...by, moving: 'climb' })).toEqual([]);
    expect(reasons(hero(), orc(), SWORD, { ...by, areas: [water()] })).toEqual(wet);
    // Above it, beside it, a spell's splash, one only the DM knows of, a trigger, another element, one that follows a token.
    expect(reasons(hero({ elevation: 10 }), orc(3, { elevation: 10 }), SWORD, { ...by, areas: [water()] })).toEqual([]);
    for (const other of [{ anchorX: 1500 }, { spellId: 's' }, { audience: 'GM' }, { hiddenFromPlayers: true }, { kind: 'trigger' }, { element: 'cold' }, { followTokenId: 'hero' }]) {
      expect(reasons(hero(), orc(), SWORD, { ...by, areas: [water(other)] })).toEqual([]);
    }
  });

  it('is the attacker\'s: a target in the water hinders no one on the shore', () => {
    expect(reasons(hero(), orc(8), LONGBOW, { weapon: weapon('Longbow'), areas: [water({ anchorX: 8.5 * 50, sizeFt: 5 })] })).toEqual([]);
  });

  it('does nothing while the table plays without it, and nothing for a caller that says nothing', () => {
    expect(reasons(hero(), orc(), SWORD, { ...swims, weapon: weapon('Longsword'), rules: { ...TABLE_RULE_DEFAULTS, waterCombat: false } })).toEqual([]);
    expect(attackSituation(hero(), orc(), board(hero(), orc()), SWORD, OPTIONAL_RULE_DEFAULTS).reasons).toEqual([]);
  });

  it('logged as 0, hits nothing', () => {
    expect(attackOutcome(0, null, null)).toBe('miss');
  });
});

describe('the weapon of an attack', () => {
  const sheet = (more: object = {}) => ({ stats: { strength: { score: 14 } }, speed: 30, inventory: [{ name: 'Trident of Fish Command', equipped: true, kind: 'weapon', subtype: 'Martial melee weapon', damage: '1d6 piercing', properties: ['Thrown (range 20/60)'] }], ...more });

  it('is the base weapon of a magic one, worked out or stored under another name', () => {
    expect(attackerWeapon(sheet(), 'Trident of Fish Command')).toEqual({ name: 'Trident', swimSpeedFt: 0 });
    expect(attackerWeapon(sheet({ attacks: [{ name: 'My fork', derivedFrom: { inventoryIndex: 0 } }] }), 'My fork')).toEqual({ name: 'Trident', swimSpeedFt: 0 });
    expect(attackerWeapon(undefined, 'Longsword')).toEqual({ name: 'Longsword', swimSpeedFt: 0 });
  });

  it('knows a swimming speed magic gives, and that a form\'s is not on the sheet', () => {
    expect(attackerWeapon(sheet(), 'Longsword', [effect('Alter Self', [{ kind: 'set', target: 'speed.swim', value: 0, asWalk: true }])])?.swimSpeedFt).toBe(30);
    expect(attackerWeapon(sheet({ hp: { current: 9, maximum: 9, form: { current: 5, maximum: 11 } } }), 'Bite')).toEqual({ name: 'Bite', swimSpeedFt: null });
  });

  it('is none under Freedom of Movement, from the table or on the sheet', () => {
    expect(attackerWeapon(sheet(), 'Longsword', [effect('Freedom of Movement')])).toBeNull();
    expect(attackerWeapon(sheet({ activeEffects: [{ name: 'Freedom of Movement' }] }), 'Longsword')).toBeNull();
  });
});

describe('unseen in magical darkness', () => {
  const unseen = 'Target unseen:dis';
  const hidden = 'Unseen by the target:adv';

  it.each<[string, Partial<ContextToken>, Partial<ContextToken>, ContextArea[], string[]]>([
    ['neither in it', {}, {}, [darkness(30)], []],
    ['the target in it', {}, {}, [darkness(10)], [unseen]],
    ['the attacker in it', {}, {}, [darkness(2)], [unseen, hidden]],
    ['both in it', {}, {}, [darkness(2), darkness(10)], [unseen, hidden]],
    ['darkvision does not help', { sightRadius: 24 }, {}, [darkness(10)], [unseen]],
    ['truesight does', { truesightRadius: 24 }, {}, [darkness(10)], []],
    ['truesight too short', { truesightRadius: 4 }, {}, [darkness(10)], [unseen]],
    ['blindsight does', { blindsightRadius: 24 }, {}, [darkness(10)], []],
    ['sight through magical darkness, in it', { sightRadius: 24, ignoresMagicalDarkness: true }, {}, [darkness(2), darkness(10)], [hidden]],
    // What a condition says already is not said twice.
    ['an invisible target', {}, { conditions: ['Invisible'] }, [darkness(10)], []],
    ['a blinded attacker', { conditions: ['blinded'] }, {}, [darkness(10)], []],
    ['an invisible attacker', { conditions: ['invisible'] }, {}, [darkness(2)], [unseen]],
    ['a blinded target', {}, { conditions: ['blinded'] }, [darkness(2)], [unseen]],
    // What the players are not sent.
    ['darkness only the DM knows of', {}, {}, [darkness(10, { audience: 'GM' }), darkness(2, { hiddenFromPlayers: true })], []],
    ['darkness on a token the table is sent, where the token stands', {}, {}, [darkness(40, { followTokenId: 'orc' })], [unseen]],
    ['darkness on a token nobody is sent', {}, {}, [darkness(10, { followTokenId: 'lurker' })], []],
    ['darkness on a token the DM hides or masks', {}, { visible: false }, [darkness(10, { followTokenId: 'orc' })], []],
    ['fog on the attacker', {}, {}, [darkness(40, { followTokenId: 'hero', effect: 'heavilyObscured' })], [unseen, hidden]],
    ['the DM\'s creature attacking out of it', { controlledBy: null }, {}, [darkness(2)], []],
    ['the DM\'s creature attacking into it', { controlledBy: null }, {}, [darkness(10)], []],
  ])('%s', (_name, attacker, target, areas, expected) => {
    expect(reasons(hero(attacker), orc(10, target), LONGBOW, { areas, attackerSheet: {} })).toEqual(expected);
  });

  it('says the same whether or not this client holds the senses of the DM\'s target', () => {
    const say = (extra: Partial<ContextToken>, x = 2) => reasons(hero(), orc(10, extra), LONGBOW, { areas: [darkness(x)], attackerSheet: {} });
    expect(say({ truesightRadius: 24 })).toEqual(say({}));
    // Nor where the DM's creature stands in the darkness itself: the public roll is the same whatever it senses there.
    for (const own of [{ truesightRadius: 24 }, { blindsightRadius: 24 }, { sightRadius: 24, ignoresMagicalDarkness: true }]) expect(say(own, 10)).toEqual(say({}, 10));
    // A player's creature that sees into it is not unseen to; the attacker still sees nothing from in there.
    expect(say({ truesightRadius: 24, controlledBy: 'ben' })).toEqual([unseen]);
  });

  it('counts the sheet\'s and the table\'s conditions, a spell attack too', () => {
    expect(reasons(hero(), orc(10), undefined, { areas: [darkness(10)] })).toEqual([unseen]);
    expect(reasons(hero(), orc(10), undefined, { areas: [darkness(10)], attackerConditions: ['Blinded'] })).toEqual([]);
    expect(reasons(hero(), orc(10), undefined, { areas: [darkness(10)], effects: [on('orc', effect('Invisibility', [{ kind: 'condition', condition: 'invisible' }]))] })).toEqual([]);
  });

  // SRD 5.1: what the attacker's own features and the effects on it let it see counts, as what its token carries does.
  const devils = { featuresAndTraits: [{ name: "Devil's Sight", effects: [effect("Devil's Sight", [{ kind: 'sense', sense: 'darkvision', feet: 120, normalInDark: true }])] }] };
  const trueSeeing = on('hero', effect('True Seeing', [{ kind: 'sense', sense: 'truesight', feet: 120 }]));
  const feeler = (feet: number) => on('hero', effect('Feelers', [{ kind: 'sense', sense: 'blindsight', feet }]));
  const senses: Array<[string, Partial<ContextToken>, Partial<AttackSurroundings>, boolean]> = [
    ['no special sense', {}, {}, false],
    ["Devil's Sight on the sheet", {}, { attackerSheet: devils }, true],
    ['truesight on the token', { truesightRadius: 24 }, {}, true],
    ['truesight by an effect', {}, { effects: [trueSeeing] }, true],
    ['blindsight that reaches', {}, { effects: [feeler(60)] }, true],
    ['blindsight that does not reach', {}, { effects: [feeler(10)] }, false],
  ];
  it.each(senses)('the attacker inside, %s', (_name, own, around, seesOut) => {
    const say = (areas: ContextArea[], who = hero(own)) => reasons(who, orc(10), LONGBOW, { areas, attackerSheet: {}, ...around });
    // Inside: the target does not see in; the attacker sees out only with such a sense.
    expect(say([darkness(2)])).toEqual(seesOut ? [hidden] : [unseen, hidden]);
    // The target inside: the same sense sees in, and the target's side is judged as it was.
    expect(say([darkness(10)])).toEqual(seesOut ? [] : [unseen]);
    expect(say([darkness(2), darkness(10)])).toEqual(seesOut ? [hidden] : [unseen, hidden]);
    // The DM's creature: nothing of sight is said in its roll, whatever it senses.
    for (const areas of [[darkness(2)], [darkness(10)], [darkness(2), darkness(10)]]) expect(say(areas, hero({ ...own, controlledBy: null }))).toEqual([]);
  });

  // SRD 5.1, Wild Shape and Polymorph: the form's senses are the creature's while it is in it.
  it.each([['own', 'a druid'], ['form', 'one polymorphed']])('the attacker inside as a giant bat (mind: %s, %s) sees a target its blindsight reaches', (mind) => {
    const bat = { hp: { current: 9, maximum: 9, form: { name: 'Giant Bat', current: 22, maximum: 22, mind, creature: { statBlock: { senses: 'blindsight 60 ft., passive Perception 11' } } } } };
    expect(reasons(hero(), orc(10), LONGBOW, { areas: [darkness(2)], attackerSheet: bat })).toEqual([hidden]);
    expect(reasons(hero(), orc(10), LONGBOW, { areas: [darkness(10)], attackerSheet: bat })).toEqual([]);
  });

  it('blinds no creature whose sheet is not at hand: a summoned imp may see through it', () => {
    expect(reasons(hero(), orc(10), LONGBOW, { areas: [darkness(2)] })).toEqual([hidden]);
  });

  it('gives a lance disadvantage within 5 feet alone, by whatever name', () => {
    const at = (x: number, name: string) => attackSituation(hero(), orc(x), { feetPerSquare: 5, tokens: [hero(), orc(x)] }, { reach: 10 }, OPTIONAL_RULE_DEFAULTS, { areas: [], weapon: { name, swimSpeedFt: 0 } }).reasons;
    for (const name of ['Lance', '+1 Lance', 'Lance of the Vale']) expect(at(3, name)).toEqual([{ label: 'Too close for the weapon', effect: 'dis' }]);
    expect(at(4, 'Lance')).toEqual([]);
    expect(at(3, 'Pike')).toEqual([]);
  });

  it('gives nothing on a map whose frame is not known', () => {
    const [a, b] = [hero(), orc(10)];
    expect(attackSituation(a, b, { feetPerSquare: 5, tokens: [a, b] }, SWORD, OPTIONAL_RULE_DEFAULTS, { areas: [darkness(10), water()], weapon: { name: 'Longsword', swimSpeedFt: 0 } }).reasons).toEqual([]);
  });
});

describe('a hostile creature beside a ranged attacker', () => {
  const near = 'Hostile within 5 ft:dis';
  const shoot = (attacker: Partial<ContextToken>, neighbour: Partial<ContextToken>, around: Partial<AttackSurroundings> = {}) => {
    const [a, b, n] = [hero(attacker), orc(12), tok('wolf', 3, { disposition: 'hostile', ...neighbour })];
    return attackSituation(a, b, board(a, b, n), LONGBOW, OPTIONAL_RULE_DEFAULTS, { areas: [], weapon: null, ...around }).reasons.map((r) => `${r.label}:${r.effect}`);
  };
  const given = (condition: 'stunned' | 'blinded' | 'invisible', on_: string, extra: Partial<ContextEffect> = {}) => ({ effects: [on(on_, effect('Something', [{ kind: 'condition', condition }]), extra)] });

  it.each<[string, Partial<ContextToken>, Partial<ContextToken>, Partial<AttackSurroundings>, string[]]>([
    ['counts', {}, {}, {}, [near]],
    ['not one that is blinded', {}, { conditions: ['Blinded'] }, {}, []],
    ['not one that is stunned', {}, { conditions: ['Stunned'] }, {}, []],
    ['not one an effect stuns', {}, {}, given('stunned', 'wolf'), []],
    ['not one an effect blinds', {}, {}, given('blinded', 'wolf'), []],
    ['one whose stun only the DM knows of', {}, {}, given('stunned', 'wolf', { hidden: true }), [near]],
    ['one whose blindness only the DM knows of', {}, { conditions: ['blinded'], hiddenConditions: ['blinded'] }, {}, [near]],
    ['none for an invisible attacker', { conditions: ['invisible'] }, {}, {}, []],
    ['none for one an effect makes invisible', {}, {}, given('invisible', 'hero'), []],
    ['none for one invisible on the sheet', {}, {}, { attackerConditions: ['Invisible'] }, []],
    // Its advantage is said, and nothing of the neighbour.
    ['none for an attacker in magical darkness', {}, {}, { areas: [darkness(2, { sizeFt: 2 })], attackerSheet: {} }, ['Target unseen:dis', 'Unseen by the target:adv']],
    ['a player\'s neighbour that sees through it', { controlledBy: null, disposition: 'hostile' }, { disposition: 'friendly', controlledBy: 'ben', truesightRadius: 12 }, { areas: [darkness(2, { sizeFt: 2 })] }, [near]],
  ])('%s', (_name, attacker, neighbour, around, expected) => {
    expect(shoot(attacker, neighbour, around)).toEqual(expected);
  });
});

describe('an effect against its holder that waits for something', () => {
  const against = (when?: When, x = 3) => {
    const [a, b] = [hero(), orc(x)];
    const guard = effect('Guarded', [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis', ...(when && { when }) }]);
    return targetContext(a, b, board(a, b), [on('orc', guard)]);
  };

  it('counts always without one, and by the distance with targetWithin5ft', () => {
    expect(against().against).toEqual([{ label: 'Target guarded', effect: 'dis' }]);
    expect(against(['targetWithin5ft']).suggestedMode).toBe('disadvantage');
    expect(against(['targetWithin5ft'], 9).against).toEqual([]);
    expect(against(['allyNearTarget']).against).toEqual([]);
  });

  it('counts for a state while another effect puts the holder in it, and not once it is down', () => {
    const [a, b] = [hero(), orc()];
    const guard = on('orc', effect('Guarded', [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis', when: ['state:rage'] }]));
    const rage = on('orc', { ...effect('Rage'), inState: { key: 'rage' } });
    const said = (target: ContextToken, ...effects: ContextEffect[]) => targetContext(a, target, board(a, target), effects).against;
    expect(said(b, guard)).toEqual([]);
    expect(said(b, guard, rage)).toEqual([{ label: 'Target guarded', effect: 'dis' }]);
    expect(said(b, guard, { ...rage, hidden: true })).toEqual([]);
    expect(said(orc(3, { down: true }), guard, rage)).toEqual([]);
  });

  it('from an aura: for attackers on its holder\'s side, while the holder stands there openly, and never named', () => {
    const mark = on('orc', { name: 'Test Dread', source: { kind: 'area', name: 'Test Dread', id: 'aura:m:priest:g-test-dread' }, modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv', when: ['fromAuraSide'] }] } as Effect);
    const said = (holder: Partial<ContextToken> | null, attacker: Partial<ContextToken> = {}, sides?: ContextMap['sides']) => {
      const [a, b] = [{ ...hero(), ...attacker }, orc()];
      return targetContext(a, b, { ...board(a, b, ...(holder ? [{ ...orc(9), id: 'priest', disposition: 'friendly', ...holder }] : [])), sides }, [mark]).against;
    };
    expect(said({})).toEqual([{ label: 'Target in an aura', effect: 'adv' }]);
    expect(said({ disposition: 'hostile' })).toEqual([]);
    expect(said({}, { disposition: 'hostile', type: 'npc', characterId: null, controlledBy: null })).toEqual([]);
    // Without a disposition: hostile, whether or not it has a sheet, or the party's where a player controls it (effects/aura.ts sideOf).
    const bare = { disposition: undefined, type: 'npc', controlledBy: null, characterId: null };
    expect(said(bare)).toEqual([]);
    expect(said(bare, bare)).toEqual([{ label: 'Target in an aura', effect: 'adv' }]);
    expect(said({ ...bare, characterId: 'c9' })).toEqual([]);
    expect(said({ ...bare, controlledBy: 'u1' })).toEqual([{ label: 'Target in an aura', effect: 'adv' }]);
    // A sheet as the app places it: by what is set; with nothing set and nobody playing it, whose it is is not known here, and not counted.
    const placed = { ...bare, type: 'player', characterId: 'c9' };
    expect(said({ ...placed, disposition: 'hostile' })).toEqual([]);
    expect(said(placed)).toEqual([{ label: 'Target in an aura', effect: 'adv', conditional: 'from the side of the aura\'s holder' }]);
    const sides = (priest: Side) => new Map<string, Side>([['priest', priest], [hero().id, 'party']]);
    expect([said(placed, {}, sides('party')), said(placed, {}, sides('hostile'))]).toEqual([[{ label: 'Target in an aura', effect: 'adv' }], []]);
    for (const hidden of [{ visible: false }, { obscured: true }, { layer: 'spirit' }, null]) expect(said(hidden)).toEqual([]);
  });

  it('from an aura for melee attacks alone, and never for its holder\'s own', () => {
    const grants = { attackedAdvantage: { melee: true as const, notOwn: true as const } };
    const mark = on('orc', { name: 'Test Dread', source: { kind: 'area', name: 'Test Dread', id: 'aura:m:priest:g-test-dread' }, modifiers: auraGrantEffect(grants, null).modifiers } as Effect);
    const priest = { ...orc(4), id: 'priest', characterId: 'p', disposition: 'friendly' } as ContextToken;
    const said = (attacker: ContextToken, attack?: Parameters<typeof targetContext>[4], x = 3) => {
      const b = orc(x);
      return targetContext(attacker, b, board(b, priest, ...(attacker === priest ? [] : [attacker])), [mark], attack).against;
    };
    const counts = [{ label: 'Target in an aura', effect: 'adv' }];
    const thrown = { reach: 5, range: { normal: 20, long: 60 } };
    expect([said(hero(), { reach: 5 }), said(hero(), thrown)]).toEqual([counts, counts]);
    expect([said(hero(), { range: { normal: 80, long: 320 } }), said(hero(), thrown, 9)]).toEqual([[], []]);
    expect(said(hero())).toEqual([{ ...counts[0], conditional: 'with a melee attack' }]);
    expect([said(priest, { reach: 5 }), said({ ...priest, id: 'copy' }, { reach: 5 })]).toEqual([[], []]);
  });

  it('is only told, never counted, where the table cannot know it', () => {
    const ctx = against(['inDimLight']);
    expect(ctx.against).toEqual([{ label: 'Target guarded', effect: 'dis', conditional: expect.any(String) }]);
    expect(ctx.suggestedMode).toBe('normal');
    expect(targetReasons({ conditions: [], distanceFt: 5, against: ctx.against }).filter((r) => !r.conditional)).toEqual([]);
    expect(against(['noShield']).suggestedMode).toBe('normal');
  });
});

describe('Help against a foe (SRD 5.1: "if your ally attacks the target")', () => {
  const help = (ally?: string): Effect => ({ name: 'Helped against', source: { kind: 'feature', name: 'Help', ...(ally && { id: ally }) }, modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' }] });
  const mode = (ally?: string) => {
    const ctx = targetContext(hero(), orc(), board(hero(), orc()), [on('orc', help(ally))]);
    return [ctx.against.map((r) => r.label), ctx.suggestedMode];
  };
  it('gives its advantage to the ally it is meant for', () => expect(mode(hero().id)).toEqual([['Target helped against'], 'advantage']));
  it('gives nobody else any, nor who is not told whose it is', () => expect([mode('mira'), mode()]).toEqual([[[], 'normal'], [[], 'normal']]));
});

describe('Dodge (SRD 5.1: only against an attacker it sees, not while incapacitated or without speed)', () => {
  const dodge: Effect = {
    name: 'Dodging', source: { kind: 'feature', name: 'Dodge' }, inState: { key: 'dodge', ends: ['incapacitated', 'speedZero'] },
    modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis', when: ['state:dodge'] }],
  };
  const against = (attacker: ContextToken, target: ContextToken, effects = [on('orc', dodge)]) => targetContext(attacker, target, board(attacker, target), effects).against.map((r) => r.label);

  it('counts against an attacker it sees', () => expect(against(hero(), orc())).toEqual(['Target dodging']));

  it.each(['Grappled', 'Restrained', 'Incapacitated', 'Stunned', 'Paralyzed'])('is lost while %s', (condition) => {
    expect(against(hero(), orc(3, { conditions: [condition] }))).toEqual([]);
  });

  it('is lost by a condition an effect gives, and at 0 hit points', () => {
    expect(against(hero(), orc(), [on('orc', dodge), on('orc', effect('Web', [{ kind: 'condition', condition: 'restrained' }]))])).toEqual([]);
    expect(against(hero(), orc(3, { down: true }))).toEqual([]);
  });

  it('says nothing of a condition only the DM knows of', () => {
    expect(against(hero(), orc(3, { conditions: ['Grappled'], hiddenConditions: ['Grappled'] }))).toEqual(['Target dodging']);
    expect(against(hero({ conditions: ['Invisible'], hiddenConditions: ['Invisible'] }), orc())).toEqual(['Target dodging']);
  });

  it('is no help against an invisible attacker, unless the dodger sees the invisible, nor while blinded', () => {
    expect(against(hero({ conditions: ['Invisible'] }), orc())).toEqual([]);
    expect(against(hero({ conditions: ['Invisible'] }), orc(3, { seesInvisible: true }))).toEqual(['Target dodging']);
    expect(against(hero(), orc(3, { conditions: ['Blinded'] }))).toEqual([]);
  });

  it('is left out of the roll where darkness keeps the attacker from its sight, and only told to the DM for the DM\'s creature', () => {
    const [ana, foe] = [hero(), orc()];
    const around = { areas: [darkness(2)], effects: [on('orc', dodge)] };
    const placed = situation(ana, foe, SWORD, around);
    expect(placed.reasons.map((r) => r.label)).toContain('Unseen by the target');
    const ctx = targetContext(ana, foe, board(ana, foe), around.effects);
    expect(targetReasons({ conditions: ctx.conditions, distanceFt: 5, against: ctx.against, situation: placed.reasons }).map((r) => r.label)).not.toContain('Target dodging');
    expect(withSituation(ctx.reasons, placed.reasons).map((r) => r.label)).not.toContain('Target dodging');
    const dms = situation(hero({ controlledBy: null }), foe, SWORD, around);
    expect(dms.reasons).toEqual([]);
    expect(dms.ignored).toEqual(['Dodge would not count: the target does not see the attacker']);
  });

  it('reads what the dodger sees from its sheet, where the DM\'s screen holds it', () => {
    const [dm, warlock] = [hero({ controlledBy: null }), orc(3, { controlledBy: 'p1', characterId: 'c-warlock' })];
    const told = (sheet: unknown) => situation(dm, warlock, SWORD, { areas: [darkness(2)], effects: [on('orc', dodge)], sheetOf: (id) => (id === 'c-warlock' ? sheet : undefined) }).ignored;
    expect(told({ featuresAndTraits: [{ name: "Devil's Sight" }] })).toEqual([]);
    expect(told({ featuresAndTraits: [] })).toEqual(['Dodge would not count: the target does not see the attacker']);
  });
});

describe('squeezing (SRD 5.1, Squeezing into a Smaller Space)', () => {
  it('gives disadvantage on attacks, advantage against it, and says nothing where only the DM knows of it', () => {
    const reasonsOf = (a: ContextToken, t: ContextToken) => targetContext(a, t, board(a, t)).reasons.map((r) => `${r.label}:${r.effect}`);
    expect(reasonsOf(hero({ conditions: ['Squeezing'] }), orc())).toEqual(['Squeezing:dis']);
    expect(reasonsOf(hero(), orc(3, { conditions: ['squeezing'] }))).toEqual(['Target squeezing:adv']);
    expect(reasonsOf(hero(), orc(3, { conditions: ['Squeezing'], hiddenConditions: ['Squeezing'] }))).toEqual([]);
  });

  it('gives disadvantage on Dexterity saves alone', () => {
    const save = (ability: 'dexterity' | 'strength') => rollModeFor({ kind: 'save', ability, conditions: ['Squeezing'] }).mode;
    expect([save('dexterity'), save('strength')]).toEqual(['disadvantage', 'normal']);
  });

  it('costs one extra foot for every foot, on top of difficult terrain', () => {
    const slowed = moveIsSlowed('walk', {}, ['Squeezing']);
    expect(slowed).toBe(true);
    expect([moveMultiplier(false, slowed), moveMultiplier(true, slowed)]).toEqual([2, 3]);
  });
});
