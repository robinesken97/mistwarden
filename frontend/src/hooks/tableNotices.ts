// Added for Mistwarden on 2026-12-25.
/**
 * The words and the buttons of the table's notices (useEffectsSync shows them as toasts): what the server tells the DMs of a death,
 * a curse, a question about an item, and what the DM can do about a fall or a concentration that is over.
 */

import type socketClient from '@/services/socket';
import { api } from '@/services/api';
import { dealFall } from '@/components/campaign/tokenCard/dealFall';
import { withAutomationDefaults } from '@/constants/automation';
import type { ToastAction } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import type { CampaignAutomation } from '@/types/librarySources';
import type { EffectHookEvent } from '@/types/effects';
import type { CharacterDiedEvent, CurseNoticeEvent, CurseRevealedEvent, IdentifyAskedEvent } from '@/types/tableCards';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { apiErrorMessage, errorMessage } from '@/utils/errors';
import { concentrationMode, endConcentration } from '@/utils/sheetMechanics';
import { fallingDamage } from '@/utils/movementCost';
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

/** The height the server's line says ("Harpy falls 30 ft: it is prone."): the token's own may have changed since. */
export const fallenFeet = (text: string): number | null => {
  const feet = / falls (\d+) ft: [^:]*$/.exec(text)?.[1];
  return feet ? Number(feet) : null;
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
 * The DM's button on a turn hook's line, or undefined: the damage of a fall, unless the campaign keeps effects by hand, and the end of
 * a concentration, unless it keeps concentration by hand. `refused` says why it did not work.
 */
export function hookAction(socket: typeof socketClient, event: EffectHookEvent, automation: CampaignAutomation | null | undefined, refused: (why: string) => void): ToastAction | undefined {
  const act = (label: string, work: () => Promise<unknown>): ToastAction => ({
    label, onClick: () => { work().catch((err: unknown) => refused(apiErrorMessage(err) ?? errorMessage(err) ?? 'That did not work. Try again.')); },
  });
  const { tokens, tokensMapId } = useGameStore.getState();
  if (event.effect === 'Falling' && event.tokenId && withAutomationDefaults(automation).effects !== 'manual') {
    const feet = fallenFeet(event.text);
    const token = tokens[event.tokenId];
    return feet !== null && token && fallingDamage(feet).expression ? act('Apply fall damage', () => dealFall(socket, token, tokensMapId, feet)) : undefined;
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
