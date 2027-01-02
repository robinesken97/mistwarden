// Added for Mistwarden on 2027-01-02.
/**
 * States that go with another one (model.ts FeatureState `with`): natural weapons picked as a rage begins.
 *
 * - As that state begins its holder is asked by a card which of them (a choice is asked in `auto` too), and the one picked is switched on as by
 *   its button on the sheet (featureStates.ts switchOn). A card let pass leaves the buttons. Outside a fight, and with effects by hand, it is said.
 * - They are over with that state, by any path (`endHanging`, from clearEffectConditions). Where the sheet keeps it by name alone they count for
 *   nothing once it is off there (rules/effects/states.ts statesOn).
 */

import { randomUUID } from 'crypto';
import type { Character } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { readEffects } from '../utils/rules/effects/model';
import { switchableStates } from '../utils/rules/effects/evaluate';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { getState } from '../websocket/initiativeState';
import { bestEffort, getSocketInstance } from '../websocket/utils';
// Cycles (each reaches this file), used at call time only.
import { oneAtATime } from './combatEvents';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { campaignEffectsMode, endRows, inForce, resendEffects, type EffectMember } from './effects';
import { switchOn } from './featureStates';
import { say } from './featureTurn';
import { holderOfCharacter } from './moments';
import { endOffer, offerOpen, offerReaction, reactionTimeoutMs } from './reactions';
import { campaignSettings } from './turnEconomy';

/** "Test Maw (Fangs)" is offered as "Fangs". */
const optionName = (name: string): string => /\(([^)]*)\)\s*$/.exec(name)?.[1] ?? name;

/** The state `key` of this character has begun, in the open: which of those that go with it? Never throws. */
export async function askPicks(io: Server, member: EffectMember, character: Pick<Character, 'id' | 'name' | 'userId' | 'gameSystem' | 'data'>, key: string): Promise<void> {
  await bestEffort('states.pick', async () => {
    const { campaignId } = member;
    const states = switchableStates(sheetAsRead(character.gameSystem, character.data)).filter((s) => s.with === key && !s.notBegun);
    // One card for each group: of one kind of weapon and another each has its own.
    for (const group of new Set(states.map((s) => s.group ?? s.key))) {
      const offered = states.filter((s) => (s.group ?? s.key) === group);
      const name = offered[0].name.replace(/\s*\([^)]*\)\s*$/, '');
      const holder = await holderOfCharacter(campaignId, character.id);
      const fight = getState(campaignId);
      const token = holder?.mapId && fight.combatants.some((c) => c.tokenId === holder.token.id) ? holder.token : null;
      if (!token || !fight.active || (await campaignEffectsMode(campaignId)) === 'manual') {
        await say(io, campaignId, character, name.slice(0, 100), `pick one on the sheet: ${offered.map((s) => optionName(s.name)).join(', ')}`, holder?.token.visible === false);
        continue;
      }
      await offerReaction(io, campaignId, token, {
        kind: 'event', reactorTokenId: token.id, mapId: holder!.mapId!, reactorName: tokenDisplayName(token), triggerTokenId: null, triggerName: null,
        title: name, text: `${name}: which ${offered.every((s) => s.effect.modifiers.some((m) => m.kind === 'attack')) ? 'weapon' : 'one'}?`, mode: 'auto', options: offered.map((s) => ({ key: s.key, name: optionName(s.name) })), free: true,
      }, reactionTimeoutMs((await campaignSettings(campaignId)).automation), (server, card, choice, by, answer) => oneAtATime(card.id, async () => {
        if (!offerOpen(card.id)) return { ok: false, error: 'That is over' };
        if (choice === 'use') {
          const picked = offered.find((s) => s.key === (answer.option ?? (offered.length === 1 ? offered[0].key : undefined)));
          if (!picked) return { ok: false, error: 'Pick one of those offered' };
          const on = await switchOn(server, member, { targets: [{ characterId: character.id }], effect: picked.effect, sourceCharacterId: character.id });
          if (!on.ok) return on;
        }
        await endOffer(server, card.id, choice, by);
        return { ok: true };
      }), { on: `pick:${randomUUID()}`, turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[token.id] ?? 0, free: true });
    }
  });
}

/** These rows are over: so are the states that went with one of theirs, unless another row still gives it. Never throws. */
export async function endHanging(rows: ReadonlyArray<EndedRow>): Promise<void> {
  const over = rows.flatMap((r) => { const key = readEffects([r.effect])?.[0]?.inState?.key; return key && !r.pending ? [{ key, on: { campaignId: r.campaignId, targetCharacterId: r.targetCharacterId, targetTokenId: r.targetTokenId } }] : []; });
  for (const { key, on } of over) await bestEffort('states.hanging', async () => {
    const hangs = { ...inForce(on.campaignId), ...on, effect: { path: ['inState', 'with'], equals: key } };
    if ((await prisma.activeEffect.count({ where: hangs })) === 0) return;
    if ((await prisma.activeEffect.count({ where: { ...hangs, effect: { path: ['inState', 'key'], equals: key } } })) > 0) return;
    const ended: EndedRow[] = [];
    await endRows(prisma, hangs, ended);
    await resendEffects(on.campaignId, getSocketInstance());
    await clearEffectConditions(ended);
  });
}
