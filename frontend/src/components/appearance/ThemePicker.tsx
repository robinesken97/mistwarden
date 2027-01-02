// Modified for Mistwarden on 2026-12-25: with `actions` two columns, Readability for every theme (Admin's Appearance).
// Modified for Mistwarden on 2026-12-20: a retired theme is shown, and sent, as the one that took its place.
// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
/**
 * ThemePicker
 *
 * Presentational theme + font picker shared between AdminPage (Appearance tab)
 * and ProfilePage (Preferences). Live-previews theme/font on click via the
 * existing applyThemeColors / applyFont helpers — the parent decides when to
 * persist the choice (admin saves to SystemSettings, profile saves to
 * User.preferences).
 */

import { BookOpen, Check, Eye, Palette, Plus, X, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Row, RowGroup } from '@/components/ui/Row';
import { NEXT_COLUMN } from '@/components/ui/SettingsBlocks';
import { GHOST_IN_ROW, Select } from '@/components/ui/Input';
import {
  PRESET_THEMES,
  FONT_OPTIONS,
  applyThemeColors,
  applyFont,
  buildCustomThemeColors,
  currentThemeId,
  hexToRgbChannels,
  type FontOption,
  type ThemeColors,
} from '../../themes';
import type { CustomThemeColors } from '@/types';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { contrastRatioChannels, AA_TEXT } from '../../utils/color';

export type ThemePickerColors = CustomThemeColors;

export interface ThemePickerValue {
  themeId: string;
  fontId: string;
  customColors: ThemePickerColors;
}

interface ThemePickerProps {
  themeId: string;
  fontId: string;
  customColors: ThemePickerColors;
  onChange: (next: ThemePickerValue) => void;
  /** When true (default), clicking a swatch immediately re-paints the page. */
  livePreview?: boolean;
  /** A line under the "Color theme" head: what the choice here does. */
  note?: ReactNode;
  /** The page's buttons. With them the picker stands in two columns and shows Readability for every theme (Admin's Appearance). */
  actions?: ReactNode;
}

export const DEFAULT_CUSTOM_COLORS: ThemePickerColors = { primary: '#7C9A6E' };

/** The full palette the picked colors give. */
const derive = ({ primary, accent, background, text, scheme }: ThemePickerColors) =>
  buildCustomThemeColors({
    primary: hexToRgbChannels(primary),
    accent: accent && hexToRgbChannels(accent),
    background: background && hexToRgbChannels(background),
    text: text && hexToRgbChannels(text),
    scheme,
  });

const hexOf = (channels: string) => `#${channels.split(' ').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

export default function ThemePicker({
  themeId: storedThemeId,
  fontId,
  customColors,
  onChange,
  livePreview = true,
  note,
  actions,
}: ThemePickerProps) {
  // A retired theme's id is shown, and sent back with a new font, as the theme that took its place (themes.ts RETIRED_THEMES).
  const themeId = currentThemeId(storedThemeId);
  const previewCustom = (next: ThemePickerColors) => {
    if (!livePreview) return;
    applyThemeColors(derive(next));
  };

  const handlePreset = (id: string) => {
    const theme = PRESET_THEMES.find(t => t.id === id);
    if (theme && livePreview) applyThemeColors(theme.colors);
    onChange({ themeId: id, fontId, customColors });
  };

  const handleCustom = () => {
    previewCustom(customColors);
    onChange({ themeId: 'custom', fontId, customColors });
  };

  const changeCustom = (updated: ThemePickerColors) => {
    previewCustom(updated);
    onChange({ themeId: 'custom', fontId, customColors: updated });
  };

  const handleFont = (font: FontOption) => {
    if (livePreview) applyFont(font);
    onChange({ themeId, fontId: font.id, customColors });
  };

  const font = FONT_OPTIONS.find((f) => f.id === fontId) ?? FONT_OPTIONS[0];
  const rgb = (channels: string) => `rgb(${channels.split(' ').join(',')})`;
  const chosen = (selected: boolean) => (
    <span className="flex w-5 justify-center">{selected && <Check className="size-5 text-brand-ink" aria-hidden="true" />}</span>
  );

  const shownColors = themeId === 'custom' ? derive(customColors) : (PRESET_THEMES.find((t) => t.id === themeId) ?? PRESET_THEMES[0]).colors;
  // What a color left to the theme comes out as, for its swatch.
  const automatic = themeId === 'custom' ? { accent: hexOf(shownColors.accent), background: hexOf(shownColors.bgBase), text: hexOf(shownColors.ink) } : null;

  const colorGroups = (
    <>
      <RowGroup title="Color theme" icon={Palette} headAs="h2" note={note}>
        {PRESET_THEMES.map(theme => (
          <Row
            key={theme.id}
            as="button"
            className="w-full text-left"
            fill="hover:before:bg-fill"
            onClick={() => handlePreset(theme.id)}
            aria-pressed={themeId === theme.id}
            lead={(
              <span
                className="size-10 rounded-full border border-ink/20"
                style={{ background: `linear-gradient(135deg, ${rgb(theme.colors.bgBase)} 50%, ${rgb(theme.colors.brand)} 50%)` }}
              />
            )}
            title={theme.name}
            line={theme.description}
            trailing={chosen(themeId === theme.id)}
          />
        ))}
        <Row
          as="button"
          className="w-full text-left"
          fill="hover:before:bg-fill"
          onClick={handleCustom}
          aria-pressed={themeId === 'custom'}
          lead={(
            <span className="grid size-10 place-items-center rounded-full border border-dashed border-ink/30 text-ink-muted">
              <Plus className="size-5" aria-hidden="true" />
            </span>
          )}
          title="Custom"
          line="Pick your own colors."
          trailing={chosen(themeId === 'custom')}
        />
      </RowGroup>

      {themeId === 'custom' && (
          <RowGroup title="Custom colors" icon={Palette} headAs="h2">
            {([
              ['primary', 'Primary'],
              ['accent', 'Accent'],
              ['background', 'Background'],
              ['text', 'Text'],
            ] as const).map(([key, label]) => (
              <Row
                key={key}
                as="label"
                lead={(
                  <input
                    type="color"
                    value={customColors[key] ?? (key === 'primary' ? '' : automatic?.[key])}
                    onChange={e => changeCustom({ ...customColors, [key]: e.target.value })}
                    className="size-10 cursor-pointer appearance-none overflow-hidden rounded-full border border-ink/20 bg-transparent p-0 [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
                    aria-label={`${label} color`}
                  />
                )}
                title={label}
                trailing={(
                  <span className="flex items-center gap-2">
                    <span className="text-sm text-ink-muted tabular-nums">{customColors[key] ?? 'Automatic'}</span>
                    {key !== 'primary' && customColors[key] !== undefined && (
                      <button
                        type="button"
                        aria-label={`Automatic ${label.toLowerCase()} color`}
                        title="Back to automatic."
                        className="-my-2.5 grid size-11 place-items-center rounded-ui text-ink-muted hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand"
                        onClick={(e) => { e.preventDefault(); const rest = { ...customColors }; delete rest[key]; changeCustom(rest); }}
                      >
                        <RotateCcw className="size-5" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                )}
              />
            ))}
            {customColors.background === undefined && (
              <ChoiceSegments
                label="Light or dark"
                className="pt-3"
                value={customColors.scheme ?? 'light'}
                options={[['light', 'Light'], ['dark', 'Dark']] as const}
                onChange={(scheme) => changeCustom({ ...customColors, scheme })}
              />
            )}
          </RowGroup>
      )}
    </>
  );
  const fontGroup = (
    <RowGroup title="Font" icon={BookOpen} headAs="h2">
      <Row
        title="Font family"
        trailing={(
          <Select
            aria-label="Font family"
            value={font.id}
            onChange={(e) => {
              const next = FONT_OPTIONS.find((f) => f.id === e.target.value);
              if (next) handleFont(next);
            }}
            className={GHOST_IN_ROW}
          >
            {FONT_OPTIONS.map((f) => <option key={f.id} value={f.id} data-short={f.name.split(' (')[0]}>{f.name}</option>)}
          </Select>
        )}
      />
      <p className="pt-1 text-xl leading-7 text-ink-secondary [text-box:trim-both_cap_alphabetic]" style={{ fontFamily: font.heading }}>
        The quick brown fox jumps over the lazy dog.
      </p>
    </RowGroup>
  );
  const readability = <ContrastReport colors={shownColors} />;

  // One child of the page's column, so the group break alone parts the groups.
  if (actions === undefined) {
    return (
      <div>
        {colorGroups}
        {themeId === 'custom' && readability}
        {fontGroup}
      </div>
    );
  }
  return (
    <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
      <div className="min-w-0">{colorGroups}</div>
      {/* The custom colours end with the Light or dark choice until a background is picked, not with a row. */}
      <div className={themeId === 'custom' && customColors.background === undefined ? 'min-w-0' : NEXT_COLUMN}>
        {fontGroup}
        {readability}
        {actions}
      </div>
    </div>
  );
}

const PICK_NAMES = { background: 'Background', accent: 'Accent', text: 'Text' } as const;

/**
 * Live readability check (custom colors; Admin's Appearance shows it for every theme).
 *
 * Preset themes are verified by themes.contrast.test.ts, but custom colors are
 * whatever the user picks — this gives them the same feedback before they save
 * a combination nobody can read. Uses the same contrast helper as the test, so
 * the two can never disagree.
 */
function ContrastReport({ colors: derived }: { colors: ThemeColors }) {
  const checks = [
    { label: 'Body text on background', fg: derived.ink, bg: derived.bgBase },
    { label: 'Muted text on background', fg: derived.inkMuted, bg: derived.bgBase },
    { label: 'Primary text on background', fg: derived.brand, bg: derived.bgBase },
    { label: 'Button label on accent', fg: derived.accentText, bg: derived.accent },
  ].map((check) => ({ ...check, ratio: contrastRatioChannels(check.fg, check.bg) }));

  const failing = checks.filter((c) => c.ratio < AA_TEXT);

  return (
    <RowGroup title="Readability" icon={Eye} headAs="h2">
      <ul>
        {checks.map((check) => {
          const passes = check.ratio >= AA_TEXT;
          return (
            <li key={check.label} data-row="">
              <Row
                // The mark keeps the ring's column, not its height: a one-line row counts its own ink.
                className="[&>.row-ring]:h-0! [&>.row-ring]:content-center [&>.row-text]:min-h-0!"
                lead={passes
                  ? <Check className="size-5 text-success-ink" role="img" aria-label="Readable" />
                  : <X className="size-5 text-danger-ink" role="img" aria-label="Too faint" />}
                title={check.label}
                trailing={<span className={`text-sm tabular-nums [text-box:trim-both_cap_alphabetic] ${passes ? 'text-ink-muted' : 'font-semibold text-danger-ink'}`}>{check.ratio.toFixed(1)}:1</span>}
              />
            </li>
          );
        })}
      </ul>
      {!!derived.adjusted?.length && (
        <p className="pt-3 text-sm text-ink-muted">
          Adjusted to stay readable: {derived.adjusted.map((pick) => PICK_NAMES[pick]).join(', ')}.
        </p>
      )}
      {failing.length > 0 && (
        <p className="pt-3 text-sm text-ink-muted">
          {failing.length === 1 ? 'One combination falls' : `${failing.length} combinations fall`} below the
          4.5:1 minimum for readable text. Mistwarden adjusts these automatically where it can, but picking a
          darker text color or a lighter background gives a better result.
        </p>
      )}
    </RowGroup>
  );
}
