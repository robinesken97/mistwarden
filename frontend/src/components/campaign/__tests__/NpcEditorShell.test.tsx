/** The token editor's frame on the compact layout: Back and a bottom tab close it, after the field in use is left. */

import { it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import EditorShell from '../npcEditor/EditorShell';
import { useTableChrome } from '@/stores/tableChromeStore';

vi.mock('@/contexts/LayoutContext', () => ({ useCompactLayout: () => true }));

const onClose = vi.fn();
const left = vi.fn();
const open = () => render(
  <EditorShell name="Goblin" head="Goblin" onClose={onClose}><input aria-label="Name" onBlur={left} /></EditorShell>,
);

beforeEach(() => vi.clearAllMocks());

it('closes on the browser\'s Back, leaving the field first', async () => {
  open();
  screen.getByLabelText('Name').focus();
  act(() => window.history.back());
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(left).toHaveBeenCalled();
});

it('closes on a press on a bottom tab, not on one from before it opened', () => {
  useTableChrome.setState({ tabPresses: 3 });
  open();
  expect(onClose).not.toHaveBeenCalled();
  act(() => useTableChrome.setState({ tabPresses: 4 }));
  expect(onClose).toHaveBeenCalledTimes(1);
});
