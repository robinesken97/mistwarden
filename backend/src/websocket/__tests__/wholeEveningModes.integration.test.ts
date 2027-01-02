// Added for Mistwarden on 2027-01-01.
/**
 * Three short stretches of an evening (wholeEvening.integration.test.ts plays the long one): everything on Automatic,
 * everything by hand, and the DM's seat in two places: two pages of one DM pressing the same thing at the same time, then
 * the seat handed on in the middle of a fight (a campaign has one DM). Numbers are worked out by hand from SRD 5.1.
 *
 * The steps of a stretch build on one another. Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { CLERIC, FIGHTER, GOBLIN, heroSheet, OGRE, ROGUE, SPELLS, WIZARD } from '../../__tests__/helpers/eveningParty';
import { at, playing, refusals, SQUARE, type Fight, type Offer, type Event } from '../../__tests__/helpers/eveningPlay';
import { type Seat, Table, until } from '../../__tests__/helpers/eveningTable';
import { AUTOMATION_RULES } from '../../validators/campaigns';

jest.setTimeout(60_000);

/** A table with a lit field: the four heroes in the west, a goblin and an ogre before them, an archer in the east. */
async function fieldTable(table: Table, automation: object) {
  const play = playing(table);
  await table.open();
  const gm = await table.account('Mara', 'GM');
  const { campaign } = await gm.http<{ campaign: { id: string } }>('post', '/api/campaigns', { name: `The Field ${table.run}`, gameSystem: 'FIFTH_EDITION' });
  table.campaignId = campaign.id;
  table.madeCampaigns.push(campaign.id);
  await gm.campaign('put', '', { automation });
  const inviteToken = (await gm.campaign<{ url: string }>('post', '/invite-link', {})).url.split('#')[1];
  const spells: Record<string, string> = {};
  for (const row of SPELLS) spells[row.name] = (await gm.campaign<{ id: string }>('post', '/spells', row)).id;
  const { map } = await gm.campaign<{ map: { id: string } }>('post', '/maps', { name: 'Field', imageUrl: await play.upload('MAP', 'Field'), width: 20, height: 16, gridSize: SQUARE });
  table.mapId = map.id;
  const heroes = {} as Record<'bram' | 'halda' | 'pip' | 'ilvane', Seat>;
  for (const [key, name, hero, square] of [['bram', 'Bram', FIGHTER, at(5, 8)], ['halda', 'Halda', CLERIC, at(3, 8)], ['pip', 'Pip', ROGUE, at(5, 9)], ['ilvane', 'Ilvane', WIZARD, at(3, 10)]] as const) {
    const seat = await table.account(name, 'PLAYER');
    heroes[key] = seat;
    await seat.http('post', '/api/invitations/link/join', { inviteToken });
    seat.characterId = (await seat.http<{ character: { id: string } }>('post', '/api/characters', { name: hero.name, gameSystem: 'FIFTH_EDITION', campaignId: campaign.id, data: heroSheet(hero, 3) })).character.id;
    seat.tokenId = await play.place(hero.name, square, { type: 'player', layer: 'token', visible: true, controlledBy: seat.userId, characterId: seat.characterId, disposition: null, hp: null, showHpBar: false, sightRadius: 0 });
  }
  const ids = {} as Record<'goblin' | 'archer' | 'ogre', string>;
  for (const [key, name, block, square] of [['goblin', 'Goblin', GOBLIN, at(6, 8)], ['archer', 'Goblin archer', GOBLIN, at(14, 8)], ['ogre', 'Ogre', OGRE, at(6, 9)]] as const) {
    const creature = await gm.campaign<{ id: string }>('post', '/creatures', { name, statBlock: block, creatureType: block.creatureType, disposition: 'hostile', displayMode: 'pog' });
    ids[key] = await play.placeCreature(creature.id, block, name, square, true);
  }
  await gm.campaign('put', `/maps/${map.id}/set-current`);
  await gm.campaign('post', '/sessions');
  await Promise.all(table.seats.map((s) => s.sitDown()));
  /** The fight begun in this order. */
  const begin = async (...order: string[]) => {
    for (const tokenId of order) gm.say('initiative.add', { tokenId, mapId: map.id });
    await gm.hears<Fight>('initiative.state', (f) => f.combatants.length === order.length);
    for (const [i, tokenId] of order.entries()) gm.say('initiative.set', { tokenId, mapId: map.id, value: 20 - i });
    await gm.hears<Fight>('initiative.state', (f) => f.combatants.every((c, i) => c.initiative === 20 - i));
    gm.say('initiative.start', { surprised: [] });
    await play.turnOf(order[0]);
  };
  const spell = (name: string, slotLevel?: number) => ({ id: spells[name], name, ...(slotLevel && { slotLevel }) });
  return { ...play, gm, ...heroes, ids, begin, spell };
}

/** One stretch, its steps in order: once one fails the rest are not played. */
function stretch(name: string, steps: (step: (title: string, play: () => Promise<void>) => void, table: Table) => void): void {
  describe(name, () => {
    const table = new Table();
    let broken = '';
    afterAll(() => table.close());
    steps((title, play) => it(title, async () => {
      if (broken) throw new Error(`Not played: an earlier step failed (${broken})`);
      try { await play(); } catch (error) { broken = title; throw error; }
    }), table);
  });
}
const every = (mode: 'auto' | 'manual') => Object.fromEntries(AUTOMATION_RULES.map((rule) => [rule, mode]));

stretch('everything on Automatic', (step, table) => {
  let t: Awaited<ReturnType<typeof fieldTable>>;
  step('a hit lands by itself, and a turn gives no second action', async () => {
    t = await fieldTable(table, { ...every('auto'), playerResults: 'apply' });
    const { pip, bram, halda, ilvane, ids } = t;
    await t.begin(pip.tokenId, ids.ogre, bram.tokenId, ids.archer, halda.tokenId, ilvane.tokenId, ids.goblin);
    // 14 + 5 against 11; 4 + 3.
    table.dice([14, 20], [4, 6]);
    const { eventId } = await pip.must('combat.request', t.attackOf(pip.tokenId, ids.ogre, 5, 'Shortsword', '1d6+3', 'piercing'));
    await t.gm.hears<Event>('combat.event', (e) => e.id === eventId && e.stage === 'applied');
    expect((await t.stored(ids.ogre)).hp).toMatchObject({ current: 52 });
    const second = await pip.ask('combat.request', t.attackOf(pip.tokenId, ids.ogre, 5, 'Shortsword', '1d6+3', 'piercing'));
    expect(second).toEqual({ ok: false, error: 'The attacks of this turn are used' });
    // 25 feet are five squares: a sixth is not walked.
    t.move(pip, pip.tokenId, [5, 15]);
    await until(() => refusals(pip).length > 0, 'the move to be refused');
    expect(refusals(pip)).toEqual(['That is 30 ft, 25 ft left this turn']);
    expect((await t.stored(pip.tokenId)).position).toEqual(at(5, 9));
    await table.check('automatic: Pip');
    await t.endTurn(pip, pip.tokenId);
  });

  step("the ogre's blow lands, and walking off costs it an opportunity attack", async () => {
    const { pip, bram, gm, ids } = t;
    await t.turnOf(ids.ogre);
    table.dice([16, 20], [5, 8], [6, 8]);
    const blow = await t.creatureAttack(ids.ogre, pip.tokenId, 6, 'Greatclub', '2d8 + 4', 'bludgeoning');
    expect(blow).toMatchObject({ roll: { total: 22 } });
    await t.hitPointsAre(pip, 6);
    t.move(gm, ids.ogre, [7, 10], [8, 11]);
    await t.standsAt(ids.ogre, 8, 11);
    const offer = await bram.hears<Offer & { mode: string }>('reaction.offer');
    expect(offer).toMatchObject({ kind: 'opportunityAttack', mode: 'auto' });
    await bram.must('reaction.resolve', { id: offer.id, choice: 'use' });
    // 19 on the die: a critical hit for a Champion, 2d8 + 3 + 2 (Dueling): 7 + 4 + 5.
    table.dice([19, 20], [7, 8], [4, 8]);
    const { eventId } = await bram.must('combat.request', t.attackOf(bram.tokenId, ids.ogre, 5, 'Longsword', '1d8+5', 'slashing'));
    expect(await gm.hears<Event>('combat.event', (e) => e.id === eventId && e.stage === 'applied')).toMatchObject({ roll: { total: 24 }, targets: [{ critical: true, damage: { amount: 16 } }] });
    await table.barrier();
    expect((await t.stored(ids.ogre)).hp).toMatchObject({ current: 36 });
    await table.check('automatic: the ogre');
    await t.endTurn(gm, ids.ogre);
  });

  step('Bless comes into force with the cast, and a concentration save is rolled as the arrow hits', async () => {
    const { bram, halda, ilvane, gm, ids } = t;
    await t.turnOf(bram.tokenId);
    await t.endTurn(bram, bram.tokenId);
    await t.turnOf(ids.archer);
    await t.endTurn(gm, ids.archer);
    await t.turnOf(halda.tokenId);
    await halda.must('combat.request', { kind: 'effect', mapId: table.mapId, actorTokenId: halda.tokenId, targetTokenIds: [halda.tokenId, bram.tokenId, ilvane.tokenId], requestId: randomUUID(), spell: t.spell('Bless', 1) });
    await t.spendSlot(halda, 1, { spell: 'Bless', duration: 'Concentration, up to 1 minute' });
    await gm.hears<{ effects: Array<{ pending: boolean; effect: { name: string } }> }>('effects.state', (e) => e.effects.filter((x) => x.effect.name === 'Bless' && !x.pending).length === 3);
    await t.endTurn(halda, halda.tokenId);
    await t.turnOf(ilvane.tokenId);
    // Burning Hands at the ogre: 3d6 = 2 + 3 + 5, its save 15 - 1 makes it half.
    t.move(ilvane, ilvane.tokenId, [4, 11], [5, 11]);
    await t.standsAt(ilvane.tokenId, 5, 11);
    table.dice([2, 6], [3, 6], [5, 6], [15, 20]);
    const { eventId } = await ilvane.must('combat.request', {
      kind: 'save', mapId: table.mapId, actorTokenId: ilvane.tokenId, targetTokenIds: [ids.ogre], requestId: randomUUID(), ability: 'dex',
      area: { shape: 'cone', anchorX: 5.5 * SQUARE, anchorY: 11.5 * SQUARE, angle: 0, sizeFt: 15 }, damage: { expression: '3d6', parts: [{ expression: '3d6', type: 'fire' }] }, spell: t.spell('Burning Hands', 1),
    });
    await t.spendSlot(ilvane, 1);
    await gm.hears<Event>('combat.event', (e) => e.id === eventId && e.stage === 'applied');
    await table.barrier();
    expect((await t.stored(ids.ogre)).hp).toMatchObject({ current: 31 });
    await t.endTurn(ilvane, ilvane.tokenId);
    await t.turnOf(ids.goblin);
    // The goblin turns on Halda: 17 + 4 hits 18, 3 + 2. Her save against DC 10: 4 + 2, and 2 from Bless: lost, and Bless with it.
    t.move(gm, ids.goblin, [5, 7], [4, 7]);
    await t.standsAt(ids.goblin, 4, 7);
    table.dice([17, 20], [3, 6], [4, 20], [2, 4]);
    await t.creatureAttack(ids.goblin, halda.tokenId, 4, 'Scimitar', '1d6 + 2', 'slashing');
    await t.hitPointsAre(halda, 22);
    // On Automatic the player's page asks for the roll itself.
    expect((await t.sheet(halda)).data.concentration.pendingSaves).toMatchObject([{ dc: 10, damage: 5 }]);
    halda.say('concentration.roll', { characterId: halda.characterId, mode: 'normal', tokenId: halda.tokenId, mapId: table.mapId });
    expect(await halda.hears('concentration.result')).toMatchObject({ total: 8, passed: false, ended: true });
    expect((await t.sheet(halda)).data.concentration ?? null).toBeNull();
    await until(async () => !gm.last<{ effects: Array<{ effect: { name: string } }> }>('effects.state')!.effects.some((e) => e.effect.name === 'Bless'), 'Bless to end');
    await table.check('automatic: the round');
    await t.endTurn(gm, ids.goblin);
  });

  step('Pip falls, saves against death by himself, and is healed', async () => {
    const { pip, halda, bram, gm, ids } = t;
    await t.turnOf(pip.tokenId);
    await t.endTurn(pip, pip.tokenId);
    await t.turnOf(ids.ogre);
    t.move(gm, ids.ogre, [7, 10], [6, 10]);
    await t.standsAt(ids.ogre, 6, 10);
    table.dice([10, 20], [1, 8], [2, 8]);
    await t.creatureAttack(ids.ogre, pip.tokenId, 6, 'Greatclub', '2d8 + 4', 'bludgeoning');
    await t.hitPointsAre(pip, 0);
    await t.endTurn(gm, ids.ogre);
    for (const [seat, tokenId] of [[bram, bram.tokenId], [gm, ids.archer], [halda, halda.tokenId], [t.ilvane, t.ilvane.tokenId], [gm, ids.goblin]] as const) { await t.turnOf(tokenId); await t.endTurn(seat, tokenId); }
    await t.turnOf(pip.tokenId);
    await table.barrier();
    expect((await t.sheet(pip)).data).toMatchObject({ hp: { current: 0 }, deathSaves: { successes: 0, failures: 0 } });
    table.dice([20, 20]);
    pip.say('deathSave.roll', { characterId: pip.characterId });
    // A natural 20: 1 hit point, and awake.
    await t.hitPointsAre(pip, 1);
    await until(async () => (await t.sheet(pip)).data.conditions.join() === 'prone', 'Pip to wake');
    expect((await t.sheet(pip)).data.deathSaves).toEqual({ successes: 0, failures: 0 });
    await table.check('automatic: the end');
  });
});

stretch('everything by hand, with dice on the table', (step, table) => {
  let t: Awaited<ReturnType<typeof fieldTable>>;
  step('an attack is told and nothing lands: the DM writes the damage down', async () => {
    t = await fieldTable(table, { ...every('manual'), dice: 'table' });
    const { pip, gm, ids } = t;
    await t.begin(pip.tokenId, ids.ogre, t.bram.tokenId, t.halda.tokenId);
    const { eventId } = await pip.must('combat.request', { ...t.attackOf(pip.tokenId, ids.ogre, 5, 'Shortsword', '1d6+3', 'piercing'), typed: [14] });
    await table.barrier();
    // 19 hits, which the DM reads and the player is told; no damage is rolled for him.
    expect(t.eventOf(gm, eventId!)).toMatchObject({ roll: { total: 19 }, targets: [{ outcome: 'hit' }] });
    expect(t.eventOf(gm, eventId!)!.damage).toBeUndefined();
    expect((await t.stored(ids.ogre)).hp).toMatchObject({ current: 59 });
    await gm.campaign('put', `/maps/${table.mapId}/tokens/${ids.ogre}`, { hpChange: { delta: -7 } });
    expect((await t.stored(ids.ogre)).hp).toMatchObject({ current: 52 });
    // No rule holds him back: a second attack and a long walk are the table's to judge.
    expect(await pip.ask('combat.request', { ...t.attackOf(pip.tokenId, ids.ogre, 5, 'Shortsword', '1d6+3', 'piercing'), typed: [3] })).toMatchObject({ ok: true });
    t.move(pip, pip.tokenId, [5, 15]);
    await t.standsAt(pip.tokenId, 5, 15);
    t.move(pip, pip.tokenId, [5, 9]);
    await t.standsAt(pip.tokenId, 5, 9);
    await table.check('by hand: Pip');
    await t.endTurn(pip, pip.tokenId);
  });

  step('no card asks for anything: hit points, conditions and death saves are written by hand', async () => {
    const { pip, bram, halda, gm, ids } = t;
    await t.turnOf(ids.ogre);
    t.move(gm, ids.ogre, [7, 10], [8, 11]);
    await t.standsAt(ids.ogre, 8, 11);
    await gm.must('character.hp.update', { characterId: pip.characterId, delta: -21 });
    await t.hitPointsAre(pip, 0);
    await table.barrier();
    for (const seat of [bram, pip, gm]) expect(seat.of('reaction.offer')).toEqual([]);
    expect(pip.of('deathSave.prompt')).toEqual([]);
    await t.saveSheet(halda, () => ({ concentration: { spell: 'Bless', startedAt: new Date().toISOString() } }));
    await gm.must('character.hp.update', { characterId: halda.characterId, delta: -5 });
    await t.hitPointsAre(halda, 22);
    // The save she owes is noted for her to roll; the spell stays hers until she says otherwise.
    expect((await t.sheet(halda)).data.concentration).toMatchObject({ spell: 'Bless', pendingSaves: [{ dc: 10, damage: 5 }] });
    // Two failures marked by hand, and healing written by the DM.
    await t.saveSheet(pip, () => ({ deathSaves: { successes: 0, failures: 2 } }));
    await gm.must('character.hp.update', { characterId: pip.characterId, delta: 5 });
    await t.hitPointsAre(pip, 5);
    // Nothing is reset for him: the marks are his to take off.
    expect((await t.sheet(pip)).data.deathSaves).toEqual({ successes: 0, failures: 2 });
    await table.check('by hand: the end');
  });
});

stretch("the DM's seat in two places", (step, table) => {
  let t: Awaited<ReturnType<typeof fieldTable>>;
  let tablet: Seat;
  step('two pages of the DM press the same thing at once, and it happens once', async () => {
    t = await fieldTable(table, {});
    const { gm, pip, bram, ids } = t;
    tablet = await table.secondPage(gm);
    await tablet.sitDown();
    await t.begin(pip.tokenId, ids.ogre, bram.tokenId, ids.goblin);
    table.dice([14, 20], [4, 6]);
    const { eventId } = await pip.must('combat.request', t.attackOf(pip.tokenId, ids.ogre, 5, 'Shortsword', '1d6+3', 'piercing'));
    await tablet.hears<Event>('combat.event', (e) => e.id === eventId && e.stage === 'resolved');
    const both = await Promise.all([gm.ask('combat.apply', { eventId }), tablet.ask('combat.apply', { eventId })]);
    expect(both.filter((a) => a.ok)).toHaveLength(1);
    await table.barrier();
    expect((await t.stored(ids.ogre)).hp).toMatchObject({ current: 52 });
    const { turnId } = gm.last<Fight>('initiative.state')!;
    const passes = await Promise.all([gm.ask('initiative.next', { turnId }), tablet.ask('initiative.next', { turnId })]);
    expect(passes.map((a) => a.advanced).sort()).toEqual([false, true]);
    await table.barrier();
    expect(gm.last<Fight>('initiative.state')!.currentTokenId).toBe(ids.ogre);
    expect(tablet.last<Fight>('initiative.state')).toEqual(gm.last<Fight>('initiative.state'));
    // The same gift, pressed on both: one gift.
    const gift = { requestId: randomUUID(), gives: [{ characterId: pip.characterId, coins: { gp: 5 } }] };
    await Promise.all([gm.campaign('post', '/loot/give', gift), tablet.campaign('post', '/loot/give', gift)]);
    expect((await t.sheet(pip)).data.currency.gp).toBe(20);
    // Different changes at the same moment: each stands.
    await Promise.all([
      gm.campaign('put', `/maps/${table.mapId}/tokens/${ids.ogre}`, { hpChange: { delta: -3 } }), tablet.campaign('put', `/maps/${table.mapId}/tokens/${ids.ogre}`, { hpChange: { delta: -4 } }),
      tablet.campaign('put', `/maps/${table.mapId}/tokens/${ids.goblin}`, { conditions: ['Poisoned'] }),
    ]);
    expect((await t.stored(ids.ogre)).hp).toMatchObject({ current: 45 });
    expect((await t.stored(ids.goblin)).conditions).toEqual(['Poisoned']);
    await table.check('two pages');
  });

  step('the seat goes to a co-DM in the middle of the fight: the new one has what was hidden, the old one no more', async () => {
    const { gm, pip, ids } = t;
    const sam = await table.account('Sam', 'PLAYER');
    await sam.http('post', '/api/invitations/link/join', { inviteToken: (await gm.campaign<{ url: string }>('post', '/invite-link', {})).url.split('#')[1] });
    await sam.sitDown();
    await gm.campaign('put', `/maps/${table.mapId}/tokens/${ids.archer}`, { visible: false });
    table.hide('the archer', new RegExp(ids.archer));
    table.hide('the stat blocks', /"challengeRating"/);
    await table.barrier();
    for (const seat of table.players) { seat.heard = []; seat.read = []; }
    await table.check('before the seat moves');
    const order = gm.last<Fight>('initiative.state')!;
    await gm.campaign('put', '/gm', { userId: sam.userId });
    await sam.hears('campaign.gm.transferred');
    table.handSeat(sam, gm, tablet);
    for (const seat of [sam, gm, tablet]) { seat.heard = []; seat.read = []; }
    await table.check('the seat has moved');
    expect(sam.last('initiative.state')).toEqual(order);
    expect(await gm.ask('initiative.next', { turnId: order.turnId })).toMatchObject({ ok: false });
    expect(await sam.ask('initiative.next', { turnId: order.turnId })).toMatchObject({ ok: true });
    expect((await gm.agent.put(`/api/campaigns/${table.campaignId}/maps/${table.mapId}/tokens/${ids.ogre}`).send({ hpChange: { delta: -1 } })).status).toBe(403);
    await sam.must('combat.request', t.attackOf(ids.ogre, pip.tokenId, 6, 'Greatclub', '2d8 + 4', 'bludgeoning'));
    await table.check('the new DM plays on');
  });
});
