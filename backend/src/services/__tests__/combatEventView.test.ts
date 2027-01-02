// Added for Mistwarden on 2026-12-18.
/**
 * projectCombatEvent (services/combatEventView.ts), the one filter a combat event passes on its way to a socket.
 * Sentinels: the targets' Armor Class (37), the DC (29) and the damage amount (8471) are numbers nothing else in the
 * event holds, so a player copy that contains one of them has leaked it. Pure: no database.
 */

import fs from 'fs';
import path from 'path';
import { closedUnanswered, PLAYER_EVENT_FIELDS, projectCombatEvent, type CombatViewer } from '../combatEventView';
import type { Seen } from '../effects';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';

const SENTINEL = /[^\w-](37|29|8471)[^\w-]/;
const creature = (tokenId: string, name = tokenId) => ({ tokenId, mapId: 'm', name });

const attack = (): CombatEvent => ({
  id: 'e1', kind: 'attack', stage: 'resolved', groupId: null,
  actor: creature('pc', 'Aldra'),
  targets: [{
    creature: { ...creature('orc', 'Unknown creature'), realName: 'Orc Captain' },
    ac: 37, outcome: 'hit',
    damage: { amount: 8471, applied: false, defenses: ['resistance'], parts: [{ amount: 8471, level: 'resistance', sources: ['Stat block'], type: 'fire', from: 16942 }], unread: ['damage from spells'] },
    consequences: [{ kind: 'killed', status: 'proposed' }, { kind: 'condition', condition: 'prone', status: 'applied', hidden: true }],
    reactions: [{ name: 'Parry', by: creature('orc'), ac: 37 }],
  }],
  against: { kind: 'ac' },
  roll: { rollId: 'r1', total: 18, face: 12 },
  round: 2, turn: creature('pc', 'Aldra'),
  breakdown: [{ label: 'Proficiency', amount: 3 }],
  secret: false, createdAt: '2026-12-18T10:00:00.000Z',
});

const save = (): CombatEvent => ({
  id: 'e2', kind: 'cast', stage: 'rolled', groupId: null,
  actor: creature('mage', 'Mage'),
  targets: [
    { creature: creature('pc', 'Aldra'), pending: true },
    { creature: creature('bob', 'Brannoc'), outcome: 'fail', roll: { rollId: 'r2', total: 9, face: 7 }, damage: { amount: 8471, applied: false, defenses: [] } },
    { creature: creature('lurker', 'Lurker'), outcome: 'success', added: true, damage: { amount: 8471, applied: false, half: true, defenses: [] } },
  ],
  against: { kind: 'dc', dc: 29, ability: 'dex' },
  spell: { id: null, name: 'Fireball', slotLevel: 3 },
  onSuccess: { damage: 'half', from: 'default' },
  round: null, turn: null, secret: false, createdAt: '2026-12-18T10:00:00.000Z',
});

/** A cast with neither an attack nor a save, by the mage: healing with its spell's effect, an effect (`heal` left out), or one only told. */
const plain = (kind: 'heal' | 'effect' | 'cast'): CombatEvent => ({
  id: 'e3', kind, stage: 'applied', groupId: null,
  actor: creature('mage', 'Mage'),
  targets: kind === 'cast' ? [] : [
    { creature: creature('bob', 'Brannoc'), ...(kind === 'heal' && { heal: { amount: 8471, applied: true } }), consequences: [{ kind: 'effect', name: 'Aid', status: 'applied', effectId: 'fx1' }] },
    { creature: creature('orc', 'Orc'), ...(kind === 'heal' && { heal: { amount: 8471, applied: false, withheld: 'undead' as const } }) },
    { creature: creature('lurker', 'Lurker'), ...(kind === 'heal' && { heal: { amount: 8471, applied: true } }) },
  ],
  against: null,
  ...(kind === 'heal' && { heal: { rollId: 'r9', total: 12 } }),
  spell: { id: 's1', name: 'Aid', slotLevel: 2 },
  round: null, turn: null, secret: false, createdAt: '2026-12-18T10:00:00.000Z',
});

const seen = (tokenIds: string[], controlled: string[] = []): Seen => ({
  tokenIds: new Set(tokenIds), characterIds: new Set(), controlled: new Set(controlled), raw: new Map(), sent: new Set(tokenIds),
});

const player = (over: Partial<CombatViewer> = {}): CombatViewer => ({
  isGm: false, seen: seen(['pc', 'orc', 'bob', 'mage'], ['pc']), controlsActor: false, readsHp: () => false, seesDown: () => false, readsSave: () => true, readByAll: () => false, namesSheet: () => true, knowsType: () => null,
  seeTargetNumbers: false, seeDefenses: false, ...over,
});

describe('projectCombatEvent: a cast with neither an attack nor a save', () => {
  it('gives the GM each whole, the creature healing is withheld from included', () => {
    for (const kind of ['heal', 'effect', 'cast'] as const) expect(projectCombatEvent(plain(kind), { ...player(), isGm: true })).toEqual(plain(kind));
  });

  it('sends the healing rolled, what a creature gained only with its hit points, and never what was withheld or who is not sent', () => {
    const sent = projectCombatEvent(plain('heal'), player())!;
    expect(sent).toMatchObject({ kind: 'heal', heal: { rollId: 'r9', total: 12 }, spell: { name: 'Aid' } });
    expect(sent.targets.map((t) => t.heal)).toEqual([{ applied: true }, { applied: true }]);
    expect(JSON.stringify(sent)).not.toMatch(SENTINEL);
    expect(JSON.stringify(sent)).not.toMatch(/withheld|undead|Lurker|lurker|fx1/);
    const reads = projectCombatEvent(plain('heal'), player({ readsHp: (id) => id === 'bob' }))!;
    expect(reads.targets.map((t) => t.heal)).toEqual([{ amount: 8471, applied: true }, { applied: true }]);
    // Who reads the hit points of the creature it is withheld from is sent what a creature at its maximum gives.
    const full = plain('heal');
    full.targets[1].heal = { amount: 0, applied: true };
    const orcs = player({ readsHp: (id) => id === 'orc' });
    expect(projectCombatEvent(plain('heal'), orcs)!.targets[1].heal).toEqual({ amount: 0, applied: true });
    expect(projectCombatEvent(plain('heal'), orcs)).toEqual(projectCombatEvent(full, orcs));
    // Waiting for the GM: no amount yet, whoever asks.
    const waits = projectCombatEvent({ ...plain('heal'), stage: 'resolved' }, player({ readsHp: () => true, controlsActor: true }))!;
    expect(JSON.stringify(waits)).not.toMatch(/8471|withheld/);
  });

  it('tells no spell of a caster out of sight: healing by what its targets show, an effect and a cast alike as an effect', () => {
    const blind = player({ seen: seen(['bob'], ['bob']) });
    const healed = projectCombatEvent(plain('heal'), blind)!;
    expect(healed.kind).toBe('heal');
    expect(healed.targets).toHaveLength(1);
    const effect = projectCombatEvent(plain('effect'), blind)!;
    expect(effect.kind).toBe('effect');
    const cast = projectCombatEvent({ ...plain('effect'), kind: 'cast' }, blind)!;
    expect(cast).toEqual(effect);
    for (const sent of [healed, effect, cast]) {
      expect(sent.spell).toBeUndefined();
      expect(JSON.stringify(sent)).not.toMatch(/"mage"|Mage|s1|slotLevel/);
    }
  });

  it('sends an event with no targets to who is sent its caster and to its caster\'s player, nobody else', () => {
    expect(projectCombatEvent(plain('cast'), player())).toMatchObject({ kind: 'cast', targets: [], spell: { name: 'Aid' } });
    expect(projectCombatEvent(plain('cast'), player({ seen: seen(['bob']) }))).toBeNull();
    expect(projectCombatEvent(plain('cast'), player({ seen: seen(['bob']), controlsActor: true }))).not.toBeNull();
    expect(projectCombatEvent({ ...plain('cast'), secret: true }, player())).toBeNull();
  });

  it('leaves a target its caster is not sent out for the caster too, and counts it nowhere', () => {
    const own = projectCombatEvent(plain('heal'), player({ controlsActor: true }))!;
    expect(own.targets.map((t) => t.creature)).toEqual([creature('bob', 'Brannoc'), creature('orc', 'Orc')]);
    expect(projectCombatEvent(plain('effect'), player({ controlsActor: true, seen: seen(['mage'], ['mage']) }))).toBeNull();
  });
});

describe('the fields of an event a player is sent', () => {
  it('lists every field CombatEvent has: decide there whether a new one goes to players', () => {
    const source = fs.readFileSync(path.join(__dirname, '../../utils/rules/effects/combatEvent.ts'), 'utf8');
    const body = /export interface CombatEvent \{\n([\s\S]*?)\n\}/.exec(source)![1];
    const fields = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(fields).toContain('breakdown');
    expect(Object.keys(PLAYER_EVENT_FIELDS).sort()).toEqual(fields.sort());
  });

  it('sends no field it does not know, to its actor\'s player neither, and the GM all', () => {
    const later = { ...attack(), addedLater: 'Orc Captain' } as CombatEvent;
    for (const viewer of [player(), player({ controlsActor: true })]) {
      expect(JSON.stringify(projectCombatEvent(later, viewer))).toEqual(JSON.stringify(projectCombatEvent(attack(), viewer)));
    }
    expect(projectCombatEvent(later, { ...player(), isGm: true })).toHaveProperty('addedLater');
  });
});

describe('projectCombatEvent', () => {
  it('gives the GM the event whole', () => {
    expect(projectCombatEvent(attack(), { ...player(), isGm: true })).toEqual(attack());
  });

  it('tells everyone that a hit\'s damage is to come, the question to its actor\'s player and the GM, the type only where they may know it', () => {
    const { damage: _damage, ...hit } = attack();
    const waiting: CombatEvent = {
      ...hit, stage: 'rolled', awaitsDamage: true, targets: [{ creature: creature('orc', 'Orc'), outcome: 'hit' }],
      hit: { damage: { expression: '8471d6' }, traits: { magical: false }, turnId: 't7', turnsBegun: 0 },
    };
    const type = (id: string) => (id === 'orc' ? 'fiend' : null);
    expect(projectCombatEvent(waiting, { ...player(), isGm: true, knowsType: type })).toEqual({ ...waiting, damageQuestion: { turnId: 't7', targetType: 'fiend' } });
    const others = projectCombatEvent(waiting, player({ knowsType: type }))!;
    expect(others).toMatchObject({ stage: 'rolled', awaitsDamage: true });
    expect(others.damageQuestion).toBeUndefined();
    expect(projectCombatEvent(waiting, player({ controlsActor: true }))!.damageQuestion).toEqual({ turnId: 't7' });
    expect(projectCombatEvent(waiting, player({ controlsActor: true, knowsType: type }))!.damageQuestion).toEqual({ turnId: 't7', targetType: 'fiend' });
    // A hidden creature's turn goes by the id their copy of the order has.
    expect(projectCombatEvent(waiting, player({ controlsActor: true, turnTold: () => 't6' }))!.damageQuestion).toEqual({ turnId: 't6' });
    for (const sent of [others, projectCombatEvent(waiting, player({ controlsActor: true }))]) expect(JSON.stringify(sent)).not.toMatch(/8471|fiend|"hit":\{/);
  });

  it('gives what was added to a hit, with the player\'s word, to the GM alone', () => {
    const event: CombatEvent = { ...attack(), additions: [{ name: 'Divine Smite', versus: { types: ['undead'], answer: true }, known: 'humanoid', differs: true }] };
    expect(projectCombatEvent(event, { ...player(), isGm: true })).toEqual(event);
    expect(projectCombatEvent(event, player({ controlsActor: true }))).not.toHaveProperty('additions');
  });

  it('keeps every other creature\'s AC, DC, damage, defenses and hit point news from a player with the flags off', () => {
    for (const event of [attack(), save()]) {
      const sent = projectCombatEvent(event, player({ seen: seen(['orc', 'bob', 'mage', 'lurker']) }));
      expect(sent).not.toBeNull();
      expect(JSON.stringify(sent)).not.toMatch(SENTINEL);
      expect(JSON.stringify(sent)).not.toMatch(/Orc Captain|Stat block|damage from spells|"killed"|"prone"|"added"/);
    }
  });

  it('shows the outcome and the rolled dice, and the breakdown only to the actor\'s player', () => {
    const sent = projectCombatEvent(attack(), player())!;
    expect(sent.targets[0]).toMatchObject({ outcome: 'hit', damage: { applied: false } });
    expect(sent.roll).toEqual({ rollId: 'r1', total: 18, face: 12 });
    expect(sent.breakdown).toBeUndefined();
    expect(projectCombatEvent(attack(), player({ controlsActor: true }))!.breakdown).toHaveLength(1);
    // Who sent it is the GM's to know only.
    expect(projectCombatEvent({ ...attack(), byPlayer: true }, player({ controlsActor: true }))).not.toHaveProperty('byPlayer');
  });

  it('tells a GM, and only a GM, that a roll of the event was secret', () => {
    const secretAttack = (): CombatEvent => ({ ...attack(), roll: { rollId: 'r1', total: 18, face: 12, secret: true } });
    const secretSave = (): CombatEvent => {
      const event = save();
      event.targets[1].roll = { rollId: 'r2', total: 9, face: 7, secret: true };
      return event;
    };
    expect(projectCombatEvent(secretAttack(), { ...player(), isGm: true })!.roll).toEqual({ rollId: 'r1', total: 18, face: 12, secret: true });
    expect(projectCombatEvent(secretSave(), { ...player(), isGm: true })!.targets[1].roll).toMatchObject({ secret: true });
    for (const viewer of [player(), player({ controlsActor: true })]) {
      expect(projectCombatEvent(secretAttack(), viewer)!.roll).toEqual({ rollId: 'r1', total: 18, face: 12 });
      expect(JSON.stringify(projectCombatEvent(secretSave(), viewer))).not.toMatch(/"secret":true/);
    }
  });

  it('turns the numbers on with playersSeeTargetNumbers, the defenses with playersSeeDefenses, the amount with the hit points once applied', () => {
    const numbers = projectCombatEvent(attack(), player({ seeTargetNumbers: true }))!;
    expect(numbers.targets[0].ac).toBe(37);
    expect(numbers.targets[0].reactions?.[0]).toMatchObject({ ac: 37 });
    const applied = () => ({ ...attack(), stage: 'applied' as const });
    const defenses = projectCombatEvent(applied(), player({ seeDefenses: true }))!;
    expect(defenses.targets[0].damage).toEqual({ applied: false, amount: 8471, defenses: ['resistance'] });
    const hp = projectCombatEvent(applied(), player({ readsHp: (id) => id === 'orc' }))!;
    expect(hp.targets[0].damage?.amount).toBe(8471);
    // A consequence still waiting for the GM (proposed) is not sent; once applied, it is. Never an empty list: it would say that something waits.
    expect(hp.targets[0].consequences).toBeUndefined();
    const accepted = applied();
    accepted.targets[0].consequences = [{ kind: 'killed', status: 'applied' }, { kind: 'condition', condition: 'prone', status: 'proposed' }];
    expect(projectCombatEvent(accepted, player({ readsHp: (id) => id === 'orc' }))!.targets[0].consequences).toEqual([{ kind: 'killed', status: 'applied' }]);
    // Before the GM applies it: no amount, no down / killed, whatever the switches.
    const early = projectCombatEvent(attack(), player({ seeDefenses: true, readsHp: () => true }))!;
    expect(early.targets[0].damage).toEqual({ applied: false, defenses: ['resistance'] });
    expect(early.targets[0].consequences).toBeUndefined();
  });

  it('tells the damage as the shown hit points say it to who reads them, owner and caster included; whole to the GM and to who reads the defenses alone', () => {
    const event = { ...attack(), stage: 'applied' as const };
    Object.assign(event.targets[0].damage!, { applied: true, told: 44 });
    const sent = (viewer: CombatViewer) => projectCombatEvent(event, viewer)!.targets[0].damage;
    expect(sent({ ...player(), isGm: true })).toMatchObject({ amount: 8471, told: 44 });
    const readsHp = () => true;
    for (const over of [{}, { controlsActor: true }, { seen: seen(['pc', 'orc'], ['orc']) }]) expect(sent(player({ readsHp, ...over }))).toEqual({ applied: true, amount: 44 });
    expect(sent(player({ readsHp, readByAll: readsHp }))).toEqual({ applied: true, amount: 44, defenses: ['resistance'] });
    expect(sent(player({ seeDefenses: true }))).toEqual({ applied: true, amount: 8471, defenses: ['resistance'] });
    expect(sent(player())).toEqual({ applied: true });
    event.targets[0].damage!.told = 0;
    expect(sent(player({ readsHp }))).toEqual({ applied: true, amount: 0 });
  });

  it('keeps defenses a GM-only effect gave from everyone else, the switch on or not', () => {
    const event = attack();
    event.targets[0].damage!.secret = true;
    expect(projectCombatEvent(event, player({ seeDefenses: true }))!.targets[0].damage).toEqual({ applied: false });
  });

  it('shows a player the DC of their own cast, and of no save, their own included, without the switch', () => {
    const own = projectCombatEvent(save(), player())!;
    expect(own.against).toEqual({ kind: 'dc', ability: 'dex' });
    expect(projectCombatEvent(save(), player({ seeTargetNumbers: true }))!.against).toEqual({ kind: 'dc', dc: 29, ability: 'dex' });
    expect(own.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'pc')).toMatchObject({ pending: true });
    const caster = projectCombatEvent(save(), player({ seen: seen(['mage', 'bob']), controlsActor: true }))!;
    expect(caster.against).toEqual({ kind: 'dc', dc: 29, ability: 'dex' });
    const other = projectCombatEvent(save(), player({ seen: seen(['mage', 'bob']) }))!;
    expect(other.against).toEqual({ kind: 'dc', ability: 'dex' });
  });

  it('masks a target the actor\'s player is not sent, leaves out one the server added, and sends others nothing', () => {
    const event = attack();
    const caster = projectCombatEvent(event, player({ seen: seen(['pc'], ['pc']), controlsActor: true }))!;
    expect(caster.targets).toEqual([{ creature: { masked: true, name: 'Unknown creature' }, outcome: 'hit' }]);
    expect(JSON.stringify(caster)).not.toMatch(/"orc"/);
    expect(projectCombatEvent(event, player({ seen: seen(['pc']) }))).toBeNull();

    const area = save();
    const cast = projectCombatEvent(area, player({ seen: seen(['mage', 'pc'], ['pc']), controlsActor: true }))!;
    expect(cast.targets.map((t) => t.creature)).toEqual([
      { tokenId: 'pc', mapId: 'm', name: 'Aldra' },
      { masked: true, name: 'Unknown creature' },
    ]);
    expect(JSON.stringify(cast)).not.toMatch(/lurker|Lurker/);
  });

  it('sends an event whose only targets the server added out of the caster\'s sight to the GM alone, the caster included', () => {
    const area = { ...save(), targets: [save().targets[2]] };
    expect(projectCombatEvent(area, player({ seen: seen(['mage']), controlsActor: true }))).toBeNull();
    expect(projectCombatEvent(area, { ...player(), isGm: true })).not.toBeNull();
  });

  it('names an actor or turn the viewer is not sent by a placeholder, without its token id', () => {
    const sent = projectCombatEvent(save(), player({ seen: seen(['bob']) }))!;
    expect(sent.actor).toEqual({ masked: true, name: 'Unknown creature' });
    expect(JSON.stringify(sent)).not.toMatch(/"mage"/);
  });

  it('sends a target\'s save roll only where the viewer is sent that roll (an NPC sheet\'s: who reads it whole); the outcome always', () => {
    const kept = projectCombatEvent(save(), player({ readsSave: (id) => id !== 'bob' }))!;
    const bob = kept.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'bob')!;
    expect(bob.roll).toBeUndefined();
    expect(bob.outcome).toBe('fail');
    expect(projectCombatEvent(save(), player())!.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'bob')?.roll).toEqual({ rollId: 'r2', total: 9, face: 7 });
  });

  it('keeps a save\'s choice of abilities with a withheld DC, and a target\'s pick where its roll is kept', () => {
    const event = save();
    event.against = { kind: 'dc', dc: 29, ability: 'str', abilities: ['str', 'dex'] };
    event.targets[1].ability = 'dex';
    const other = player({ seen: seen(['pc', 'orc', 'bob', 'mage']), readsSave: (id) => id !== 'bob' });
    const sent = projectCombatEvent(event, other)!;
    expect(sent.against).toEqual({ kind: 'dc', ability: 'str', abilities: ['str', 'dex'] });
    expect(sent.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'bob')?.ability).toBeUndefined();
    expect(projectCombatEvent(event, player())!.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'bob')?.ability).toBe('dex');
  });

  it('shows another player\'s character\'s amount and defense marks once applied, the switches off; an NPC\'s stays hidden', () => {
    const applied = (): CombatEvent => ({ ...save(), stage: 'applied', targets: [
      { creature: creature('bob', 'Brannoc'), outcome: 'fail', damage: { amount: 8471, applied: true, defenses: ['resistance'] } },
      { creature: creature('orc', 'Orc'), outcome: 'fail', damage: { amount: 8471, applied: true, defenses: ['resistance'] } },
    ] });
    // What viewersFor gives for Brannoc's PC sheet: every member reads its hit points and reads it whole.
    const pc = player({ readsHp: (id) => id === 'bob', readByAll: (id) => id === 'bob' });
    const [bob, orc] = projectCombatEvent(applied(), pc)!.targets;
    expect(bob.damage).toEqual({ applied: true, amount: 8471, defenses: ['resistance'] });
    expect(orc.damage).toEqual({ applied: true });
    // Before the GM applies it: the marks, no amount.
    expect(projectCombatEvent({ ...applied(), stage: 'resolved' }, pc)!.targets[0].damage).toEqual({ applied: true, defenses: ['resistance'] });
    // A GM-only effect among the sources keeps the marks from the table on a PC too.
    const secret = applied();
    secret.targets[0].damage!.secret = true;
    expect(projectCombatEvent(secret, pc)!.targets[0].damage).toEqual({ applied: true, amount: 8471 });
  });

  it('tells a player an event awaits a reaction only for a target whose sheet they read or control', () => {
    const waiting = (): CombatEvent => ({ ...attack(), stage: 'awaitingReaction' });
    expect(projectCombatEvent(waiting(), { ...player(), isGm: true })!.stage).toBe('awaitingReaction');
    expect(projectCombatEvent(waiting(), player())!.stage).toBe('rolled');
    expect(projectCombatEvent(waiting(), player({ readByAll: (id) => id === 'orc' }))!.stage).toBe('awaitingReaction');
    expect(projectCombatEvent(waiting(), player({ seen: seen(['pc', 'orc'], ['orc']) }))!.stage).toBe('awaitingReaction');
    // Not a hit: no card, nothing to hide.
    const miss = { ...waiting(), targets: [{ ...waiting().targets[0], outcome: 'miss' as const }] };
    expect(projectCombatEvent(miss, player())!.stage).toBe('awaitingReaction');
  });

  it('says that nobody answered it, never where that would tell of an open reaction or of a save they are not sent, and asks no damage any more', () => {
    const closed = (event: CombatEvent, viewer = player()) => closedUnanswered(projectCombatEvent(event, viewer)!, viewer.isGm);
    const waiting: CombatEvent = { ...attack(), stage: 'awaitingReaction', awaitsDamage: true };
    expect(closed(waiting, { ...player(), isGm: true })).toMatchObject({ stage: 'awaitingReaction', unanswered: true });
    expect(closed(waiting, { ...player(), isGm: true })).not.toHaveProperty('awaitsDamage');
    const { awaitsDamage: _asked, ...reacting } = waiting;
    const masked = closed(reacting);
    expect(masked.stage).toBe('rolled');
    expect(masked).not.toHaveProperty('unanswered');
    expect(closed(attack()).unanswered).toBe(true);
    // A save they are sent as waiting ends for them too.
    expect(closed(save()).unanswered).toBe(true);
  });

  it('tells who sees a target left to the DM that the event waits, and shows it applied to anyone else', () => {
    const [target] = save().targets;
    const event: CombatEvent = { ...save(), stage: 'resolved', onSuccess: { damage: 'half', from: 'default' }, targets: [{ ...target, outcome: 'success' }], open: [target.creature.tokenId] };
    const sent = (over: Partial<CombatEvent>, viewer: CombatViewer) => projectCombatEvent({ ...event, ...over }, viewer);
    const sees = player({ seen: seen([target.creature.tokenId]) });
    expect(sent({}, sees)?.stage).toBe('resolved');
    expect(sent({}, sees)).not.toHaveProperty('open');
    // A half from Evasion is waited for only where the defenses are told.
    const evaded = { targets: [{ ...target, outcome: 'fail' as const, damage: { ...target.damage!, half: true as const } }] };
    expect(sent(evaded, sees)?.stage).toBe('applied');
    expect(sent(evaded, { ...sees, seeDefenses: true })?.stage).toBe('resolved');
    // Nor do defenses or a trait the server could not count say so.
    const uncounted = { targets: [{ ...target, outcome: 'fail' as const, damage: { ...target.damage!, unread: ['cold'] } }] };
    expect(sent(uncounted, sees)?.stage).toBe('applied');
    expect(sent(uncounted, { ...sees, seeDefenses: true })?.stage).toBe('resolved');
    // Another target is open, one they are not sent: nothing says that something waits, nor after a day.
    const hidden = { targets: [...event.targets, { ...target, creature: creature('ghost'), added: true as const }], open: ['ghost'] };
    expect(sent(hidden, sees)?.stage).toBe('applied');
    expect(closedUnanswered(sent(hidden, sees)!)).not.toHaveProperty('unanswered');
    expect(sent(hidden, { ...sees, isGm: true })).toMatchObject({ stage: 'resolved', open: ['ghost'] });
  });

  it('sends the casting fields (passedBy, disadvantage, the event\'s options) to a player who is sent the target, and no field the list does not name', () => {
    const cast = (): CombatEvent => {
      const event = save();
      event.options = ['Careful Spell', 'Heightened Spell'];
      Object.assign(event.targets[0], { passedBy: 'Careful Spell', disadvantage: 'Heightened Spell', futureField: 'leak', ac: 37 });
      return event;
    };
    const sent = projectCombatEvent(cast(), player())!;
    expect(sent.options).toEqual(['Careful Spell', 'Heightened Spell']);
    expect(sent.targets[0]).toMatchObject({ passedBy: 'Careful Spell', disadvantage: 'Heightened Spell', pending: true });
    expect(JSON.stringify(sent)).not.toMatch(/futureField|leak/);
    // A target the viewer is not sent but whose roll they made is a masked row: its outcome only, whatever its fields.
    const masked = projectCombatEvent(cast(), player({ seen: seen(['bob', 'mage']), controlsActor: true }))!;
    expect(masked.targets[0]).toEqual({ creature: { masked: true, name: 'Unknown creature' }, pending: true });
    expect(JSON.stringify(masked.targets)).not.toMatch(/passedBy|disadvantage|futureField/);
    expect(projectCombatEvent(cast(), { ...player(), isGm: true })!.targets[0]).toMatchObject({ futureField: 'leak' });
  });

  it('sends a secret event to the actor\'s player alone', () => {
    const event = { ...attack(), secret: true };
    expect(projectCombatEvent(event, player())).toBeNull();
    expect(projectCombatEvent(event, player({ controlsActor: true }))).not.toBeNull();
  });
});

// Added for Mistwarden on 2026-12-20: the name of a creature the viewer is not sent (services/dice.ts names rolls alike).
describe('projectCombatEvent: a passed save that took no damage', () => {
  const pass = (evades: boolean, over: Partial<CombatEvent> = {}): CombatEvent => ({
    ...save(), stage: 'applied', damage: { rollId: 'r9', parts: [{ amount: 20, type: 'fire' }], total: 20 },
    targets: [{ creature: creature('orc', 'Orc'), outcome: 'success', ...(!evades && { damage: { amount: 10, applied: over.stage !== 'resolved', half: true as const, defenses: [] } }) }],
    ...over,
  });
  const damage = (event: CombatEvent, over: Partial<CombatViewer> = {}) => projectCombatEvent(event, player(over))!.targets[0].damage;

  it('looks like an ordinary pass to a player who is not told defenses (Evasion)', () => {
    for (const stage of ['resolved', 'applied'] as const) {
      expect(damage(pass(false, { stage }))).toEqual({ applied: stage === 'applied', half: true });
      expect(damage(pass(true, { stage }))).toEqual(damage(pass(false, { stage })));
    }
  });

  it('looks the same on a token that keeps no hit points, where the damage is never put on', () => {
    const unkept = pass(false);
    unkept.targets[0].damage!.applied = false;
    expect(damage(unkept)).toEqual(damage(pass(true)));
    // Who is told the defenses or the hit points reads it as it is.
    for (const told of [{ seeDefenses: true }, { readsHp: () => true }]) expect(damage(unkept, told)).toMatchObject({ applied: false });
  });

  it('is told where the defenses or the hit points are', () => {
    for (const told of [{ seeDefenses: true }, { readByAll: () => true }, { readsHp: () => true }]) {
      expect(damage(pass(false), told)).toMatchObject({ amount: 10, half: true });
      expect(damage(pass(true), told)).toBeUndefined();
    }
  });

  it('stays without damage where nobody is halved: no damage on a success, none rolled, Sculpt Spells', () => {
    expect(damage(pass(true, { onSuccess: { damage: 'none', from: 'spell' } }))).toBeUndefined();
    expect(damage(pass(true, { damage: undefined }))).toBeUndefined();
    const sculpted = pass(true);
    sculpted.targets[0].passedBy = 'Sculpt Spells';
    expect(damage(sculpted)).toBeUndefined();
  });
});

describe('projectCombatEvent: a creature the viewer is not sent', () => {
  const owl = { tokenId: 'owl', mapId: 'm', name: 'Unknown creature', realName: 'Pellow' };
  const byOwl = (): CombatEvent => ({ ...attack(), actor: owl, turn: null, targets: [{ creature: creature('pc', 'Aldra'), outcome: 'hit' }] });

  it('names an obscured creature to its controller only where their map sends them its token', () => {
    const sent = (tokenIds: string[]) => projectCombatEvent(byOwl(), player({ seen: seen(tokenIds, ['owl']), controlsActor: true }))!.actor;
    expect(sent(['pc', 'owl'])).toMatchObject({ name: 'Pellow' });
    expect(sent(['pc'])).toMatchObject({ name: 'Unknown creature' });
    expect(JSON.stringify(sent(['pc']))).not.toContain('Pellow');
  });

  it('keeps the name of a player character every member reads, masked: actor, turn, target and reaction, never its token id', () => {
    const pc = creature('bob', 'Brannoc');
    const event: CombatEvent = {
      ...attack(), actor: pc, turn: pc,
      targets: [{ creature: pc, outcome: 'hit' }, { creature: creature('pc', 'Aldra'), outcome: 'hit', reactions: [{ name: 'Parry', by: pc }] }],
    };
    const viewer = player({ seen: seen(['pc'], ['pc']), controlsActor: false, readByAll: (id) => id === 'bob' });
    const sent = projectCombatEvent(event, viewer)!;
    expect(sent.actor).toEqual({ masked: true, name: 'Brannoc' });
    expect(sent.turn).toEqual({ masked: true, name: 'Brannoc' });
    // A target they are not sent is left out for anyone but the actor's player, as before.
    expect(sent.targets.map((t) => t.creature)).toEqual([expect.objectContaining({ tokenId: 'pc', name: 'Aldra' })]);
    expect(sent.targets[0].reactions?.[0].by).toEqual({ masked: true, name: 'Brannoc' });
    // A target the actor's player is not sent: masked, under its name where every member reads its sheet.
    const own = projectCombatEvent(event, player({ seen: seen(['pc'], ['pc']), controlsActor: true, readByAll: (id) => id === 'bob' }))!;
    expect(own.targets.map((t) => t.creature)).toEqual([{ masked: true, name: 'Brannoc' }, expect.objectContaining({ tokenId: 'pc', name: 'Aldra' })]);
    expect(JSON.stringify(sent)).not.toContain('"bob"');
  });

  it('keeps "Unknown creature" for a player character whose token may not be named (hidden, obscured, name hidden, spirit)', () => {
    const pc = { tokenId: 'bob', mapId: 'm', name: 'Unknown creature', realName: 'Brannoc' };
    const event: CombatEvent = { ...attack(), actor: pc, turn: pc, targets: [{ creature: creature('pc', 'Aldra'), outcome: 'hit' }] };
    const sent = projectCombatEvent(event, player({ seen: seen(['pc'], ['pc']), readByAll: (id) => id === 'bob' }))!;
    expect(sent.actor).toEqual({ masked: true, name: 'Unknown creature' });
    expect(sent.turn).toEqual({ masked: true, name: 'Unknown creature' });
    expect(JSON.stringify(sent)).not.toContain('Brannoc');
  });
});

// Added for Mistwarden on 2026-12-22. The viewers: a GM, the acting player, another player sent the actor, and one who is not (masked).
describe('projectCombatEvent: what the actor acts with, how a target went down and what decided a result', () => {
  const cast = (over: Partial<CombatEvent> = {}): CombatEvent => ({
    ...save(), stage: 'applied', options: ['Heightened Spell'],
    damage: { rollId: 'r3', parts: [{ amount: 12, type: 'fire' }], total: 12, traits: { magical: true } },
    targets: [{ creature: creature('pc', 'Aldra'), outcome: 'fail', passedBy: 'Careful Spell', disadvantage: 'Heightened Spell' }],
    ...over,
  });
  const gm = () => ({ ...player(), isGm: true });
  const unsent = (over: Partial<CombatViewer> = {}) => player({ seen: seen(['pc'], ['pc']), ...over });

  it('names the action a creature acts with to a player only where they are told who acts', () => {
    const acted = cast({ kind: 'save', spell: undefined, options: undefined, action: { name: 'Acid Breath' } });
    expect(projectCombatEvent(acted, player())!.action).toEqual({ name: 'Acid Breath' });
    expect(JSON.stringify(projectCombatEvent(acted, unsent()))).not.toContain('Acid Breath');
    // A creature that is sent, under a name the table does not know.
    const kept = { ...acted, actor: { ...acted.actor!, name: 'Unknown creature', realName: 'Young Red Dragon' } };
    expect(projectCombatEvent(kept, player())!.action).toBeUndefined();
    expect(projectCombatEvent(kept, player({ controlsActor: true }))!.action).toEqual({ name: 'Acid Breath' });
  });

  it('leaves the spell, its options and the damage\'s traits out where the actor is masked, a named player character included', () => {
    for (const viewer of [player(), player({ controlsActor: true })]) {
      expect(projectCombatEvent(cast(), viewer)).toMatchObject({ spell: { name: 'Fireball' }, options: ['Heightened Spell'], damage: { traits: { magical: true } }, targets: [{ passedBy: 'Careful Spell', disadvantage: 'Heightened Spell' }] });
    }
    expect(projectCombatEvent(cast(), gm())).toEqual(cast());
    for (const viewer of [unsent(), unsent({ seeTargetNumbers: true, seeDefenses: true }), unsent({ readByAll: () => true })]) {
      const sent = projectCombatEvent(cast(), viewer)!;
      expect(sent.actor).toMatchObject({ masked: true });
      expect(sent.damage).toEqual({ rollId: 'r3', parts: [{ amount: 12, type: 'fire' }], total: 12 });
      expect(JSON.stringify(sent)).not.toMatch(/Fireball|Heightened|Careful|traits|"spell"|"options"/);
    }
    // An area with no creature behind it masks no one.
    expect(projectCombatEvent(cast({ actor: null }), unsent())!.spell).toMatchObject({ name: 'Fireball' });
  });

  it('does not tell a masked actor\'s spell from a weapon by its kind, its group or where the half was read', () => {
    const grouped = cast({ groupId: 'g1', onSuccess: { damage: 'none', from: 'spell' } });
    for (const viewer of [gm(), player(), player({ controlsActor: true })]) {
      expect(projectCombatEvent(grouped, viewer)).toMatchObject({ kind: 'cast', groupId: 'g1', onSuccess: { damage: 'none', from: 'spell' } });
    }
    for (const viewer of [unsent(), unsent({ seeTargetNumbers: true }), unsent({ readByAll: () => true })]) {
      const sent = projectCombatEvent(grouped, viewer)!;
      expect(sent).toMatchObject({ kind: 'save', groupId: null });
      // What a pass does stays: the target's player reads it on their own save.
      expect(sent.onSuccess).toEqual({ damage: 'none' });
    }
    const kindOf = (over: Partial<CombatEvent>) => projectCombatEvent(cast(over), unsent())!.kind;
    expect(kindOf({ against: { kind: 'ac' } })).toBe('attack');
    expect(kindOf({ against: null })).toBe('effect');
    // What is no cast keeps its kind, and nothing is added where there was none.
    expect(kindOf({ kind: 'heal', against: null })).toBe('heal');
    expect(projectCombatEvent(cast({ onSuccess: undefined }), unsent())).not.toHaveProperty('onSuccess');
  });

  it('tells the slot of a creature\'s spell to the GM, to its own player and with playersSeeTargetNumbers; a player character\'s to all', () => {
    const slot = (viewer: CombatViewer, event = cast()) => projectCombatEvent(event, viewer)!.spell;
    const cantrip = cast({ spell: { id: null, name: 'Fire Bolt', slotLevel: null } });
    for (const viewer of [gm(), player({ controlsActor: true }), player({ seeTargetNumbers: true }), player({ readByAll: (id) => id === 'mage' })]) {
      expect(slot(viewer)).toEqual({ id: null, name: 'Fireball', slotLevel: 3 });
      expect(slot(viewer, cantrip)).toEqual({ id: null, name: 'Fire Bolt', slotLevel: null });
    }
    // Left out, not null (a cantrip's), and for a cantrip as well.
    expect(slot(player())).toEqual({ id: null, name: 'Fireball' });
    expect(slot(player(), cantrip)).toEqual({ id: null, name: 'Fire Bolt' });
    expect(slot(player(), cast({ actor: null }))).toEqual({ id: null, name: 'Fireball' });
  });

  it('says a creature is down where its token does, once applied, never that it was killed nor how many hit points', () => {
    const fallen = (stage: CombatEvent['stage'], kind: 'down' | 'killed' = 'killed'): CombatEvent => ({ ...attack(), stage, targets: [{ ...attack().targets[0], consequences: [{ kind, status: 'applied' }] }] });
    const down = (id: string) => id === 'orc';
    for (const kind of ['down', 'killed'] as const) {
      for (const viewer of [player({ seesDown: down }), player({ seesDown: down, controlsActor: true })]) {
        const sent = projectCombatEvent(fallen('applied', kind), viewer)!;
        expect(sent.targets[0].consequences).toEqual([{ kind: 'down', status: 'applied' }]);
        expect(JSON.stringify(sent)).not.toMatch(SENTINEL);
        expect(projectCombatEvent(fallen('resolved', kind), viewer)!.targets[0]).not.toHaveProperty('consequences');
      }
      // Its hit points are the viewer's to read: which of the two it was as well.
      expect(projectCombatEvent(fallen('applied', kind), player({ seesDown: down, readsHp: down }))!.targets[0].consequences).toEqual([{ kind, status: 'applied' }]);
    }
    // The map does not say it (its hit points are its sheet's): neither does the event. Nor on a masked row.
    expect(projectCombatEvent(fallen('applied'), player())!.targets[0]).not.toHaveProperty('consequences');
    expect(projectCombatEvent(fallen('applied'), player({ seen: seen(['pc'], ['pc']), controlsActor: true, seesDown: () => true }))!.targets[0]).toEqual({ creature: { masked: true, name: 'Unknown creature' }, outcome: 'hit' });
  });

  it('gives the reason of an automatic result to who is sent the target, one only the GM may read to the GM', () => {
    const decided = (): CombatEvent => cast({ targets: [
      { creature: creature('bob', 'Brannoc'), outcome: 'fail', automatic: [{ result: 'fail', reason: 'Paralyzed' }, { result: 'fail', reason: 'Stunned', hidden: true }] },
      { creature: creature('orc', 'Orc'), outcome: 'fail', automatic: [{ result: 'fail', reason: 'Stunned', hidden: true }] },
    ] });
    expect(projectCombatEvent(decided(), gm())!.targets.map((t) => t.automatic?.length)).toEqual([2, 1]);
    for (const viewer of [player(), player({ controlsActor: true }), player({ seen: seen(['bob', 'orc', 'mage'], ['orc']) })]) {
      const sent = projectCombatEvent(decided(), viewer)!;
      expect(sent.targets[0].automatic).toEqual([{ result: 'fail', reason: 'Paralyzed' }]);
      // Nothing says that something is kept from them.
      expect(sent.targets[1]).toEqual({ creature: creature('orc', 'Orc'), outcome: 'fail' });
      expect(JSON.stringify(sent)).not.toMatch(/Stunned|hidden/);
    }
    // A masked row says how it ended, never why.
    const masked = projectCombatEvent(decided(), player({ seen: seen(['mage']), controlsActor: true }))!;
    expect(masked.targets.map((t) => Object.keys(t).sort())).toEqual([['creature', 'outcome'], ['creature', 'outcome']]);
  });
});

describe('projectCombatEvent: reactions beyond a hit', () => {
  const announced = (more = {}): CombatEvent => {
    const { roll: _roll, ...event } = attack();
    return { ...event, stage: 'awaitingReaction', attackKind: 'melee', announced: { at: 'allyAttacked', request: { kind: 'attack', secretWord: 'Moonblade' }, by: { userId: 'u1', role: 'PLAYER' }, turnsBegun: 0, ...more } };
  };

  it('sends an event that waits before its roll to the GM alone, as one not rolled yet and without what it was asked with', () => {
    const gm = projectCombatEvent(announced(), { ...player(), isGm: true })!;
    expect(gm).toMatchObject({ id: 'e1', stage: 'rolled' });
    expect(gm).not.toHaveProperty('announced');
    for (const viewer of [player(), player({ controlsActor: true }), player({ readByAll: () => true, seen: seen(['pc', 'orc'], ['orc']) })]) expect(projectCombatEvent(announced(), viewer)).toBeNull();
  });

  it('tells not even the GM of an area that holds nobody', () => {
    expect(projectCombatEvent(announced({ empty: true }), { ...player(), isGm: true })).toBeNull();
  });

  it('keeps an open card of a stat block\'s from its own controller too', () => {
    const waiting: CombatEvent = { ...attack(), stage: 'awaitingReaction', dmWindow: true, attackKind: 'melee' };
    const controller = player({ seen: seen(['pc', 'orc'], ['orc']) });
    const sent = projectCombatEvent(waiting, controller)!;
    expect(sent.stage).toBe('rolled');
    expect(JSON.stringify(sent)).not.toMatch(/dmWindow|attackKind/);
  });

  it('sends the damage one takes in another\'s place to GMs only: the players read who took it', () => {
    const event = attack();
    event.targets[0].reactions = [{ name: 'Test Guard', by: creature('bob', 'Brannoc'), damage: 'none', instead: { parts: [{ amount: 13, type: 'slashing' }] } }];
    expect(projectCombatEvent(event, player())!.targets[0].reactions).toEqual([{ name: 'Test Guard', by: creature('bob', 'Brannoc'), damage: 'none' }]);
    expect(projectCombatEvent(event, { ...player(), isGm: true })!.targets[0].reactions![0]).toHaveProperty('instead');
  });

  it('sends a stat block\'s reaction and the points a reaction took off to GMs only, a roll to who reads the reactor\'s', () => {
    const event = attack();
    event.targets[0].reactions = [{ name: 'Parry', by: creature('orc'), ac: 37, hidden: true }, { name: 'Deflect Missiles', by: creature('bob', 'Brannoc'), damage: 'less', reduced: 13, rollId: 'r7' }];
    const sent = projectCombatEvent(event, player())!;
    expect(sent.targets[0].reactions).toEqual([{ name: 'Deflect Missiles', by: creature('bob', 'Brannoc'), damage: 'less' }]);
    expect(projectCombatEvent(event, player({ readByAll: (id) => id === 'bob' }))!.targets[0].reactions?.[0].rollId).toBe('r7');
    event.targets[0].reactions = [event.targets[0].reactions[0]];
    expect(projectCombatEvent(event, player())!.targets[0]).not.toHaveProperty('reactions');
  });

  it('names no reaction of a creature the viewer is not sent: one that stopped the event stays, nameless, any other is left out', () => {
    const by = { ...creature('lurker', 'Lurker') };
    const countered: CombatEvent = { ...plain('cast'), reactions: [{ name: 'Counterspell', by, cancels: true, rollId: 'r8' }] };
    expect(projectCombatEvent(countered, player())!.reactions).toEqual([{ name: 'Reaction', by: { masked: true, name: 'Unknown creature' }, cancels: true }]);
    const failed: CombatEvent = { ...plain('cast'), reactions: [{ name: 'Counterspell', by, failed: true, rollId: 'r8' }] };
    expect(projectCombatEvent(failed, player())).not.toHaveProperty('reactions');
  });
});
