// The log's message box: who a message goes to, that a whisper never goes out to everyone, and that nothing typed is lost.
import { it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { createRef, type Ref } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CampaignRole, CampaignStatus, type CampaignMembership, type Message } from '@/types';
import { MAX_CHAT_MESSAGE_LENGTH } from '@/constants/chatLimits';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useGrowingTextarea } from '@/hooks/useGrowingTextarea';
import { useGameStore } from '@/stores/gameStore';
import { nativeSelect } from '@/test/select';
import { CHAT_KEYS_HINT } from '@/utils/chatWhisper';
import LogComposer, { type LogComposerHandle } from '../LogComposer';
import LogFoot from '../LogFoot';

vi.mock('@/hooks/useGrowingTextarea', async (importOriginal) => ({
  useGrowingTextarea: vi.fn((await importOriginal<typeof import('@/hooks/useGrowingTextarea')>()).useGrowingTextarea),
}));

const member = (userId: string, displayName: string, role: CampaignRole) =>
  ({ userId, role, characterIds: [], joinedAt: '2026-01-01T00:00:00Z', user: { id: userId, displayName } }) as unknown as CampaignMembership;
const PARTY = [member('gm', 'Nora', CampaignRole.GM), member('me', 'Me', CampaignRole.PLAYER), member('mira', 'Mira', CampaignRole.PLAYER)];
const campaign = (over: Record<string, unknown> = {}) => ({ memberships: PARTY, characters: [], chatCooldownEnabled: false, chatCooldownSeconds: 5, ...over });

const onSend = vi.fn<(content: string, to: string | null) => boolean>();
const run = vi.fn<(expression: string) => Promise<boolean>>();
const composer = (over: Record<string, unknown> = {}, ref?: Ref<LogComposerHandle>) => (
  <LogComposer ref={ref} campaign={campaign(over)} user={{ id: 'me' }} onSend={onSend} roll={{ run, disabled: false, closeCalculator: () => {} }} />
);
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Chat message' });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const enter = (more: Record<string, unknown> = {}) => fireEvent.keyDown(box(), { key: 'Enter', ...more });
const choose = (name: RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Send to' }));
  fireEvent.click(screen.getByRole('option', { name }));
};

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.clearAllMocks();
  onSend.mockReturnValue(true);
  run.mockResolvedValue(true);
  useGameStore.getState().clearGameState();
});

const picker = () => screen.getByRole('combobox', { name: 'Send to' });
/** Ash and the DM, two Maras whose names start alike, and a spectator. */
const MARAS = [
  member('me', 'Ash', CampaignRole.PLAYER), member('dm', 'Dana', CampaignRole.GM), member('mara', 'Mara', CampaignRole.PLAYER),
  member('maralee', 'Mara Lee', CampaignRole.PLAYER), member('cole', 'Cole', CampaignRole.SPECTATOR),
];
const without = (userId: string) => MARAS.filter((m) => m.userId !== userId);

it('lists Everyone, the DM in a group of their own, then every other member, those in session first', () => {
  useGameStore.getState().setOnlineUserIds(['me', 'cole', 'mara']);
  render(composer({ memberships: MARAS }));
  const groups = () => Array.from(nativeSelect(picker()).querySelectorAll('optgroup'), (g) => g.getAttribute('label'));
  expect(Array.from(nativeSelect(picker()).options, (o) => o.value)).toEqual(['', 'dm', 'cole', 'mara', 'maralee']);
  expect(groups()).toEqual(['DM, not in session', 'In session', 'Not in session']);
  act(() => useGameStore.getState().setOnlineUserIds(['dm']));
  expect(groups()[0]).toBe('DM');
});

it('never takes a member named like the DM for the DM', () => {
  render(composer({ memberships: [MARAS[0], MARAS[1], member('fake', 'Dana (DM)', CampaignRole.PLAYER)] }));
  const [dm, players] = Array.from(nativeSelect(picker()).querySelectorAll('optgroup'), (g) => Array.from(g.querySelectorAll('option'), (o) => o.value));
  expect(dm).toEqual(['dm']);
  expect(players).toEqual(['fake']);
  choose(/^Dana \(DM\)/);
  expect(screen.getByText('Only you and Dana (DM) can see this.')).toBeTruthy();
});

it.each([
  ['/w Mara Lee Over here', without('mara'), 'maralee', 'Over here'],
  ['/w mara  hi there', without('maralee'), 'mara', 'hi there'],
  ['/W Co psst', MARAS, 'cole', 'psst'],
  ['/whisper Mara hi', without('maralee'), 'mara', 'hi'],
])('sends %p to the member it names, with the rest as the message', (text, memberships, to, content) => {
  render(composer({ memberships }));
  type(text);
  enter();
  expect(onSend).toHaveBeenCalledWith(content, to);
});

it.each([
  ['/w Ma hi', MARAS, 'That name fits more than one person: Mara, Mara Lee. Choose one in the To list.'],
  ['/w Mara hi', MARAS, 'That name fits more than one person: Mara, Mara Lee. Choose one in the To list.'],
  ['/w Zed hi', MARAS, 'Nobody in this campaign is called "Zed".'],
  ['/w Mara', without('maralee'), 'Write your message after the name.'],
])('refuses %p, says why and sends it to no one', (text, memberships, refusal) => {
  render(composer({ memberships }));
  type(text);
  enter();
  expect(screen.getByRole('alert').textContent).toBe(refusal);
  expect(onSend).not.toHaveBeenCalled();
  expect(box().value).toBe(text);
  type(`${text}!`);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('names whoever a typed /w will reach, whatever the To list says', () => {
  render(composer({ memberships: MARAS }));
  choose(/^Mara$/);
  type('/w Cole hi');
  expect(screen.getByText('Only you and Cole can see this.')).toBeTruthy();
  expect(screen.queryByText('Only you and Mara can see this.')).toBeNull();
  type('/w Ma hi');
  expect(screen.getByText('That name fits more than one person: Mara, Mara Lee. Choose one in the To list.')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  type('Back to Mara');
  expect(screen.getByText('Only you and Mara can see this.')).toBeTruthy();
});

it('lets the box hold a full message after the /w prefix', () => {
  render(composer());
  expect(box().maxLength).toBe(MAX_CHAT_MESSAGE_LENGTH);
  type('/w Mira ');
  expect(box().maxLength).toBeGreaterThanOrEqual(MAX_CHAT_MESSAGE_LENGTH + '/w '.length + 50 + 1);
});

it('keeps the box focusable through the cooldown, read-only and not disabled', () => {
  render(composer({ chatCooldownEnabled: true }));
  type('one');
  enter();
  expect(box()).toHaveAttribute('readonly');
  expect(box()).toBeEnabled();
});

it.each([[false, 6], [true, 4]])('says its keys and grows with the text (compact %s: %i lines)', (compact, lines) => {
  render(<LayoutProvider compact={compact}>{composer()}</LayoutProvider>);
  type('a\nb');
  expect(box().title).toBe(CHAT_KEYS_HINT);
  expect(useGrowingTextarea).toHaveBeenLastCalledWith(expect.anything(), 'a\nb', lines);
});

it('sends on Enter and empties the box, but not on Shift+Enter or while a word is being composed', () => {
  render(composer());
  type('Hello');
  enter({ shiftKey: true });
  enter({ isComposing: true });
  expect(onSend).not.toHaveBeenCalled();
  enter();
  expect(onSend).toHaveBeenCalledWith('Hello', null);
  expect(box().value).toBe('');
});

it('sends nothing without a connection and keeps the draft', () => {
  const { rerender } = render(composer());
  type('Hello');
  rerender(<LogComposer campaign={campaign()} user={{ id: 'me' }} onSend={onSend} offline />);
  enter();
  expect(onSend).not.toHaveBeenCalled();
  expect(box()).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  // Faded like the field and the dice keys, not only grey as an empty box has it.
  expect(screen.getByRole('button', { name: 'Send message' })).toHaveClass('disabled:opacity-[.42]!');
  expect(box().value).toBe('Hello');
});

it('keeps the draft when nothing was sent', () => {
  onSend.mockReturnValue(false);
  render(composer({ chatCooldownEnabled: true }));
  type('Hello');
  enter();
  expect(box().value).toBe('Hello');
  expect(screen.queryByText(/before sending another message/)).toBeNull();
});

it('whispers to the one chosen, and says who can see it', () => {
  render(composer());
  choose(/^Nora/);
  expect(screen.getByText('Only you and the DM can see this.')).toBeTruthy();
  type('psst');
  enter();
  expect(onSend).toHaveBeenCalledWith('psst', 'gm');
});

it('reads /w as today, and sends to nobody what it cannot read', () => {
  render(composer());
  type('/w Mira see you');
  enter();
  expect(onSend).toHaveBeenLastCalledWith('see you', 'mira');
  onSend.mockClear();
  type('/w Nobody see you');
  enter();
  expect(onSend).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(box().value).toBe('/w Nobody see you');
});

it('keeps a member who left chosen and marked, never sending to everyone in their place', () => {
  const view = render(composer());
  choose(/^Mira/);
  view.rerender(composer({ memberships: PARTY.filter((m) => m.userId !== 'mira') }));
  expect(screen.getByText('Mira is no longer in the campaign.')).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Send to' }).textContent).toBe('Mira');
  type('still there?');
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  enter();
  fireEvent.submit(screen.getByRole('form', { name: 'Write a message' }));
  expect(onSend).not.toHaveBeenCalled();
  expect(box().value).toBe('still there?');
  // A typed /w names someone who is still here, whatever was chosen.
  type('/w Nora still there?');
  enter();
  expect(onSend).toHaveBeenCalledWith('still there?', 'gm');
});

it('keeps the whisper where the one chosen leaves while the list is open', () => {
  const view = render(composer());
  choose(/^Mira/);
  fireEvent.click(screen.getByRole('combobox', { name: 'Send to' }));
  view.rerender(composer({ memberships: PARTY.filter((m) => m.userId !== 'mira') }));
  expect(screen.getByRole('option', { name: /Mira \(no longer in the campaign\)/ })).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Send to', hidden: true }).textContent).toBe('Mira');
  type('psst');
  enter();
  expect(onSend).not.toHaveBeenCalled();
  expect(box().value).toBe('psst');
});

it('takes the other person of a whisper pressed in the log', () => {
  const ref = createRef<LogComposerHandle>();
  render(composer({}, ref));
  act(() => ref.current!.whisperBack({ userId: 'mira', recipientId: 'me' } as Message));
  type('yes');
  enter();
  expect(onSend).toHaveBeenCalledWith('yes', 'mira');
});

it('holds the box for the campaign\'s cooldown after a message', () => {
  render(composer({ chatCooldownEnabled: true }));
  type('one');
  enter();
  expect(screen.getByText('Wait 5 s before sending another message.')).toBeTruthy();
  type('two');
  enter();
  expect(onSend).toHaveBeenCalledTimes(1);
});

it('offers "Roll it" for a typed formula only, never beside a whisper', async () => {
  render(composer());
  type('see you at 3');
  expect(screen.queryByRole('button', { name: 'Roll it' })).toBeNull();
  type('2d6 + 3');
  run.mockResolvedValueOnce(false);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Roll it' })); });
  expect(run).toHaveBeenCalledWith('2d6 + 3');
  expect(box().value).toBe('2d6 + 3');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Roll it' })); });
  expect(box().value).toBe('');
  choose(/^Mira/);
  type('2d6');
  expect(screen.queryByRole('button', { name: 'Roll it' })).toBeNull();
});

const foot = (role: CampaignRole, status = CampaignStatus.ACTIVE, ref?: Ref<LogComposerHandle>) => render(
  <LogFoot
    campaign={{ status }} role={role} user={{ id: 'me', displayName: 'Me' }}
    socket={{ isConnected: () => true, rollDice: vi.fn(), onDiceRolled: () => {}, off: () => {} }} connected addLocalRoll={vi.fn()}
    saved={{ macros: [], loading: false, error: null, setError: vi.fn(), saving: false, deletingId: null, load: vi.fn(async () => {}), add: vi.fn(), update: vi.fn(), remove: vi.fn() }}
  >
    {(roll) => <LogComposer ref={ref} campaign={campaign()} user={{ id: 'me' }} onSend={onSend} roll={roll} />}
  </LogFoot>
);

it('keeps the draft while the calculator is open', () => {
  foot(CampaignRole.PLAYER);
  type('half a sentence');
  const key = () => screen.getByRole('button', { name: /^(Write a roll|Calculator)/ });
  fireEvent.click(key());
  fireEvent.click(key());
  expect(box().value).toBe('half a sentence');
});

it('lets a spectator talk, with no "Roll it"', () => {
  foot(CampaignRole.SPECTATOR);
  type('2d6');
  expect(screen.queryByRole('button', { name: 'Roll it' })).toBeNull();
  enter();
  expect(onSend).toHaveBeenCalledWith('2d6', null);
});

it('empties the box after "Roll it" on a paused table, so a second press cannot roll it again', async () => {
  foot(CampaignRole.PLAYER, CampaignStatus.PAUSED);
  type('2d6 + 3');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Roll it' })); });
  expect(box().value).toBe('');
  expect(screen.queryByRole('button', { name: 'Roll it' })).toBeNull();
  expect(onSend).not.toHaveBeenCalled();
});

it('closes the calculator for a whisper pressed in the log, so that the box and the recipient are seen', () => {
  const ref = createRef<LogComposerHandle>();
  foot(CampaignRole.PLAYER, CampaignStatus.ACTIVE, ref);
  fireEvent.click(screen.getByRole('button', { name: /^(Write a roll|Calculator)/ }));
  expect(screen.queryByRole('textbox', { name: 'Dice expression' })).not.toBeNull();
  act(() => ref.current!.whisperBack({ userId: 'mira', recipientId: 'me' } as Message));
  expect(screen.queryByRole('textbox', { name: 'Dice expression' })).toBeNull();
  expect(document.activeElement).toBe(box());
});
