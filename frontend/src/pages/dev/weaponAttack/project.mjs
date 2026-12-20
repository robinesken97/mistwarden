// Added for Mistwarden on 2026-12-20.
// ============================================
// Writes events.json for /dev/weapon-attack: each fixture event below as the server stores it (checked with the server's own
// CombatEventSchema), run once through the server's real projectCombatEvent for each viewer. No player's copy is written by hand.
//   cd backend && node ../frontend/src/pages/dev/weaponAttack/project.mjs
// The viewers' rules are viewersFor's (backend/src/services/combatEvents.ts): the party's sheets are read by all, a creature by the DM alone.
// Viewers: gm | player (Brann's player, the switch "Players see AC and DC" off) | numbers (the same, switch on).
// ============================================

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const backend = new URL('../../../../../backend/', import.meta.url);
const require = createRequire(new URL('package.json', backend));
require('ts-node').register({ transpileOnly: true, project: fileURLToPath(new URL('tsconfig.json', backend)) });
const { projectCombatEvent } = require('./src/services/combatEventView.ts');
const { CombatEventSchema } = require('./src/validators/combatEvent.ts');

const PARTY = ['brann', 'maren', 'tamsin'];
const CREATURES = ['goblin', 'bandit', 'fanatic', 'imp', 'scout', 'ogre'];
const brann = { tokenId: 'brann', mapId: 'm1', name: 'Brann', characterId: 'c-brann' };
const goblin = { tokenId: 'goblin', mapId: 'm1', name: 'Goblin Boss' };
const bandit = { tokenId: 'bandit', mapId: 'm1', name: 'Bandit Captain' };

const attack = (id, over, target) => ({
  id, kind: 'attack', stage: 'resolved', groupId: null, actor: brann, against: { kind: 'ac' }, weapon: { name: 'Longsword' },
  round: 2, turn: brann, actorTurnsBegun: 2, secret: false, byPlayer: true, createdAt: '2026-12-20T10:00:00.000Z', ...over, targets: [target],
});
const cover = { label: 'Half cover +2 AC', amount: 2 };
const hitRoll = { rollId: 'r-hit', total: 20, face: 14, mode: 'advantage' };
/** 1d8+3 slashing: 5 + 3. `parts`, `unread`: GMs only, so the copy proves they are taken out. */
const hit = (stage) => attack('ev-hit', {
  stage, roll: hitRoll, damage: { rollId: 'r-hit-damage', parts: [{ amount: 8, type: 'slashing' }], total: 8, traits: { magical: false } },
}, { creature: goblin, ac: 17, cover, outcome: 'hit', damage: { amount: 8, applied: stage === 'applied', defenses: [], parts: [{ amount: 8, level: null, sources: [], type: 'slashing', from: 8 }] } });

const EVENTS = {
  hit: hit('resolved'),
  hitApplied: hit('applied'),
  miss: attack('ev-miss', { roll: { rollId: 'r-miss', total: 13, face: 7, mode: 'advantage' } }, { creature: goblin, ac: 17, cover, outcome: 'miss' }),
  missApplied: attack('ev-miss', { stage: 'applied', roll: { rollId: 'r-miss', total: 13, face: 7, mode: 'advantage' } }, { creature: goblin, ac: 17, cover, outcome: 'miss' }),
  // Step 5 B: the hit stands and no damage is rolled yet (the server has no such step: luecken.md A3).
  asked: attack('ev-hit', { stage: 'rolled', roll: hitRoll }, { creature: goblin, ac: 17, cover, outcome: 'hit' }),
  // A creature's attack names no weapon today (creatureActionRequest) and is the DM's own, so not byPlayer.
  npc: (() => {
    const { weapon: _weapon, byPlayer: _byPlayer, ...event } = attack('ev-npc', { actor: bandit, turn: bandit, roll: { rollId: 'r-npc', total: 17, face: 12 }, damage: { rollId: 'r-npc-damage', parts: [{ amount: 7, type: 'slashing' }], total: 7, traits: { magical: false } } },
      { creature: brann, ac: 16, outcome: 'hit', damage: { amount: 7, applied: false, defenses: [], parts: [{ amount: 7, level: null, sources: [], type: 'slashing', from: 7 }] } });
    return event;
  })(),
};

const all = new Set([...PARTY, ...CREATURES]);
const viewer = (event, seeTargetNumbers) => ({
  isGm: false,
  seen: { tokenIds: all, characterIds: new Set(PARTY.map((id) => `c-${id}`)), controlled: new Set(['brann']), raw: new Map(), sent: all },
  controlsActor: event.actor.tokenId === 'brann',
  readsHp: (id) => PARTY.includes(id), readsSave: (id) => PARTY.includes(id), readByAll: (id) => PARTY.includes(id), namesSheet: () => true,
  seeTargetNumbers, seeDefenses: false,
});

const out = Object.fromEntries(Object.entries(EVENTS).map(([key, event]) => {
  CombatEventSchema.parse(event);
  return [key, { gm: projectCombatEvent(event, { ...viewer(event, true), isGm: true }), player: projectCombatEvent(event, viewer(event, false)), numbers: projectCombatEvent(event, viewer(event, true)) }];
}));
writeFileSync(new URL('events.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log('events.json:', Object.keys(out).join(', '));
