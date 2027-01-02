/**
 * The Lights panel's Global Illumination switch and its warning.
 *
 * With lighting on, Global Illumination off and no lights placed, players
 * see only their darkvision, which for most tokens is nothing. The panel
 * says so, because a GM who has just untied the setting from "see
 * everything" needs to know why the map went dark for the table.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@/test/select';
import ts from 'typescript';
import GmLightControls, { lightPresets } from '../GmLightControls';
import type { SceneLightingProps } from '../map/SceneLighting';
import { switchOf, turn } from '@/test/railCards';

function renderPanel({ lightCount = 0, ...over }: Partial<SceneLightingProps> = {}) {
  const onGlobalIlluminationChange = vi.fn();
  const onLightingEnabledChange = vi.fn();
  render(
    <GmLightControls
      lightMode={null}
      onLightModeChange={vi.fn()}
      lightCount={lightCount}
      onClearAll={vi.fn()}
      lighting={{ lightingEnabled: true, globalIllumination: false, wallCount: 0, lightCount, onLightingEnabledChange, onGlobalIlluminationChange, ...over }}
    />
  );
  return { onGlobalIlluminationChange, onLightingEnabledChange };
}

const WARNING = /No lights placed and Global light is off/;

describe('GmLightControls', () => {
  it('warns when lighting is on, Global Illumination is off and there are no lights', () => {
    renderPanel();
    expect(screen.getByText(WARNING)).toBeTruthy();
  });

  it('does not warn once a light is placed', () => {
    renderPanel({ lightCount: 1 });
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('does not warn under Global Illumination', () => {
    renderPanel({ globalIllumination: true });
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('does not warn while dynamic lighting is off, and disables the switch', () => {
    renderPanel({ lightingEnabled: false });
    expect(screen.queryByText(WARNING)).toBeNull();
    expect(switchOf('Global light')).toBeDisabled();
  });

  it('shows Global light overridden while a time of day has lights decide, with the reason, and offers no switch', () => {
    renderPanel({ globalIllumination: false, lightsDecideBy: 'night', lightCount: 1 });
    expect(screen.getByText('Off while Night is active: lights decide. The scene\'s own setting applies again after it.')).toBeTruthy();
    expect(switchOf('Global light')).not.toBeChecked();
    expect(switchOf('Global light')).toBeDisabled();
  });

  it('says nothing of a time of day while dynamic lighting is off', () => {
    renderPanel({ lightingEnabled: false, lightsDecideBy: 'night' });
    expect(screen.queryByText(/lights decide/)).toBeNull();
  });

  it('reports the switch being turned on', () => {
    const { onGlobalIlluminationChange } = renderPanel();
    turn('Global light', true);
    expect(onGlobalIlluminationChange).toHaveBeenCalledWith(true);
  });

  // A new scene starts with dynamic lighting off, and the tab only pointed at the scene's settings.
  it('turns Dynamic lighting on right here', () => {
    const { onLightingEnabledChange } = renderPanel({ lightingEnabled: false });
    turn('Dynamic lighting', true);
    expect(onLightingEnabledChange).toHaveBeenCalledWith(true);
  });

  it.each([
    [{ lightCount: 2 }, 'This scene has lights. They change nothing the players see until Dynamic lighting is on.'],
    [{ wallCount: 3, lightCount: 2 }, 'This scene has walls and lights. Until Dynamic lighting is on, the players see only its doors and windows.'],
  ])('says in one sentence that what stands on the scene does nothing yet: %o', (over, words) => {
    renderPanel({ lightingEnabled: false, ...over });
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('says nothing of it on an empty scene, nor with Dynamic lighting on', () => {
    renderPanel({ lightingEnabled: false });
    renderPanel({ lightCount: 2, wallCount: 2 });
    expect(screen.queryByText(/They change nothing/)).toBeNull();
  });

  it('names the preset the radii match, or Custom', () => {
    render(<GmLightControls lightMode="light-place" onLightModeChange={vi.fn()} lightCount={0} onClearAll={vi.fn()}
      placementDefaults={{ brightRadius: 4, dimRadius: 9, color: '#ffcc66' }} />);
    expect(screen.getByRole('combobox', { name: 'Preset' })).toHaveValue('Custom');
  });

  it('has the SRD lights in squares, the dim radius counted from the middle, and a campfire', () => {
    expect(lightPresets(5)).toEqual([
      { label: 'Candle', bright: 1, dim: 2 },
      { label: 'Torch', bright: 4, dim: 8 },
      { label: 'Lamp', bright: 3, dim: 9 },
      { label: 'Lantern', bright: 6, dim: 12 },
      { label: 'Lantern, hooded', bright: 0, dim: 1 },
      { label: 'Campfire', bright: 8, dim: 16 },
    ]);
  });

  it('has them in the squares of the map, and offers and names them so', () => {
    expect(lightPresets(10).slice(0, 2)).toEqual([{ label: 'Candle', bright: 0.5, dim: 1 }, { label: 'Torch', bright: 2, dim: 4 }]);
    // Never less than the server takes.
    expect(lightPresets(50)[4]).toEqual({ label: 'Lantern, hooded', bright: 0, dim: 0.5 });
    const onDefaultsChange = vi.fn();
    render(<GmLightControls lightMode="light-place" onLightModeChange={vi.fn()} lightCount={0} onClearAll={vi.fn()} feetPerSquare={10}
      onDefaultsChange={onDefaultsChange} placementDefaults={{ brightRadius: 2, dimRadius: 4, color: '#ffcc66' }} />);
    expect(screen.getByRole('combobox', { name: 'Preset' })).toHaveValue('Torch');
    chooseOption(screen.getByRole('combobox', { name: 'Preset' }), 'Lantern');
    expect(onDefaultsChange).toHaveBeenCalledWith({ brightRadius: 3, dimRadius: 6, color: '#ffcc66' });
  });

  it('shows the open light\'s radii as the map\'s new scale leaves them, also after its slider was moved', () => {
    vi.useFakeTimers();
    try {
      const light = { id: 'l', x: 0, y: 0, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
      const onChange = vi.fn();
      const panel = (selectedLight: typeof light) => (
        <GmLightControls lightMode="light-select" onLightModeChange={vi.fn()} lightCount={1} onClearAll={vi.fn()} selectedLight={selectedLight} onSelectedLightChange={onChange} />
      );
      const { rerender } = render(panel(light));
      const slider = (name: RegExp) => screen.getByRole('slider', { name }) as HTMLInputElement;
      fireEvent.change(slider(/Dim light/), { target: { value: '10' } });
      vi.advanceTimersByTime(100);
      expect(onChange).toHaveBeenLastCalledWith({ ...light, dimRadius: 10 });
      rerender(panel({ ...light, dimRadius: 10 }));
      expect(slider(/Dim light/).value).toBe('10');
      // 10 feet a square now: the server sent the light again.
      rerender(panel({ ...light, brightRadius: 2, dimRadius: 5 }));
      expect([slider(/Bright light/).value, slider(/Dim light/).value]).toEqual(['2', '5']);
      fireEvent.change(slider(/Bright light/), { target: { value: '3' } });
      vi.advanceTimersByTime(100);
      expect(onChange).toHaveBeenLastCalledWith({ ...light, brightRadius: 3, dimRadius: 5 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sets both radii from a preset', () => {
    const onDefaultsChange = vi.fn();
    render(<GmLightControls lightMode="light-place" onLightModeChange={vi.fn()} lightCount={0} onClearAll={vi.fn()}
      onDefaultsChange={onDefaultsChange} placementDefaults={{ brightRadius: 4, dimRadius: 8, color: '#ffcc66' }} />);
    expect(screen.getByRole('combobox', { name: 'Preset' })).toHaveValue('Torch');
    chooseOption(screen.getByRole('combobox', { name: 'Preset' }), 'Lantern');
    expect(onDefaultsChange).toHaveBeenCalledWith({ brightRadius: 6, dimRadius: 12, color: '#ffcc66' });
  });
});

// The colour box refused every value but a complete colour, so each key
// typed into it was undone at once and nothing could be typed there.
describe('the light colour box', () => {
  function renderColour() {
    const onDefaultsChange = vi.fn();
    render(
      <GmLightControls
        lightMode="light-place"
        onLightModeChange={vi.fn()}
        lightCount={0}
        onClearAll={vi.fn()}
        onDefaultsChange={onDefaultsChange}
        placementDefaults={{ brightRadius: 4, dimRadius: 8, color: '#ffcc66' }}
      />
    );
    fireEvent.click(screen.getByLabelText('Pick a custom color'));
    return { onDefaultsChange, box: screen.getByRole('textbox', { name: 'Custom color hex code' }) as HTMLInputElement };
  }

  it('takes a colour typed one key at a time', async () => {
    const { onDefaultsChange, box } = renderColour();
    await userEvent.clear(box);
    await userEvent.type(box, '#FF9933');
    expect(box.value).toBe('#FF9933');
    expect(onDefaultsChange).toHaveBeenLastCalledWith({ brightRadius: 4, dimRadius: 8, color: '#ff9933' });
  });

  it('takes a colour typed without the #', async () => {
    const { onDefaultsChange, box } = renderColour();
    await userEvent.clear(box);
    await userEvent.type(box, '66aaff');
    expect(onDefaultsChange).toHaveBeenLastCalledWith({ brightRadius: 4, dimRadius: 8, color: '#66aaff' });
  });

  it('goes back to the colour in use when left unfinished', async () => {
    const { onDefaultsChange, box } = renderColour();
    await userEvent.clear(box);
    await userEvent.type(box, '#ff9');
    expect(box.value).toBe('#ff9');
    fireEvent.blur(box);
    expect(box.value).toBe('#ffcc66');
    expect(onDefaultsChange).not.toHaveBeenCalled();
  });
});

// The setting is written one way wherever a user reads or hears its name: the
// Lights panel, Edit scene and the message when a change fails, as Global
// light; its old name, Global Illumination, is shown nowhere. Only what a
// page may show or speak is read, a JSX text or a string's or a template's
// text, such as a label, an aria-label, a title or a message; comments and
// code are left alone.
describe('the name Global light', () => {
  const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/__tests__/**', '!/src/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true });

  /** The text in a source a page may show or speak: JSX text, and string and template text. */
  function shownText(file: string, source: string): string[] {
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
    const found: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
        || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push(node.text);
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return found;
  }

  it('reads what a page shows, and not comments or names', () => {
    const sample = [
      '// skipped under global illumination',
      'const globalIllumination = true;',
      'export const Switch = () => <label title="Lit" aria-label="Global illumination">Global illumination</label>;',
      "export const message = `Could not change ${'x'} global illumination`;",
    ].join('\n');
    expect(shownText('/sample.tsx', sample)).toEqual(['Lit', 'Global illumination', 'Global illumination', 'Could not change ', 'x', ' global illumination']);
  });

  it('is spelled Global light wherever a page shows it, and Global Illumination nowhere', () => {
    expect(Object.keys(sources)).toContain('/src/components/campaign/map/SceneLighting.tsx');
    // Only a source with either name in it can show it: the rest are not parsed.
    const naming = Object.entries(sources).filter(([, source]) => /global (illumination|light\b)/i.test(source));
    expect(naming.map(([file]) => file)).toContain('/src/components/campaign/map/SceneLighting.tsx');
    const shown = naming.flatMap(([file, source]) => shownText(file, source).map((text) => [file, text] as const));
    expect(shown.flatMap(([file, text]) => [...text.matchAll(/global illumination/gi)].map((m) => `${file}: ${m[0]}`))).toEqual([]);
    expect(shown.flatMap(([file, text]) => [...text.matchAll(/global light\b/gi)].filter((m) => m[0] !== 'Global light').map((m) => `${file}: ${m[0]}`))).toEqual([]);
  });
});
