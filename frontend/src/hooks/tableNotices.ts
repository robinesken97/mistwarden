// Added for Mistwarden on 2026-12-25.
/**
 * The words and the buttons of the table's notices (useEffectsSync shows them as toasts): what the server tells the DMs of a death,
 * a curse, a question about an item, and what the DM can do about a fall or a concentration that is over.
 */

import type socketClient from '@/services/socket';
import { api } from '@/services/api';
import type { ToastAction } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import type { CampaignAutomation } from '@/types/librarySources';
import type { EffectHookEvent, TokenFallRequest, TokenUnseatRequest } from '@/types/effects';
import type { CharacterDiedEvent, CurseNoticeEvent, CurseRevealedEvent, IdentifyAskedEvent } from '@/types/tableCards';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { apiErrorMessage, errorMessage } from '@/utils/errors';
import { concentrationMode, endConcentration } from '@/utils/sheetMechanics';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

/** A character by its token's name on the map, where the event carries no name. */
function characterName(characterId: string): string {
  const token = Object.values(useGameStore.getState().tokens).find((t) => t.characterId === characterId);
  return token ? tokenDisplayName(token) : 'A character';
}

export const diedText = ({ characterId, attuned }: CharacterDiedEvent) =>
  `${characterName(characterId)} died, attuned to ${attuned === 1 ? '1 item' : `${attuned} items`}. The attunement ends with death: end it on the sheet.`;

export const curseText = ({ characterName: who, name, why }: CurseNoticeEvent) =>
  why === 'unclear' ? `${name} of ${who} may have shown its curse. Decide on the sheet.`
    : why === 'gone' ? `${name} of ${who} carries a curse and has another name now. Look at the sheet.`
      : `${who} laid down ${name}, which carries a curse.`;

export const revealedText = ({ characterName: who, name }: CurseRevealedEvent) => `${name} of ${who} is cursed.`;

export const identifyText = ({ characterName: who, name, secretIds }: IdentifyAskedEvent) =>
  `Identify asked on the sheet of ${who}: ${name}.${secretIds.length === 0 ? ' It is an ordinary item.' : ''}`;

export const secretsText = ({ characterId }: { characterId: string }) => {
  const name = characterName(characterId);
  return name === 'A character' ? 'The hidden item notes of a character changed.' : `The hidden item notes of ${name} changed.`;
};

/** Ends what a creature concentrates on: a character's on its sheet, as its own notice does; a creature's on its token, else by the effects it holds. */
async function stopConcentrating(socket: typeof socketClient, { characterId, tokenId }: EffectHookEvent): Promise<void> {
  if (characterId) {
    const { character } = await api.getCharacter(characterId);
    const { sheet, dropped } = endConcentration(character.data as FifthEditionCharacterData);
    if (dropped) await api.updateCharacter(characterId, { data: sheet, updatedAt: character.updatedAt });
    return;
  }
  const { tokens, tokensMapId } = useGameStore.getState();
  if (tokenId && tokensMapId && tokens[tokenId]?.creatureState?.concentration) {
    await socket.updateCreature({ mapId: tokensMapId, tokenId, concentration: { end: true } });
    return;
  }
  // Held by effects the DM put on by hand alone.
  const held = () => useGameStore.getState().effects.filter((e) => e.concentrationOf === tokenId);
  for (const { id } of held()) {
    // The first may have taken the others with it. A refusal is said by the socket's `error` listeners.
    if (held().some((e) => e.id === id)) await socket.emitEffectEnd(id);
  }
}

/** The id of the notice that offers to end an effect, so that it goes with the effect. */
export const endsToast = (effectId: string) => `ends:${effectId}`;

/** `ends` of a rage the sheet keeps by hand: no effect row stands for it. */
export const SHEET_RAGE = 'sheet:rage';

/** The button on a line about an effect that may be over ("End rage"), for the DM and its player. `refused` says why it did not work; one that is over already is what the press asked for. */
export const endAction = (socket: Pick<typeof socketClient, 'emitEffectEnd' | 'endSheetRage'>, { effect, ends, characterId }: EffectHookEvent & { ends: string }, refused: (why: string) => void): ToastAction => ({
  label: `End ${effect.toLowerCase()}`,
  // Two characters may each keep one by hand: a notice of its own for each.
  toastId: endsToast(ends === SHEET_RAGE ? `${ends}:${characterId}` : ends),
  onClick: () => {
    if (ends === SHEET_RAGE && characterId) void socket.endSheetRage(characterId);
    else void socket.emitEffectEnd(ends, undefined, true).then((answer) => { if (!answer.ok && answer.error !== 'Effect not found') refused(answer.error); });
  },
});

/**
 * The DM's button on a turn hook's line, or undefined: a fall that waits for the DM or can be taken back, and the end of
 * a concentration, unless the campaign keeps concentration by hand. `refused` says why it did not work. `askTotal` asks for the
 * dice of a fall thrown at the table, null where the window was cancelled.
 */
export function hookAction(socket: typeof socketClient, event: EffectHookEvent, automation: CampaignAutomation | null | undefined, refused: (why: string) => void, askTotal: (expression: string) => Promise<number | null>): ToastAction | undefined {
  const act = (label: string, work: () => Promise<unknown>, toastId?: string): ToastAction => ({
    label, ...(toastId && { toastId }), onClick: () => { work().catch((err: unknown) => refused(apiErrorMessage(err) ?? errorMessage(err) ?? 'That did not work. Try again.')); },
  });
  if (event.fall) {
    const { fall } = event;
    const send = async (request: TokenFallRequest) => { const answer = await socket.fall(request); if (!answer.ok) throw new Error(answer.error); };
    // One notice for a fall: the line of its end, with Take back, stands in the place of the one that asked.
    if ('undo' in fall) return act('Take back', () => send({ undo: fall.undo }), `fall:${fall.undo}`);
    return act(fall.expression ? 'Apply fall damage' : 'Land it', async () => {
      const total = fall.types && fall.expression ? await askTotal(fall.expression) : undefined;
      if (total !== null) await send({ fallId: fall.id, ...(total !== undefined && { typed: { total } }) });
    }, `fall:${fall.id}`);
  }
  if (event.ride) {
    const { ride } = event;
    const send = (label: string, request: TokenUnseatRequest) => act(label, async () => { const answer = await socket.unseat(request); if (!answer.ok) throw new Error(answer.error); });
    return 'undo' in ride ? send('Take back', { undo: ride.undo }) : send('Bring it down', { id: ride.id });
  }
  if (event.ask) {
    const { ask } = event;
    return act('Ask for the check', async () => { const answer = await socket.requestCheck(ask); if (!answer.ok) throw new Error(answer.error); });
  }
  // The server's own id for it (backend services/bindingConditions.ts noticeRow), so no effect of that name is meant.
  if (event.effect === 'Concentration' && event.effectId?.startsWith('incapacitated:') && concentrationMode(automation ?? undefined) !== 'manual') {
    return act('End concentration', () => stopConcentrating(socket, event));
  }
  return undefined;
}
