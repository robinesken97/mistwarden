/**
 * A player's AI writing help: the panel's states (off on the server, off in
 * the campaign, loading, error, limit reached, draft) for a backstory, and the
 * session summary's two switches. The server and the provider are mocked.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({ getAiHelpStatus: vi.fn(), writeBackstory: vi.fn(), summarizeSession: vi.fn() }));
vi.mock('@/services/api', () => ({ default: api, api }));

import BackstoryHelp from '../BackstoryHelp';
import SessionSummaryHelp from '../SessionSummaryHelp';
import { unavailableReason } from '../AiHelp';

const status = (over: object = {}) => ({ serverEnabled: true, allowed: true, limit: 10, used: 3, left: 7, ...over });
const FACTS = { name: 'Mira Voss', species: 'Hill Dwarf', className: 'Wizard', background: 'Sage', alignment: 'Neutral Good' };

const backstory = (onUse = vi.fn()) => render(<BackstoryHelp campaignId="c1" fieldId="bs" facts={FACTS} onUse={onUse} />);
const open = async () => {
  const trigger = await screen.findByRole('button', { name: 'Write with AI' });
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.click(trigger);
};

beforeEach(() => {
  api.getAiHelpStatus.mockReset().mockResolvedValue(status());
  api.writeBackstory.mockReset();
  api.summarizeSession.mockReset();
});

describe('backstory help', () => {
  it('shows only the label without a campaign', () => {
    render(<BackstoryHelp campaignId={null} fieldId="bs" facts={FACTS} onUse={() => undefined} />);
    expect(screen.getByText('Backstory')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Write with AI' })).toBeNull();
    expect(api.getAiHelpStatus).not.toHaveBeenCalled();
  });

  it('is locked with a reason while the server has no AI, and while the DM has it off', async () => {
    api.getAiHelpStatus.mockResolvedValue(status({ serverEnabled: false }));
    const first = backstory();
    expect(await screen.findByText('AI help is off on this server')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Write with AI' })).toBeDisabled();
    first.unmount();
    api.getAiHelpStatus.mockResolvedValue(status({ allowed: false }));
    backstory();
    expect(await screen.findByText('AI help is off in this campaign')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Write with AI' })).toBeDisabled();
  });

  it('lists what it uses, what it sends and what is left, and writes an editable draft that is used only on request', async () => {
    api.writeBackstory.mockResolvedValue({ text: 'Mira grew up in Karrow Deep.', left: 6, limit: 10 });
    const onUse = vi.fn();
    backstory(onUse);
    await open();
    for (const chip of ['Mira Voss', 'Hill Dwarf', 'Wizard', 'Sage', 'Neutral Good']) expect(screen.getByText(chip)).toBeTruthy();
    expect(screen.getByText('7 of 10 left today.')).toBeTruthy();
    expect(screen.getByText('Your DM can see this draft.')).toBeTruthy();
    expect(screen.getByText(/your keywords and your character's name, race, class, background and alignment/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Keywords (optional)'), { target: { value: 'lost her brother' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Long' }));
    fireEvent.click(screen.getByRole('button', { name: 'Write draft' }));
    expect(await screen.findByLabelText('Draft')).toHaveValue('Mira grew up in Karrow Deep.');
    expect(api.writeBackstory).toHaveBeenCalledWith('c1', { ...FACTS, keywords: 'lost her brother', length: 'long' });
    expect(onUse).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Edited by the player.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use draft' }));
    expect(onUse).toHaveBeenCalledWith('Edited by the player.');
  });

  it('keeps the field untouched on Discard, and tries again on request', async () => {
    api.writeBackstory.mockResolvedValue({ text: 'First.', left: 6, limit: 10 });
    const onUse = vi.fn();
    backstory(onUse);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Write draft' }));
    await screen.findByLabelText('Draft');
    api.writeBackstory.mockResolvedValue({ text: 'Second.', left: 5, limit: 10 });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByLabelText('Draft')).toHaveValue('Second.'));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onUse).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Draft')).toBeNull();
  });

  it('shows the writing state, then an error with a retry that says a failed try is not counted', async () => {
    let fail!: (e: unknown) => void;
    api.writeBackstory.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    backstory();
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Write draft' }));
    expect(await screen.findByRole('button', { name: 'Writing' })).toBeDisabled();
    expect(screen.getByLabelText('Keywords (optional)')).toBeDisabled();
    fail({ isAxiosError: true, response: { data: { message: 'The AI provider took too long to answer.' } } });
    expect(await screen.findByText('The AI provider took too long to answer.')).toBeTruthy();
    expect(screen.getByText(/A failed try is not counted/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('refuses at the limit', async () => {
    api.getAiHelpStatus.mockResolvedValue(status({ used: 10, left: 0 }));
    backstory();
    await open();
    expect(screen.getByText('Daily limit reached')).toBeTruthy();
    expect(screen.getByText('0 of 10 left today.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Write draft' })).toBeDisabled();
  });
});

describe('a written backstory draft', () => {
  const drafted = async (onUse = vi.fn()) => {
    api.writeBackstory.mockResolvedValue({ text: 'Mira grew up in Karrow Deep.', left: 6, limit: 10 });
    backstory(onUse);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Write draft' }));
    fireEvent.change(await screen.findByLabelText('Draft'), { target: { value: 'My own words.' } });
  };
  const keep = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Draft')).toHaveValue('My own words.');
  };

  it('asks before Escape or the trigger throws it away', async () => {
    await drafted();
    fireEvent.keyDown(screen.getByLabelText('Draft'), { key: 'Escape' });
    await keep();
    fireEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
    await keep();
    fireEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByLabelText('Draft')).toBeNull());
    // A fresh panel has nothing to lose.
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('button', { name: 'Write draft' })).toBeNull();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull());
  });

  it('lets Escape close the open question, keeping the draft', async () => {
    await drafted();
    fireEvent.keyDown(screen.getByLabelText('Draft'), { key: 'Escape' });
    const keepButton = await screen.findByRole('button', { name: 'Keep editing' });
    fireEvent.keyDown(keepButton, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Keep editing' })).toBeNull());
    expect(screen.getByLabelText('Draft')).toHaveValue('My own words.');
  });

  it.each(['Use draft', 'Discard'])('counts the typed keywords as written no longer after "%s"', async (button) => {
    api.writeBackstory.mockResolvedValue({ text: 'Mira grew up in Karrow Deep.', left: 6, limit: 10 });
    const onWritten = vi.fn();
    render(<BackstoryHelp campaignId="c1" fieldId="bs" facts={FACTS} onUse={vi.fn()} onWritten={onWritten} />);
    await open();
    fireEvent.change(screen.getByLabelText('Keywords (optional)'), { target: { value: 'lost a brother' } });
    expect(onWritten).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Write draft' }));
    await screen.findByLabelText('Draft');
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(onWritten).toHaveBeenLastCalledWith(false);
    // Typed anew they count again.
    await open();
    fireEvent.change(screen.getByLabelText('Keywords (optional)'), { target: { value: 'an old debt' } });
    expect(onWritten).toHaveBeenLastCalledWith(true);
  });

  it('counts nothing as written where "Use draft" is pressed the moment the draft appears', async () => {
    api.writeBackstory.mockResolvedValue({ text: 'Mira grew up in Karrow Deep.', left: 6, limit: 10 });
    const onWritten = vi.fn();
    render(<BackstoryHelp campaignId="c1" fieldId="bs" facts={FACTS} onUse={vi.fn()} onWritten={onWritten} />);
    await open();
    // Pressed as it is drawn, before the panel has told that a draft stands in it.
    let pressed = false;
    const seen = new MutationObserver(() => {
      const use = screen.queryByRole('button', { name: 'Use draft' });
      if (use && !pressed) { pressed = true; use.click(); }
    });
    seen.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(screen.getByRole('button', { name: 'Write draft' }));
    await waitFor(() => expect(pressed).toBe(true));
    await waitFor(() => expect(screen.queryByLabelText('Draft')).toBeNull());
    seen.disconnect();
    await waitFor(() => expect(onWritten).toHaveBeenLastCalledWith(false));
  });

  it('asks nothing on its own Discard', async () => {
    await drafted();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByLabelText('Draft')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Keep editing' })).toBeNull();
  });
});

describe('session summary help', () => {
  const summary = (props: Partial<React.ComponentProps<typeof SessionSummaryHelp>> = {}) =>
    render(<SessionSummaryHelp campaignId="c1" noteId="n1" beforeWrite={async () => undefined} onAdd={() => undefined} {...props} />);

  it('has both switches on, sends them as set, and adds the draft to the notes on request', async () => {
    api.summarizeSession.mockResolvedValue({ text: 'The party crossed the bridge.', left: 6, limit: 10 });
    const onAdd = vi.fn();
    const beforeWrite = vi.fn().mockResolvedValue(undefined);
    summary({ onAdd, beforeWrite });
    const trigger = await screen.findByRole('button', { name: 'Summarize session' });
    await waitFor(() => expect(trigger).toBeEnabled());
    fireEvent.click(trigger);
    const notes = screen.getByRole('switch', { name: 'Your notes for this session' });
    const log = screen.getByRole('switch', { name: "The session's chat and dice log you could see" });
    expect(notes).toHaveAttribute('aria-checked', 'true');
    expect(log).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Only what was visible to you, no DM secrets.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Summarize session' })).toBeInTheDocument();
    fireEvent.click(log);
    fireEvent.click(screen.getByRole('button', { name: 'Write summary' }));
    expect(await screen.findByLabelText('Draft')).toHaveValue('The party crossed the bridge.');
    expect(beforeWrite).toHaveBeenCalled();
    expect(api.summarizeSession).toHaveBeenCalledWith('c1', { noteId: 'n1', useNotes: true, useLog: false });
    fireEvent.click(screen.getByRole('button', { name: 'Add to notes' }));
    expect(onAdd).toHaveBeenCalledWith('The party crossed the bridge.');
  });

  it('closes its window on the X', async () => {
    summary();
    const trigger = await screen.findByRole('button', { name: 'Summarize session' });
    await waitFor(() => expect(trigger).toBeEnabled());
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.getByRole('button', { name: 'Summarize session' })).toBeEnabled();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Write summary' })).toBeNull());
  });

  it('asks before Escape or the X throws a written draft away', async () => {
    api.summarizeSession.mockResolvedValue({ text: 'The party crossed the bridge.', left: 6, limit: 10 });
    summary();
    const trigger = await screen.findByRole('button', { name: 'Summarize session' });
    await waitFor(() => expect(trigger).toBeEnabled());
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Write summary' }));
    fireEvent.change(await screen.findByLabelText('Draft'), { target: { value: 'My own words.' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Draft')).toHaveValue('My own words.');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByLabelText('Draft')).toBeNull());
  });

  it('sends an admin, not the DM, after a server that has no AI', () => {
    expect(unavailableReason({ serverEnabled: false, allowed: false, limit: 10, used: 0, left: 10 })?.line).toBe('An admin can turn it on.');
  });

  it('cannot write with both switches off', async () => {
    summary();
    const trigger = await screen.findByRole('button', { name: 'Summarize session' });
    await waitFor(() => expect(trigger).toBeEnabled());
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('switch', { name: 'Your notes for this session' }));
    fireEvent.click(screen.getByRole('switch', { name: "The session's chat and dice log you could see" }));
    expect(screen.getByRole('button', { name: 'Write summary' })).toBeDisabled();
  });

  it('shows nothing for a member who cannot use it at all', async () => {
    api.getAiHelpStatus.mockRejectedValue(new Error('403'));
    summary();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Summarize session' })).toBeNull());
  });
});
