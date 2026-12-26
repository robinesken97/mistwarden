// Added for Mistwarden on 2026-12-25.
/** The way back from the log to a hit whose damage nobody has rolled. */
import { beforeEach, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import { useOpenSheet } from '@/stores/openSheetStore';
import { useTargets } from '@/stores/targetStore';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { OpenHitButton } from '../hits';

const hit = (more: object = {}) => ({
  id: 'e1', kind: 'attack', stage: 'rolled', actor: { tokenId: 'pc', mapId: 'm', name: 'Aldra' }, weapon: { name: 'Longsword' }, targets: [{ outcome: 'hit' }], awaitsDamage: true, damageQuestion: {}, ...more,
}) as unknown as CombatEventSent;
const show = (event: CombatEventSent, characterId: string | null = 'c1') => {
  useGameStore.setState({ tokens: { pc: { id: 'pc', characterId } } as never });
  useCombatEvents.setState({ events: { e1: event } });
  return render(<OpenHitButton entryKey="event:e1" />);
};
beforeEach(() => useTargets.setState({ choice: null, result: null, sent: {}, aside: ['e1'] }));

it('opens the sheet it belongs to and asks for the damage again', () => {
  show(hit());
  fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
  expect(useTargets.getState()).toMatchObject({ aside: [], result: { source: { name: 'Longsword', sheet: 'c1' }, actorTokenId: 'pc', eventIds: ['e1'] } });
  expect(useOpenSheet.getState()).toMatchObject({ asked: { characterId: 'c1', tokenId: 'pc', quiet: true } });
  act(() => useCombatEvents.setState({ events: { e1: hit({ awaitsDamage: undefined }) } }));
  expect(screen.queryByRole('button')).toBeNull();
});

it('asks in the creature\'s own bar where it has no sheet, opening none', () => {
  useOpenSheet.setState({ asked: null });
  show(hit(), null);
  fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
  expect(useTargets.getState()).toMatchObject({ result: { source: { sheet: 'pc' }, eventIds: ['e1'] } });
  expect(useOpenSheet.getState().asked).toBeNull();
});

it('names a cast whose form is still to be chosen, and asks for it again', () => {
  show(hit({ kind: 'cast', stage: 'applied', weapon: undefined, awaitsDamage: undefined, damageQuestion: undefined, spell: { name: 'Polymorph', slotLevel: 4 }, awaitsForm: ['orc'] }));
  fireEvent.click(screen.getByRole('button', { name: 'Choose a beast' }));
  expect(useTargets.getState()).toMatchObject({ result: { source: { name: 'Polymorph', sheet: 'c1' }, eventIds: ['e1'] } });
});

it.each([
  ['the question is not this viewer\'s', hit({ damageQuestion: undefined }), 'c1'],
  ['who attacked is not known', hit({ actor: { masked: true } }), 'c1'],
  ['the attacker is not on the map', hit({ actor: { tokenId: 'gone', mapId: 'm', name: 'Gone' } }), null],
])('is not there where %s', (_, event, characterId) => {
  show(event, characterId);
  expect(screen.queryByRole('button')).toBeNull();
});
