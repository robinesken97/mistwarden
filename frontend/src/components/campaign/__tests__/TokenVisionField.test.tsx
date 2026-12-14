import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TokenVisionField from '../TokenVisionField';

describe('TokenVisionField', () => {
  it('shows the value and the units', () => {
    render(<TokenVisionField value={12} onChange={() => {}} feetPerSquare={5} />);
    expect((screen.getByLabelText('Darkvision in grid squares') as HTMLInputElement).value).toBe('12');
    expect(screen.getByText(/0 is none, 12 is 60 ft/)).toBeTruthy();
  });

  it('works the hint out from the map\'s feet per square', () => {
    // 12 squares is 60 ft only at the usual 5 ft a square; a map at 10 ft
    // a square says so
    render(<TokenVisionField value={12} onChange={() => {}} feetPerSquare={10} />);
    expect(screen.getByText(/12 is 120 ft/)).toBeTruthy();
  });

  it('reports a whole number of squares, clamped to the token bounds', () => {
    const onChange = vi.fn();
    render(<TokenVisionField value={0} onChange={onChange} feetPerSquare={5} />);
    const input = screen.getByLabelText('Darkvision in grid squares');
    fireEvent.change(input, { target: { value: '6' } });
    fireEvent.change(input, { target: { value: '-3' } });
    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.change(input, { target: { value: '7.6' } });
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([6, 0, 200, 8]);
  });

  it('commits once, on blur or Enter, with the final value', () => {
    const onCommit = vi.fn();
    render(<TokenVisionField value={0} onCommit={onCommit} feetPerSquare={5} />);
    const input = screen.getByLabelText('Darkvision in grid squares');
    fireEvent.change(input, { target: { value: '1' } });
    fireEvent.change(input, { target: { value: '12' } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onCommit.mock.calls.map((c) => c[0])).toEqual([12]);
    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit.mock.calls.map((c) => c[0])).toEqual([12, 200]);
  });

  it('does not commit a value that did not change, and reads a cleared field as none', () => {
    const onCommit = vi.fn();
    render(<TokenVisionField value={5} onCommit={onCommit} feetPerSquare={5} />);
    const input = screen.getByLabelText('Darkvision in grid squares') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(onCommit.mock.calls.map((c) => c[0])).toEqual([0]);
    expect(input.value).toBe('0');
  });

  // The sheet's darkvision is in feet, the field in squares; Apply shows
  // only while they disagree, and applying it reports it as typed or committed.
  it('offers the sheet\'s darkvision in this map\'s squares, until the field holds it', () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    const { rerender } = render(<TokenVisionField value={3} onChange={onChange} onCommit={onCommit} feetPerSquare={10} sheetFeet={60} />);
    expect(screen.getByText('Sheet: 60 ft')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Apply the sheet's darkvision, 60 ft" }));
    expect(onChange).toHaveBeenCalledWith(6);
    expect(onCommit).toHaveBeenCalledWith(6);

    rerender(<TokenVisionField value={6} onChange={onChange} feetPerSquare={10} sheetFeet={60} />);
    expect(screen.getByText('Sheet: 60 ft')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Apply/ })).toBeNull();
    rerender(<TokenVisionField value={3} onChange={onChange} feetPerSquare={10} />);
    expect(screen.queryByText(/Sheet:/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Apply/ })).toBeNull();
  });

  it('leaves a sight the sheet set alone when the box is left untouched', () => {
    const onCommit = vi.fn();
    render(<TokenVisionField value={7.5} onCommit={onCommit} feetPerSquare={8} sheetFeet={60} />);
    fireEvent.blur(screen.getByLabelText('Darkvision in grid squares'));
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Apply/ })).toBeNull();
  });

  // p09: one field per sense; a sheet that names no such sense says so, and the Apply slot stays empty.
  it('holds blindsight and truesight too, and says when the sheet has none', () => {
    const onCommit = vi.fn();
    const { rerender } = render(<TokenVisionField sense="blindsight" value={0} onCommit={onCommit} feetPerSquare={5} sheetFeet={10} />);
    expect(screen.getByText('Blindsight (squares)')).toBeTruthy();
    expect(screen.getByText(/through walls too\. 0 is none, 2 is 10 ft on this map/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Apply the sheet's blindsight, 10 ft" }));
    expect(onCommit).toHaveBeenCalledWith(2);
    rerender(<TokenVisionField sense="truesight" value={0} onCommit={onCommit} feetPerSquare={5} sheetFeet={0} />);
    expect(screen.getByLabelText('Truesight in grid squares')).toBeTruthy();
    expect(screen.getByText('Sheet: none')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Apply/ })).toBeNull();
  });
});
