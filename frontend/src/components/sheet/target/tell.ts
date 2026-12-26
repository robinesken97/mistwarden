// Added for Mistwarden on 2026-12-26.
/**
 * A cast that names no target and rolls nothing by the server (Fog Cloud, Misty Step, an attack by hand): told to the server as
 * its `cast` request, so that concentration, Counterspell, the action, voice and Silence count there too. What it costs is spent on
 * an ok answer, as with targets. It goes through the bar (targetStore.ts), which says a refusal and offers "Cast anyway".
 */

import type { ReactNode } from 'react';
import { chooseTargets, sendTargets, useTargets } from '@/stores/targetStore';
import type { CombatCasting, CombatCastRequest } from '@/utils/rules/effects/combatEvent';
import { secretOf, spellSent, type RequestContext } from '@/utils/combatRequests';
import { sendPress, type PressSend } from './request';
import { lastingSpellOf } from '@/utils/rules/effects/lasting';

export interface ToldCast extends Pick<PressSend, 'ask' | 'turn' | 'cast' | 'agreed' | 'after'> {
  ctx: Pick<RequestContext, 'mapId' | 'actorTokenId' | 'secret'>;
  source: { key: string; name: string; symbol: ReactNode; sheet: string };
  spell: { id?: string; name: string; level: number | null };
  casting?: CombatCasting;
  said?: CombatCastRequest['said'];
  /** The pick ended and nothing was cast (targetStore.ts). */
  dropped?: () => void;
}

/**
 * True once it is taken with nothing left to say: the caller may put its own word in the bar.
 * Greater Restoration and Remove Curse ask at whom first (the DM is then asked which change ends): false at once, and `cast.run` takes it on the pick.
 */
export async function tellCast({ ctx, source, spell, casting, said, dropped, ...press }: ToldCast): Promise<boolean> {
  const send = sendPress({
    ...press,
    pressed: {
      need: null, self: true, attack: false,
      build: (targets) => ({ ok: true, notCarried: [], spent: [], requests: [{
        kind: 'cast', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...targets], spell: spellSent(spell, { id: spell.id ?? '' }, spell.level), ...(casting && { casting }), ...(said && { said }), ...secretOf(ctx as RequestContext),
      }] }),
    },
  });
  const choice = {
    mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, secret: !!ctx.secret, source, self: true, dropped,
    // The log shows it: nothing to read in the bar but a warning.
    send: async (...how: Parameters<typeof send>) => { const sent = await send(...how); return sent.ok ? { ...sent, eventIds: [] } : sent; },
  };
  const untargeted = async () => {
    chooseTargets({ ...choice, reachFt: null, without: null, need: { kind: 'several', min: 0, max: 0 } }, true);
    await sendTargets();
    const { choice: open, result } = useTargets.getState();
    return !open && !result;
  };
  if (!lastingSpellOf(spell.name)) return untargeted();
  chooseTargets({ ...choice, reachFt: { near: 5 }, without: () => void untargeted(), need: { kind: 'one' } }, true);
  return false;
}
