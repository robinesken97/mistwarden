import { describe, it, expect } from 'vitest';
import { MASKED_TOKEN_FIELDS, hiddenByInvisibility, isAllyToken, isInvisibleToken, maskObscuredToken, tokenSentTo, type MaskedField, type MaskableToken, type StatAction } from '../tokenMask';
import type { Token } from '@/types';

/**
 * What a player who does not control an obscured token is sent of it: a
 * shape in the right place and the flag, nothing that says who or what.
 */
describe('maskObscuredToken', () => {
  const token = {
    id: 't1', name: 'Disguised Rogue', imageUrl: '/api/assets/tokens/rogue.png',
    position: { x: 3, y: 4 }, size: { width: 2, height: 2 }, layer: 'token' as const, visible: true,
    controlledBy: 'user-a', rotation: 90, conditions: ['prone'], metadata: { fromLibrary: 'x' },
    characterId: 'char-1', type: 'player' as const, disposition: 'friendly' as const,
    hp: { current: 5, max: 9, temp: 0 }, showHpBar: true, initiative: 14, creatureTemplateId: 'tmpl-1',
    displayMode: 'full-art' as const, obscured: true,
    // A field tokens do not have today, standing in for one added later.
    description: 'the party thief in a guard uniform',
  };

  it('blanks everything that says who or what it is', () => {
    const sent = maskObscuredToken(token);
    expect(sent.name).toBe('');
    expect(sent.imageUrl).toBe('');
    expect(sent.conditions).toEqual([]);
    expect(sent.metadata).toEqual({});
    expect(sent.characterId).toBeNull();
    expect(sent.disposition).toBeNull();
    expect(sent.hp).toBeNull();
    expect(sent.showHpBar).toBe(false);
    expect(sent.creatureTemplateId).toBeNull();
  });

  it('blanks who controls it, what kind of token it is, its facing and its initiative', () => {
    // The roster maps a controller's id to a name; a player-type token is
    // somebody's character; a top-down token's facing is its own tell.
    const sent = maskObscuredToken(token);
    expect(sent.controlledBy).toBeNull();
    expect(sent.type).toBe('npc');
    expect(sent.rotation).toBe(0);
    expect(sent.initiative).toBeNull();
    expect(sent.displayMode).toBe('pog');
  });

  it('keeps where and how big it is, and says that it is obscured', () => {
    const sent = maskObscuredToken(token);
    expect(sent.id).toBe('t1');
    expect(sent.position).toEqual({ x: 3, y: 4 });
    expect(sent.size).toEqual({ width: 2, height: 2 });
    expect(sent.layer).toBe('token');
    expect(sent.visible).toBe(true);
    expect(sent.obscured).toBe(true);
  });

  it('is built from a list of what may be known, so a field added later is left out by default', () => {
    const sent = maskObscuredToken(token);
    expect(sent).not.toHaveProperty('description');
    expect(Object.keys(sent).sort()).toEqual([...MASKED_TOKEN_FIELDS].sort());
  });

  it('supplies every field the client requires of a token', () => {
    // A compile-time check: the mask's output is handed around as a Token, so
    // a required field the list forgets would be undefined at runtime while
    // the type says otherwise. `notes` is the one exception, which the server
    // never sends a player at all.
    type RequiredKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T];
    type Missing = Exclude<RequiredKeys<Token>, MaskedField | 'notes'>;
    const noneMissing: [Missing] extends [never] ? true : Missing = true;
    expect(noneMissing).toBe(true);
  });

  it('leaves the stored token untouched', () => {
    const before = JSON.stringify(token);
    maskObscuredToken(token);
    expect(JSON.stringify(token)).toBe(before);
  });
});

/**
 * The field rule every token a player is sent goes through, before the mask.
 */
describe('tokenSentTo', () => {
  const hp = { current: 5, max: 9, temp: 0 };
  const token = {
    id: 't1', name: 'Goblin', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 },
    layer: 'token' as const, visible: true, controlledBy: 'user-a', rotation: 0, conditions: [], metadata: {},
    notes: 'secretly a mimic', statBlock: { ac: 15 }, hp, showHpBar: false, sightRadius: 12, obscured: false,
  };

  it('never carries the notes or the stat block', () => {
    for (const own of [true, false]) {
      const sent = tokenSentTo(token, own);
      expect(sent).not.toHaveProperty('notes');
      expect(sent).not.toHaveProperty('statBlock');
    }
  });

  it('never carries the creature\'s description or notes, whoever is sent it, so neither does a look through a player', () => {
    const statBlock: object = { ac: 15, description: 'SECRET prose', notes: 'SECRET note', actions: [{ name: 'Nip', description: 'A bite.' }] };
    for (const t of [{ ...token, statBlock }, { ...token, statBlock, obscured: true }]) {
      for (const own of [true, false]) {
        expect(JSON.stringify(tokenSentTo(t, own))).not.toContain('SECRET');
        expect(JSON.stringify(tokenSentTo(t, own, false, true))).not.toContain('SECRET');
      }
    }
  });

  it('carries the stat block\'s actions, bonus actions and reactions to the controller alone, never the stat block', () => {
    const statBlock: object = { ac: 15, traits: [{ name: 'Keen Sight', description: 'x' }], actions: [{ name: 'Scimitar', description: 'Melee Weapon Attack.' }], reactions: [{ name: 'Parry', description: 'Adds 2 to its AC.' }] };
    const captain = { ...token, statBlock, statActions: undefined as StatAction[] | undefined };
    expect(tokenSentTo(captain, true).statActions).toEqual([
      { kind: 'action', name: 'Scimitar', description: 'Melee Weapon Attack.' },
      { kind: 'reaction', name: 'Parry', description: 'Adds 2 to its AC.' },
    ]);
    expect(tokenSentTo(captain, true)).not.toHaveProperty('statBlock');
    expect(tokenSentTo(captain, false)).not.toHaveProperty('statActions');
    const bound = { ...token, statBlock: { ...statBlock, growth: { owner: 'c9', bond: { command: 'bonus' } } } };
    expect(tokenSentTo(bound, true)).toMatchObject({ onCommand: true });
    expect(JSON.stringify(tokenSentTo(bound, true))).not.toContain('c9');
    expect(tokenSentTo(bound, false)).not.toHaveProperty('onCommand');
    expect(tokenSentTo(captain, true)).not.toHaveProperty('onCommand');
    expect(tokenSentTo(token, true)).not.toHaveProperty('statActions');
  });

  it('carries hit points to the controller, or to anyone once the bar is on', () => {
    expect(tokenSentTo(token, true).hp).toEqual(hp);
    expect(tokenSentTo(token, false)).not.toHaveProperty('hp');
    expect(tokenSentTo({ ...token, showHpBar: true }, false).hp).toEqual(hp);
  });

  it('carries darkvision to the controller only', () => {
    expect(tokenSentTo(token, true).sightRadius).toBe(12);
    expect(tokenSentTo(token, false)).not.toHaveProperty('sightRadius');
  });

  it('carries blindsight, truesight and the two sense flags to the controller only', () => {
    const keen = { ...token, blindsightRadius: 6, truesightRadius: 24, seesInvisible: true, ignoresMagicalDarkness: true, formSight: { darkvision: 0, blindsight: 6, truesight: 0 } };
    expect(tokenSentTo(keen, true)).toMatchObject({ blindsightRadius: 6, truesightRadius: 24, seesInvisible: true, ignoresMagicalDarkness: true });
    for (const field of ['blindsightRadius', 'truesightRadius', 'seesInvisible', 'ignoresMagicalDarkness', 'formSight']) {
      expect(tokenSentTo(keen, false)).not.toHaveProperty(field);
      expect(tokenSentTo({ ...keen, obscured: true }, false)).not.toHaveProperty(field);
    }
  });

  it('notes invisibility on the copy a player is sent without sending it, though the condition is DM only or the token obscured', () => {
    const plain = tokenSentTo(token, false);
    expect(hiddenByInvisibility(plain)).toBe(false);
    const ghost = { ...token, controlledBy: null, conditions: [' Invisible '], hiddenConditions: ['invisible'], obscured: true };
    const copy = tokenSentTo(ghost, false);
    expect(copy.conditions).toEqual([]);
    expect(hiddenByInvisibility(copy)).toBe(true);
    expect(JSON.parse(JSON.stringify(copy))).toEqual(copy);
    expect(Object.getOwnPropertySymbols(copy)).toEqual([]);
    expect(isInvisibleToken({ conditions: ['Invisible'] })).toBe(true);
    expect(isInvisibleToken({ conditions: ['Prone'] })).toBe(false);
  });

  it('lets invisibility hide only a creature off the players\' side (Robin 2026-12-14: allies see each other)', () => {
    const inv = { conditions: ['Invisible'] };
    expect(hiddenByInvisibility({ ...inv, controlledBy: 'user-b' })).toBe(false);
    expect(hiddenByInvisibility({ ...inv, disposition: 'friendly' })).toBe(false);
    // Whose sheet a player's kind of token has decides, and where that is not known it is hidden (rules/effects/aura.ts sideKnown).
    expect(hiddenByInvisibility({ ...inv, type: 'player' })).toBe(true);
    const sheet = { ...inv, id: 't', type: 'player', disposition: null };
    expect((['party', 'hostile'] as const).map((side) => hiddenByInvisibility(sheet, new Map([['t', side]])))).toEqual([false, true]);
    const bound = { ...token, id: 't', type: 'player' as const, controlledBy: null, disposition: null, conditions: ['Invisible'] };
    expect((['party', 'hostile'] as const).map((side) => hiddenByInvisibility(tokenSentTo(bound, false, false, false, false, new Map([['t', side]]))))).toEqual([false, true]);
    expect(hiddenByInvisibility({ ...inv, type: 'player', disposition: 'hostile' })).toBe(true);
    expect(hiddenByInvisibility({ ...inv, disposition: 'hostile' })).toBe(true);
    expect(hiddenByInvisibility({ ...inv, disposition: 'neutral' })).toBe(true);
    expect(hiddenByInvisibility({ ...inv, disposition: null })).toBe(true);
    expect(hiddenByInvisibility({ disposition: 'hostile', conditions: ['Prone'] })).toBe(false);
    expect(isAllyToken({ controlledBy: null, disposition: 'neutral', type: 'npc' })).toBe(false);
    // An ally's copy is not hidden though its Invisible is DM only: decided on the token, not the copy.
    const ally = { ...token, conditions: ['Invisible'], hiddenConditions: ['Invisible'], obscured: false };
    expect(hiddenByInvisibility(tokenSentTo(ally, false))).toBe(false);
  });

  it('tells the controller which spell summoned it, never who cast it, and nobody else anything', () => {
    const stored = { casterCharacterId: 'char-9', casterTokenId: 'tok-9', spell: 'Conjure Animals', slotLevel: 5, concentration: true, effectId: 'row-9', castAt: '2026-12-01', released: true };
    const summoned = { ...token, summon: stored as unknown };
    expect(tokenSentTo(summoned, true).summon).toEqual({ spell: 'Conjure Animals', slotLevel: 5, concentration: true });
    for (const t of [summoned, { ...summoned, obscured: true }]) for (const revealed of [true, false]) expect(tokenSentTo(t, false, true, revealed, true)).not.toHaveProperty('summon');
    for (const none of [null, undefined, 'x', {}]) expect(tokenSentTo({ ...token, summon: none as unknown }, true)).not.toHaveProperty('summon');
  });

  it('carries the creature template link to the controller only', () => {
    // The link resolves to the library entry, whose stat block and true name
    // the GM may have renamed the token to hide.
    const placed = { ...token, creatureTemplateId: 'tmpl-1' };
    expect(tokenSentTo(placed, true).creatureTemplateId).toBe('tmpl-1');
    expect(tokenSentTo(placed, false)).not.toHaveProperty('creatureTemplateId');
  });

  it('masks an obscured token for anyone but the controller', () => {
    const veiled = { ...token, obscured: true };
    expect(tokenSentTo(veiled, true).name).toBe('Goblin');
    expect(tokenSentTo(veiled, false).name).toBe('');
    expect(tokenSentTo(veiled, false).controlledBy).toBeNull();
  });

  it('sends with a hidden name only the symbol the DM set, never the one the stat block gives', () => {
    const hidden = { ...token, nameHidden: true, icon: null as string | null, statBlock: { creatureType: 'Small humanoid (goblinoid)' } };
    expect(tokenSentTo(hidden, false)).not.toHaveProperty('icon');
    expect(tokenSentTo(hidden, true).icon).toBe('humanoid');
    expect(tokenSentTo({ ...hidden, icon: 'fiend' }, false).icon).toBe('fiend');
    // Named or not (Mistwarden, 2026-12-22).
    expect(tokenSentTo({ ...hidden, nameHidden: false }, false)).not.toHaveProperty('icon');
    expect(tokenSentTo({ ...hidden, nameHidden: false }, true).icon).toBe('humanoid');
  });
});

describe('the facts the GM shares', () => {
  const block = { ac: 15, traits: [{ name: 'Keen Smell', description: 'The wolf smells well.' }, { name: 'Pack Tactics', description: 'x' }] };
  const wolf = { id: 'w', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, name: 'Wolf', imageUrl: '', rotation: 0, conditions: [], metadata: {}, type: 'npc', hp: { current: 5, max: 11 }, statBlock: block } as MaskableToken;
  const sent = (more: Partial<MaskableToken>, own = false) => tokenSentTo({ ...wolf, ...more }, own).facts;
  const all = [{ kind: 'ac' }, { kind: 'hp' }, { kind: 'resistance', what: 'fire' }, { kind: 'trait', name: 'Keen Smell', withText: true }];

  it('go in words, each alone, and the rest of the stat block with none of them', () => {
    expect(sent({ sharedFacts: [{ kind: 'ac' }] })).toEqual([{ kind: 'ac', text: '15' }]);
    const copy = tokenSentTo({ ...wolf, sharedFacts: all }, false);
    expect(copy.facts).toEqual([{ kind: 'ac', text: '15' }, { kind: 'hp', text: 'Badly hurt' }, { kind: 'resistance', text: 'fire' }, { kind: 'trait', text: 'Keen Smell', description: 'The wolf smells well.' }]);
    expect(copy).not.toHaveProperty('sharedFacts');
    expect(copy).not.toHaveProperty('hp');
    expect(JSON.stringify(copy)).not.toContain('Pack Tactics');
    expect(sent({})).toBeUndefined();
  });

  it('leave a trait\'s text out unless it was shared too, and always while the name is hidden', () => {
    expect(sent({ sharedFacts: [{ kind: 'trait', name: 'Keen Smell' }] })).toEqual([{ kind: 'trait', text: 'Keen Smell' }]);
    expect(sent({ sharedFacts: all.slice(3), nameHidden: true })).toEqual([{ kind: 'trait', text: 'Keen Smell' }]);
  });

  it('stay back of an obscured creature, a character\'s token, one in another\'s form, and a fact it no longer has', () => {
    for (const more of [{ obscured: true }, { characterId: 'c' }, { turned: { name: 'Sheep' } }, { statBlock: null }]) expect([more, sent({ sharedFacts: all, ...more })]).toEqual([more, undefined]);
    expect(sent({ sharedFacts: [{ kind: 'trait', name: 'Flyby' }, { kind: 'odd' }, null] })).toBeUndefined();
  });

  it('say the hit points as a word and never the number', () => {
    const word = (current: number) => sent({ sharedFacts: [{ kind: 'hp' }], hp: { current, max: 20 } })![0].text;
    expect([20, 19, 11, 10, 6, 5, 1, 0].map(word)).toEqual(['Unhurt', 'Hurt', 'Hurt', 'Badly hurt', 'Badly hurt', 'Near death', 'Near death', 'Down']);
  });
});
