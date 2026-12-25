/**
 * Mapmaker's card: the head with its X, the tool grid, what each tool offers,
 * and at the foot Done, Save and "..." (Download picture). A phone shows the
 * same card as a strip across the map's foot.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import PaintControls, { type PaintControlsProps } from '../PaintControls';
import { DEFAULT_PAINT_SETTINGS, type PaintSettings } from '../map/paint/usePaintSurface';
import { chooseOption } from '@/test/select';

const picked = { has: true, canPaste: false, copy: vi.fn(), cut: vi.fn(), paste: vi.fn(), remove: vi.fn(), selectAll: vi.fn() };

function panel(extra: Partial<PaintControlsProps> = {}, settings: Partial<PaintSettings> = {}) {
  const props: PaintControlsProps = {
    settings: { ...DEFAULT_PAINT_SETTINGS, ...settings }, onSettingsChange: vi.fn(), canUndo: true, canRedo: false,
    onUndo: vi.fn(), onRedo: vi.fn(), unsaved: true, onSave: vi.fn(), saving: false, onDownload: vi.fn(), onClose: vi.fn(),
    selection: picked,
    ...extra,
  };
  render(<PaintControls {...props} />);
  return props;
}

const card = () => screen.getByRole('region', { name: 'Mapmaker' });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));

describe("Mapmaker's card", () => {
  it('says while the paint is not saved that it is only on this screen', () => {
    panel({ unsaved: true });
    expect(screen.getByText(/^Not saved yet/)).toBeInTheDocument();
  });

  it('has the X alone in its head, and Done, Save and "..." at its foot', () => {
    const props = panel();
    const head = within(card()).getByRole('heading', { name: 'Mapmaker' }).parentElement!;
    expect(within(head).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Close Mapmaker']);
    press('Save');
    expect(props.onSave).toHaveBeenCalled();
    press('Done painting');
    press('Close Mapmaker');
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it('offers Save only with paint not saved, and says Saving… while a save is under way', () => {
    panel({ unsaved: false });
    expect(button('Save')).toBeDisabled();
  });

  it('is off while saving', () => {
    panel({ saving: true });
    expect(button('Saving…')).toBeDisabled();
  });

  it('keeps Download picture behind "..."', () => {
    const props = panel();
    expect(screen.queryByText('Download picture')).toBeNull();
    press('More');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download picture' }));
    expect(props.onDownload).toHaveBeenCalled();
  });

  it('offers the thirteen tools in one grid, the chosen one pressed and saying its name, then Undo and Redo', () => {
    const props = panel({}, { tool: 'line' });
    const grid = screen.getByRole('group', { name: 'Tools' });
    expect(within(grid).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(
      ['Select', 'Brush', 'Eraser', 'Line', 'Rectangle', 'Ellipse', 'Polygon', 'Curve', 'Room', 'Stamp', 'Fill', 'Text', 'Eyedropper', 'Undo', 'Redo']);
    expect(button('Line')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Line')).toHaveTextContent('Line');
    expect(button('Brush')).toHaveTextContent('');
    expect(button('Redo')).toBeDisabled();
    press('Fill');
    press('Undo');
    expect(props.onSettingsChange).toHaveBeenCalledWith({ tool: 'fill' });
    expect(props.onUndo).toHaveBeenCalled();
  });

  it('gives Select its four actions and Select all, and no colours', () => {
    panel({}, { tool: 'select' });
    expect(button('Paste')).toBeDisabled();
    press('Delete');
    press('Select all');
    expect(picked.remove).toHaveBeenCalled();
    expect(picked.selectAll).toHaveBeenCalled();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('gives Stamp all sixteen stamps, the turn, the size and Snap to grid', () => {
    const props = panel({}, { tool: 'stamp' });
    expect(within(screen.getByRole('group', { name: 'Stamp' })).getAllByRole('button')).toHaveLength(16);
    press('Barrel');
    expect(props.onSettingsChange).toHaveBeenCalledWith({ stamp: 'barrel' });
    chooseOption(screen.getByRole('combobox', { name: 'Turn' }), '270°');
    expect(props.onSettingsChange).toHaveBeenCalledWith({ turn: 3 });
    fireEvent.change(screen.getByRole('slider', { name: 'Size' }), { target: { value: '2' } });
    expect(props.onSettingsChange).toHaveBeenCalledWith({ stampSize: 2 });
    fireEvent.click(screen.getByRole('switch', { name: 'Snap to grid' }));
    expect(props.onSettingsChange).toHaveBeenCalledWith({ stampSnap: !DEFAULT_PAINT_SETTINGS.stampSnap });
    expect(screen.getByRole('radiogroup', { name: 'Color' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Second color' })).toBeInTheDocument();
  });

  it('sets a shape its two colours, width, shape, texture and Snap to grid', () => {
    const props = panel({}, { tool: 'rect' });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Second color' })).getByRole('radio', { name: 'Stone' }));
    expect(props.onSettingsChange).toHaveBeenCalledWith({ second: '#9b958a' });
    fireEvent.change(screen.getByRole('slider', { name: 'Width' }), { target: { value: '20' } });
    expect(props.onSettingsChange).toHaveBeenCalledWith({ width: 20 });
    fireEvent.click(screen.getByRole('radio', { name: 'Both' }));
    expect(props.onSettingsChange).toHaveBeenCalledWith({ style: 'both' });
    expect(screen.getByRole('combobox', { name: 'Texture' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Snap to grid' }));
    expect(props.onSettingsChange).toHaveBeenCalledWith({ snap: !DEFAULT_PAINT_SETTINGS.snap });
    expect(screen.queryByRole('switch', { name: '15 degree steps' })).toBeNull();
  });

  it('offers a line 15 degree steps', () => {
    const props = panel({}, { tool: 'line' });
    fireEvent.click(screen.getByRole('switch', { name: '15 degree steps' }));
    expect(props.onSettingsChange).toHaveBeenCalledWith({ straight: !DEFAULT_PAINT_SETTINGS.straight });
  });

  it('offers the fill its tolerance, and the eraser no colour', () => {
    const props = panel({}, { tool: 'fill' });
    fireEvent.change(screen.getByRole('slider', { name: 'Tolerance' }), { target: { value: '30' } });
    expect(props.onSettingsChange).toHaveBeenCalledWith({ tolerance: 30 });
    expect(screen.queryByRole('slider', { name: 'Width' })).toBeNull();
  });

  it('gives the eraser its width alone', () => {
    panel({}, { tool: 'eraser' });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByRole('slider', { name: 'Width' })).toBeInTheDocument();
  });

  it('says that the sign-in was lost, with paint not saved', () => {
    panel({ signedOut: true });
    expect(card()).toHaveTextContent('You\'ve been signed out.');
  });

  it('is the same card as a phone\'s strip, clear of a notch on either side', () => {
    panel({ strip: true });
    expect(card().className.split(/\s+/)).toEqual(expect.arrayContaining(['w-full', 'pl-[max(1rem,env(safe-area-inset-left))]', 'pr-[max(1rem,env(safe-area-inset-right))]']));
  });
});
