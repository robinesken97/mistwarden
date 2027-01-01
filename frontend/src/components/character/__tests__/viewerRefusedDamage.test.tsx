/**
 * Damage the dice cannot roll, clicked on a sheet at the table, says why and
 * sends nothing.
 *
 * The 5E and Fantasy d20 sheets offered any damage text as a roll and
 * sent it, and the server answered "Roll not made: Invalid dice expression:
 * ...", while a Horror d100 weapon's said nothing. Such damage is no
 * longer offered as a roll, and a click on it, the only way to ask on a touch
 * screen, gets the server's answer without anything sent.
 */
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';
import { inQueryClient } from './queryClient';
import { fifthEditionCharacter } from '../../character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import { fantasyD20Character } from '../../character-sheets/fantasy-d20/__tests__/fantasyD20Fixture';
import { horrorD100Character } from '../../character-sheets/horror-d100/__tests__/sheetFixture';

const rollDice = vi.fn().mockResolvedValue({ ok: true, id: 'r' });
const showToast = vi.fn();

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useOptionalToast: () => showToast }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice, emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => ({ api: {} }));

const player = { userId: 'owner', campaignId: 'camp-1', role: 'PLAYER', characterIds: [] } as unknown as CampaignMembership;
const mine = (character: Character): Character => ({ ...character, userId: 'owner', campaignId: 'camp-1' }) as Character;

function open(character: Character) {
  render(<CharacterSheetViewerModal character={mine(character)} campaignId="camp-1" membership={player} onClose={() => {}} />, inQueryClient);
}

beforeEach(() => {
  rollDice.mockClear();
  showToast.mockReset();
});

it("says why a 5E attack's damage does not roll, and sends nothing", async () => {
  // A damage type typed after the dice ("1d8 slashing") is read as the type and rolls; any other word stays text.
  open(fifthEditionCharacter({ attacks: [{ name: 'Longsword', attackBonus: 5, damageRoll: '1d8 sharp', damageType: '', range: 5, properties: [], notes: '' }] }));
  fireEvent.click(screen.getByText('1d8 sharp'));

  await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(
    'Roll not made: Invalid dice expression: Missing an operator between "1d8" and "sharp"', 'error'
  ));
  expect(rollDice).not.toHaveBeenCalled();
});

it("says why a Fantasy d20 strike's damage does not roll, and sends nothing", async () => {
  open(fantasyD20Character({ strikes: [{ name: 'Longsword', type: 'melee', attackBonus: 7, damageRoll: '1d8+4 S', damageType: '' }] }));
  fireEvent.click(screen.getByText('1d8+4 S'));

  await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(
    'Roll not made: Invalid dice expression: Missing an operator between "4" and "s"', 'error'
  ));
  expect(rollDice).not.toHaveBeenCalled();
});

it("says why a Horror d100 weapon's damage does not roll, and sends nothing", async () => {
  open(horrorD100Character({ weapons: [{ name: 'Rock', skill: 'Throw', skillValue: 20, damage: '1d4 thrown', range: 'STR/5 ft', attacks: 1 }] }));
  fireEvent.click(screen.getByRole('tab', { name: 'Combat' }));
  fireEvent.click(screen.getByText('1d4 thrown'));

  await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(
    'Roll not made: Invalid dice expression: Missing an operator between "1d4" and "thrown"', 'error'
  ));
  expect(rollDice).not.toHaveBeenCalled();
});
