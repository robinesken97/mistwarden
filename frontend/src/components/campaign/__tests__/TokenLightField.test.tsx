import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { lightAtScale } from '@/utils/rules/gearRules';
import TokenLightField from '../TokenLightField';

const torch = { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };

describe('TokenLightField', () => {
  it('lights a torch when switched on, and puts it out keeping its settings', () => {
    const onChange = vi.fn();
    const { rerender } = render(<TokenLightField feetPerSquare={5} value={null} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Carries a light'));
    expect(onChange).toHaveBeenLastCalledWith(torch);

    rerender(<TokenLightField feetPerSquare={5} value={{ ...torch, color: '#66aaff' }} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Carries a light'));
    expect(onChange).toHaveBeenLastCalledWith({ ...torch, color: '#66aaff', enabled: false });
  });

  it('sets a preset in one change', () => {
    const onChange = vi.fn();
    render(<TokenLightField feetPerSquare={5} value={torch} onChange={onChange} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Light source' }));
    fireEvent.click(screen.getByRole('option', { name: 'Lantern' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...torch, brightRadius: 6, dimRadius: 12 });
  });

  it('offers them in the squares of the map, and keeps a light\'s feet on another scale', () => {
    const onChange = vi.fn();
    render(<TokenLightField feetPerSquare={10} value={null} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Carries a light'));
    expect(onChange).toHaveBeenLastCalledWith({ ...torch, brightRadius: 2, dimRadius: 4 });
    expect(lightAtScale(torch, 5, 10)).toEqual({ ...torch, brightRadius: 2, dimRadius: 4 });
  });

  it('keeps dim at least bright, as the server requires, and saves a radius once on blur', () => {
    const onChange = vi.fn();
    render(<TokenLightField feetPerSquare={5} value={torch} onChange={onChange} />);
    const bright = screen.getByLabelText('Bright light radius in grid squares');
    fireEvent.change(bright, { target: { value: '1' } });
    fireEvent.change(bright, { target: { value: '10' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(bright);
    expect(onChange.mock.calls).toEqual([[{ ...torch, brightRadius: 10, dimRadius: 10 }]]);
  });
});
