/**
 * Adjust framing: the picture opens as saved, a drag (mouse or finger), the
 * arrow keys and the Zoom slider change it, Reset brings back the whole
 * picture, and Save stores it for every picture of the asset on the page.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('framer-motion', () => {
  const MotionDiv = (props: { children?: unknown }) => <div>{props.children as never}</div>;
  return {
    useDragControls: () => ({ start: () => {} }),
    useReducedMotionConfig: () => false,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});
const getAssetFramings = vi.hoisted(() => vi.fn());
const setAssetFraming = vi.hoisted(() => vi.fn());
vi.mock('@/services/api', () => {
  const api = { getAssetFramings, setAssetFraming };
  return { api, default: api };
});

import FramingDialog, { CardPictureDialog } from '../FramingDialog';
import FramedPicture from '../FramedPicture';
import { resetFramingsForTests } from '@/hooks/useAssetFraming';

const ID = '11111111-1111-4111-8111-111111111111';
const SRC = `/api/assets/tokens/${ID}`;

beforeEach(() => {
  resetFramingsForTests();
  getAssetFramings.mockReset().mockResolvedValue({ framings: { [ID]: { focusX: 0.5, focusY: 0.5, zoom: 2 } } });
  setAssetFraming.mockReset().mockResolvedValue({ message: 'Framing updated', asset: {} });
});

function setup(onClose = vi.fn()) {
  render(
    <>
      <FramedPicture src={SRC} alt="Elsewhere" className="w-8 h-8 rounded-full" />
      <FramingDialog open onClose={onClose} assetId={ID} src={SRC} name="Fox" />
    </>
  );
  return {
    onClose,
    slider: () => screen.getByRole('slider', { name: /zoom/i }) as HTMLInputElement,
    preview: () => screen.getByRole('group', { name: /picture position of fox/i }),
  };
}

it('opens on the saved framing and saves a drag and a zoom', async () => {
  const { slider, preview, onClose } = setup();
  await waitFor(() => expect(slider().value).toBe('2'));
  expect(getAssetFramings).toHaveBeenCalledWith([ID]);

  // A 240-px circle at zoom 2 lets the picture travel 240 px: a 60-px drag left shows a quarter more on the right.
  fireEvent.pointerDown(preview(), { clientX: 100, clientY: 100, pointerId: 1, pointerType: 'touch' });
  fireEvent.pointerMove(preview(), { clientX: 40, clientY: 100, pointerId: 1, pointerType: 'touch' });
  fireEvent.pointerUp(preview(), { clientX: 40, clientY: 100, pointerId: 1, pointerType: 'touch' });
  fireEvent.change(slider(), { target: { value: '3' } });

  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(setAssetFraming).toHaveBeenCalledWith(ID, { focusX: 0.75, focusY: 0.5, zoom: 3 });
  expect(onClose).toHaveBeenCalled();
  // The other picture of the asset on the page is drawn with the new framing at once.
  const elsewhere = screen.getByAltText('Elsewhere');
  expect(elsewhere.style.width).toBe('300%');
  expect(elsewhere.parentElement?.className).toContain('overflow-hidden');
});

it('moves the picture with the arrow keys, and zooms with a native slider the keyboard steps', async () => {
  const { slider, preview } = setup();
  await waitFor(() => expect(slider().value).toBe('2'));
  preview().focus();
  await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowUp}');
  // The browser steps a range input with the arrow keys; jsdom does not, so its limits are checked.
  expect(slider()).toMatchObject({ type: 'range', min: '1', max: '4', step: '0.05' });
  expect(slider()).toHaveAttribute('aria-valuetext', '200 %');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  const [, saved] = setAssetFraming.mock.calls[0];
  expect(saved.focusX).toBeCloseTo(0.54);
  expect(saved.focusY).toBeCloseTo(0.48);
  expect(saved.zoom).toBe(2);
});

it('resets to the whole picture, and shows why a save was refused', async () => {
  setAssetFraming.mockRejectedValue({ response: { data: { message: "Only the picture's owner, its campaign's DM or an admin can change its framing" } } });
  const { slider, onClose } = setup();
  await waitFor(() => expect(slider().value).toBe('2'));
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(slider().value).toBe('1');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(setAssetFraming).toHaveBeenCalledWith(ID, { focusX: 0.5, focusY: 0.5, zoom: 1 });
  expect(await screen.findByRole('alert')).toHaveTextContent(/owner/);
  expect(onClose).not.toHaveBeenCalled();
});

it('does not move the whole picture, which has nothing to move', async () => {
  getAssetFramings.mockResolvedValue({ framings: {} });
  const { preview } = setup();
  fireEvent.pointerDown(preview(), { clientX: 100, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(preview(), { clientX: 10, clientY: 10, pointerId: 1 });
  expect(screen.getByText('Zoom in to move the picture in the circle.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(setAssetFraming).toHaveBeenCalledWith(ID, { focusX: 0.5, focusY: 0.5, zoom: 1 });
});

it('says the zoom once: the slider is named Zoom, its value is its aria-valuetext', () => {
  getAssetFramings.mockResolvedValue({ framings: {} });
  setup();
  const zoom = screen.getByRole('slider', { name: 'Zoom' });
  expect(zoom).toHaveAttribute('aria-valuetext', '100 %');
});

describe('Picture in the card', () => {
  function card() {
    const onClose = vi.fn();
    render(<CardPictureDialog open onClose={onClose} assetId={ID} src={SRC} name="Fox" />);
    const preview = screen.getByRole('group', { name: /picture position of fox/i });
    Object.defineProperties(preview, { clientWidth: { value: 384 }, clientHeight: { value: 176 } });
    const img = preview.querySelector('.portrait-picture')!;
    Object.defineProperties(img, { naturalWidth: { value: 512 }, naturalHeight: { value: 512 } });
    fireEvent.load(img);
    return { onClose, preview, slider: () => screen.getByRole('slider', { name: 'Zoom' }) as HTMLInputElement };
  }
  const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));
  const back = () => screen.queryByRole('button', { name: 'Back to automatic' });

  it('opens on the automatic cut, and stores a drag and the arrow keys as the card\'s alone', async () => {
    getAssetFramings.mockResolvedValue({ framings: {} });
    const { preview, onClose } = card();
    expect(back()).toBeNull();
    // Nothing is drawn until it is known whether the token's own framing leaves a part out.
    await waitFor(() => expect(preview.querySelector('.portrait-ground')).not.toHaveClass('opacity-0'));
    fireEvent.pointerDown(preview, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(preview, { clientX: 130, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(preview, { clientX: 130, clientY: 100, pointerId: 1 });
    preview.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await save();
    const [id, { card: cut }] = setAssetFraming.mock.calls[0];
    expect(id).toBe(ID);
    // The square picture, 216 px wide, goes 30 px and one step of 8 to the right of the middle of its 168 px of room.
    expect(cut.zoom).toBeCloseTo(216 / 176);
    expect(cut.focusX).toBeCloseTo(0.5 + 38 / (384 - 216));
    expect(onClose).toHaveBeenCalled();
  });

  it('moves a part the DM framed at the picture\'s side with the finger, from where the card draws it', async () => {
    getAssetFramings.mockResolvedValue({ framings: { [ID]: { focusX: 0, focusY: 0, zoom: 4 } } });
    const { preview } = card();
    await waitFor(() => expect(preview.querySelector('.portrait-ground')).not.toHaveClass('opacity-0'));
    // The framed quarter stands on the middle: the picture, 704 px wide, begins at 192 - 88.
    expect(preview.querySelector<HTMLImageElement>('.portrait-picture')!.style).toMatchObject({ left: '50%', translate: '-12.5% 0%' });
    fireEvent.pointerDown(preview, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(preview, { clientX: 94, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(preview, { clientX: 94, clientY: 100, pointerId: 1 });
    await save();
    const { card: cut } = setAssetFraming.mock.calls[0][1];
    expect(cut).toMatchObject({ focusX: 0, focusY: 0, zoom: 4 });
    expect(cut.shift * 176).toBeCloseTo(192 - 88 - 6);
  });

  it('goes back from a cut set by hand to the automatic one', async () => {
    getAssetFramings.mockResolvedValue({ framings: { [ID]: { focusX: 0.5, focusY: 0.5, zoom: 1, card: { focusX: 0.2, focusY: 0.1, zoom: 3 } } } });
    const { slider } = card();
    await waitFor(() => expect(slider().value).toBe('3'));
    expect(screen.getByText('The arrow brings back the automatic cut.')).toBeInTheDocument();
    await userEvent.click(back()!);
    expect(back()).toBeNull();
    expect(screen.getByText('This is the automatic cut.')).toBeInTheDocument();
    expect(slider().value).not.toBe('3');
    await save();
    expect(setAssetFraming).toHaveBeenCalledWith(ID, { card: null });
  });

  it('stores nothing where nothing was changed', async () => {
    getAssetFramings.mockResolvedValue({ framings: {} });
    const { onClose } = card();
    await save();
    expect(setAssetFraming).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
