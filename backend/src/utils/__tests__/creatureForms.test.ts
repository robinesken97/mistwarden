// Added for Mistwarden on 2026-12-25.
/** The forms of the SRD 5.1's Shapechanger traits (utils/creatureForms.ts), read from the texts word for word, and the state that keeps one. */

import { DOPPELGANGER, IMP, MIMIC, SUCCUBUS, TROLL, VAMPIRE_FORMS, VAMPIRE_SPAWN, WEREBEAR, WERERAT, WEREWOLF } from '../../__tests__/helpers/srdCreatures';
import { creatureForms, entriesOfOtherForms, formDefenses, formNamed, formSaveReasons, mistyEscapePrompt } from '../creatureForms';
import { applyCreatureUpdate, creatureView, readCreatureState, restState, startTurnState, storedCreatureState } from '../creatureState';
import { defendedNpcHit } from '../rules/effects/evaluate';

const size = { width: 1, height: 1 };
const blocked = (block: object, form: string | null) => entriesOfOtherForms(block, formNamed(block, form)).map((e) => e.name);

describe('the forms a Shapechanger trait names', () => {
  it('reads the Vampire: a Tiny bat that reverts when it dies, and a Medium mist that does not say so', () => {
    expect(creatureForms(VAMPIRE_FORMS)).toEqual([
      { name: 'bat', size: 'Tiny', words: ['bat'], changes: ['size', 'speed'], revertsAtDeath: true, noActions: false, saves: [], nonmagicalImmune: null },
      { name: 'mist', size: 'Medium', words: ['mist'], changes: [], revertsAtDeath: false, noActions: true, saves: ['str', 'dex', 'con'], nonmagicalImmune: { exceptSunlight: true } },
    ]);
  });

  it('reads the lycanthropes: a size only where the trait gives one', () => {
    const brief = (block: object) => creatureForms(block).map((f) => [f.name, f.size, f.changes, f.revertsAtDeath]);
    expect(brief(WEREWOLF)).toEqual([['hybrid', null, ['AC'], true], ['wolf', null, ['AC'], true]]);
    expect(brief(WEREBEAR)).toEqual([['hybrid', 'Large', ['size', 'AC'], true], ['bear', 'Large', ['size', 'AC'], true]]);
    expect(brief(WERERAT)).toEqual([['hybrid', null, ['size'], true], ['giant rat', null, ['size'], true]]);
  });

  it('reads the Imp\'s beasts, of its own size', () => {
    expect(creatureForms(IMP).map((f) => [f.name, f.size, f.changes, f.revertsAtDeath])).toEqual([['rat', null, ['speed'], true], ['raven', null, ['speed'], true], ['spider', null, ['speed'], true]]);
    expect(blocked(IMP, 'raven')).toEqual([]);
  });

  it('reads none where there is no such trait or its choice is open', () => {
    for (const block of [VAMPIRE_SPAWN, DOPPELGANGER, MIMIC, SUCCUBUS, TROLL, null, { traits: 'x' }]) expect(creatureForms(block)).toEqual([]);
    const trait = (into: string) => ({ traits: [{ name: 'Shapechanger', description: `It can use its action to polymorph into ${into}, or back into its true form.` }] });
    for (const into of ['any humanoid or beast', 'a beast', 'a wolf or any humanoid', 'a creature it has seen']) expect(creatureForms(trait(into))).toEqual([]);
    expect(blocked(MIMIC, null)).toEqual([]);
  });

  it('keeps an entry to the forms its name gives', () => {
    expect(blocked(VAMPIRE_FORMS, null)).toEqual([]);
    expect(blocked(VAMPIRE_FORMS, 'bat')).toEqual(['Multiattack (Vampire Form Only)', 'Unarmed Strike (Vampire Form Only)', 'Unarmed Strike']);
    expect(blocked(WEREWOLF, null)).toEqual(['Bite (Wolf or Hybrid Form Only)', 'Claws (Hybrid Form Only)']);
    expect(blocked(WEREWOLF, 'wolf')).toEqual(['Multiattack (Humanoid or Hybrid Form Only)', 'Claws (Hybrid Form Only)', 'Spear (Humanoid Form Only)']);
    expect(blocked(WERERAT, 'giant rat')).not.toContain('Bite (Rat or Hybrid Form Only).');
    // Mist takes no action at all; its traits stay.
    expect(blocked(VAMPIRE_FORMS, 'mist')).toHaveLength(VAMPIRE_FORMS.actions.length + VAMPIRE_FORMS.legendaryActions.length);
  });

  it('gives mist its saves and its immunity to nonmagical damage, named as the stat block\'s', () => {
    const mist = formNamed(VAMPIRE_FORMS, 'Mist');
    expect(formSaveReasons(mist, 'dex')).toEqual([{ label: 'Shapechanger (mist form)', effect: 'adv' }]);
    expect(formSaveReasons(mist, 'wis')).toEqual([]);
    const parts = [{ amount: 9, type: 'slashing' as const }];
    expect(defendedNpcHit({}, formDefenses(mist), parts, false)).toMatchObject({ amount: 0, parts: [{ level: 'immunity', sources: ['Stat block'] }] });
    expect(defendedNpcHit({}, formDefenses(mist), parts, true).amount).toBe(9);
    expect(formDefenses(formNamed(VAMPIRE_FORMS, 'bat'))).toEqual([]);
  });

  it('words Misty Escape for a creature that has it', () => {
    expect(mistyEscapePrompt(VAMPIRE_FORMS, false)).toMatch(/choose Mist on its card.*can't revert.*within 2 hours/);
    expect(mistyEscapePrompt(VAMPIRE_FORMS, true)).toMatch(/mist already/);
    expect(mistyEscapePrompt(VAMPIRE_SPAWN, false)).toBeNull();
  });
});

describe('the form in the creature\'s state', () => {
  const change = (stored: unknown, form: string | null, now: object = { size }) => applyCreatureUpdate(VAMPIRE_FORMS, stored, { form }, now);

  it('keeps the true size through a second form, and forgets both on the way back', () => {
    const bat = change({ resistanceUsed: 1 }, 'Bat');
    expect(bat).toEqual({ state: { resistanceUsed: 1, form: { name: 'bat', size } } });
    const mist = change((bat as { state: object }).state, 'mist', { size: { width: 0.5, height: 0.5 } });
    expect(mist).toEqual({ state: { resistanceUsed: 1, form: { name: 'mist', size } } });
    expect(change((mist as { state: object }).state, null)).toEqual({ state: { resistanceUsed: 1 } });
    expect(change({}, 'wolf')).toEqual({ error: 'The stat block names no form "wolf"' });
  });

  it('is read only where it is well formed, and stays over a turn and a long rest', () => {
    const form = { name: 'mist', size };
    for (const bad of ['mist', { name: '' , size }, { name: 'mist' }, { name: 'mist', size: { width: 99, height: 1 } }, { name: 'mist', size: { width: '1', height: 1 } }]) expect(readCreatureState({ form: bad })).toEqual({});
    expect(storedCreatureState({ form })).toEqual({ form });
    expect(startTurnState({ form, legendaryUsed: 2 }, [])).toEqual({ form });
    expect(restState(VAMPIRE_FORMS, { form, resistanceUsed: 1 }, 'long').state).toEqual({ form });
  });

  it('shows the GM the forms, the one it is in and what that keeps from it', () => {
    expect(creatureView(VAMPIRE_FORMS, {}).form).toEqual({ current: null, options: [{ name: 'bat', size: 'Tiny' }, { name: 'mist', size: 'Medium' }], noActions: false, unusable: [] });
    expect(creatureView(VAMPIRE_FORMS, { form: { name: 'mist', size } }).form).toMatchObject({ current: 'mist', noActions: true });
    expect(creatureView(VAMPIRE_SPAWN, {}).form).toBeNull();
    // The stat block was changed meanwhile: the way back is still there.
    expect(creatureView(VAMPIRE_SPAWN, { form: { name: 'mist', size } }).form).toMatchObject({ current: 'mist', options: [] });
  });

  it('takes no legendary action as mist', () => {
    expect(applyCreatureUpdate(VAMPIRE_FORMS, { form: { name: 'mist', size } }, { legendary: { spend: 'Move' } })).toEqual({ error: 'In mist form it can\'t take actions, legendary ones included' });
    expect(applyCreatureUpdate(VAMPIRE_FORMS, { form: { name: 'bat', size } }, { legendary: { spend: 'Move' } })).toHaveProperty('state');
  });
});
