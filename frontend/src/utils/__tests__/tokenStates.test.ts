import { describe, expect, it } from 'vitest';
import type { EffectView } from '@/types/effects';
import { stateTone } from '@/components/campaign/map/stateBadges';
import { PRESET_THEMES, applyThemeColors, deriveReadableTokens } from '@/themes';
import { conditionState, effectKind, stateBadges, tokenStates } from '../tokenStates';

const token = (conditions: string[], extra: { characterId?: string | null; hiddenConditions?: string[] } = {}) =>
  ({ id: 'tok', characterId: null, conditions, ...extra });

const view = (name: string, extra: Partial<EffectView> = {}): EffectView => ({
  id: name, targetTokenId: 'tok', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers: [] }, ...extra,
});

describe('state badges', () => {
  it('shows a single state of a kind with its own pictogram and no count', () => {
    expect(stateBadges(tokenStates(token(['Blessed']), []))).toEqual([{ kind: 'beneficial', icon: 'bless', ring: 'helps', count: 1 }]);
  });

  it('collapses two or more of a kind into its mark with the count', () => {
    expect(stateBadges(tokenStates(token(['Poisoned', 'Prone', 'Hasted']), []))).toEqual([
      { kind: 'harmful', icon: 'minus', ring: 'harms', count: 2 },
      { kind: 'beneficial', icon: 'hasted', ring: 'helps', count: 1 },
    ]);
    expect(stateBadges(tokenStates(token(['Blessed', 'Dodging']), []))).toEqual([{ kind: 'beneficial', icon: 'plus', ring: 'helps', count: 2 }]);
  });

  it('sorts conditions harmful, concentration neutral, the known buffs and Invisible beneficial', () => {
    expect(conditionState('Grappled').kind).toBe('harmful');
    expect(conditionState('Concentrating').kind).toBe('neutral');
    expect(conditionState("Hunter’s Mark")).toMatchObject({ kind: 'harmful', icon: 'mark' });
    expect(conditionState('Invisible').kind).toBe('beneficial');
    expect(conditionState('Shield of Faith')).toMatchObject({ kind: 'beneficial', icon: 'faith' });
  });

  it('gives a typed condition the generic harmful pictogram', () => {
    expect(conditionState('Cursed by the hag')).toMatchObject({ kind: 'harmful', icon: 'bane' });
  });

  it('counts a state named twice once: Blessed on the token and the Bless effect', () => {
    expect(stateBadges(tokenStates(token(['Blessed']), [view('Bless')]))).toEqual([{ kind: 'beneficial', icon: 'bless', ring: 'helps', count: 1 }]);
  });

  it('leaves out a proposal waiting for the DM and an effect switched off', () => {
    expect(tokenStates(token([]), [view('Bless', { pending: true }), view('Haste', { effect: { name: 'Haste', source: { kind: 'spell', name: 'Haste' }, modifiers: [], off: true } })])).toEqual([]);
  });

  it('marks the source of a concentration effect Concentrating, not its target', () => {
    const held = view('Bless', { targetTokenId: 'other', concentration: true, sourceTokenId: 'tok' });
    expect(stateBadges(tokenStates(token([]), [held]))).toEqual([{ kind: 'neutral', icon: 'concentrating', ring: 'concentration', count: 1 }]);
    expect(stateBadges(tokenStates({ ...token([]), id: 'other' }, [held]))).toEqual([{ kind: 'beneficial', icon: 'bless', ring: 'helps', count: 1 }]);
  });

  it('colours a state by what it does: the spell for an SRD spell, else the kind, and Invisible neither', () => {
    expect(conditionState('Invisible').ring).toBe('plain');
    expect(conditionState('Concentrating').ring).toBe('concentration');
    // Polymorph is neutral by what it carries and plain as a spell; Fly the same kind, but helps.
    expect(tokenStates(token([]), [view('Polymorph'), view('Fly')]).map((s) => [s.kind, s.ring])).toEqual([['neutral', 'plain'], ['neutral', 'helps']]);
    // Invisibility the spell helps, though the condition of that name is neither.
    expect(tokenStates(token([]), [view('Invisibility')])[0].ring).toBe('helps');
    // The spell and the condition it puts on are one state, in the spell's green, unless only the DM knows of the spell.
    expect(stateBadges(tokenStates(token(['Invisible']), [view('Invisibility')]))).toEqual([{ kind: 'beneficial', icon: 'invisible', ring: 'helps', count: 1 }]);
    expect(tokenStates(token(['Invisible']), [view('Invisibility', { hidden: true })])).toMatchObject([{ ring: 'plain', dmOnly: false }]);
    // Concentration ranks over grey and under green.
    expect(stateBadges(tokenStates(token(['Flying', 'Concentrating']), [])).map((b) => b.ring)).toEqual(['concentration']);
    expect(stateBadges(tokenStates(token(['Concentrating']), [view('Fly')])).map((b) => b.ring)).toEqual(['helps']);
  });

  it('colours a group red if one of its states harms, else green if one helps, else grey', () => {
    const states = tokenStates(token(['Invisible']), [view('Fly'), view('Polymorph')]);
    expect(stateBadges(states).map((b) => [b.kind, b.ring, b.count])).toEqual([['beneficial', 'plain', 1], ['neutral', 'helps', 2]]);
  });

  it('marks DM-only conditions, and a player, sent the token without them, counts fewer', () => {
    const gmCopy = token(['Poisoned', 'Baned', 'Prone'], { hiddenConditions: ['baned'] });
    expect(tokenStates(gmCopy, []).filter((s) => s.dmOnly).map((s) => s.name)).toEqual(['Baned']);
    expect(stateBadges(tokenStates(gmCopy, []))).toEqual([{ kind: 'harmful', icon: 'minus', ring: 'harms', count: 3 }]);
    expect(stateBadges(tokenStates(token(['Poisoned', 'Prone']), []))).toEqual([{ kind: 'harmful', icon: 'minus', ring: 'harms', count: 2 }]);
  });
});

describe('the concentration badge on the map', () => {
  it.each(['mistwarden', 'midnight-court', 'cozy-default'])('has the accent as a real colour in %s, the default lilac on a light theme', (id) => {
    const { colors } = PRESET_THEMES.find((theme) => theme.id === id)!;
    applyThemeColors(colors);
    const rgb = (channels: string) => `rgb(${channels.split(' ').join(', ')})`;
    // Tokens stay dark on a light map (themeRgb.ts mapRgb), and their badge with them.
    const shown = id === 'cozy-default' ? PRESET_THEMES[0].colors : colors;
    const derived = deriveReadableTokens(shown);
    expect(stateTone('concentration')).toEqual({ fill: rgb(shown.brand), edge: rgb(derived['--rgb-brand-ink']), glyph: rgb(derived['--rgb-brand-text']) });
  });
});

describe('effectKind', () => {
  const effect = (modifiers: object[], extra: object = {}) => ({ name: 'Something', source: { kind: 'spell' as const, name: 'Something' }, modifiers, ...extra }) as Parameters<typeof effectKind>[0];
  it('takes the tone the effect names', () => {
    expect(effectKind(effect([], { tone: 'harmful' }))).toBe('harmful');
  });
  it('works it out from what the effect does', () => {
    expect(effectKind(effect([{ kind: 'resist', damage: ['fire'], level: 'resistance' }]))).toBe('beneficial');
    expect(effectKind(effect([{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' }]))).toBe('harmful');
    expect(effectKind(effect([{ kind: 'bonus', target: 'ac', amount: -2 }]))).toBe('harmful');
    expect(effectKind(effect([]))).toBe('neutral');
  });
});

describe('action symbols', () => {
  it('stay out of the condition table: a hand-typed "Help" or "Jump" is still a generic harmful state', () => {
    for (const name of ['Help', 'Jump', 'Dash', 'Stand up', 'Climb', 'Swim', 'Surprised', 'Fall', 'Hide', 'Search']) {
      expect(conditionState(name), name).toMatchObject({ icon: 'bane', kind: 'harmful' });
    }
  });
});
