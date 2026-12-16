/**
 * Time of Day period editor (the vibe periods)
 *
 * GM-only modal for adding, editing, and removing time-of-day periods.
 * Each period has a name, hue color and CSS filter (built via sliders); it
 * changes only the map's look. Music comes from moods, so a period has no track.
 * Saves to PUT /api/campaigns/:id/vibe — backend validates and persists.
 */

import { useState, useCallback, useId } from 'react';
import { Plus, Trash2, RotateCcw, Clock } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import Toast, { useToast } from '@/components/Toast';
import api from '@/services/api';
import type { VibePeriod, VibeSettings } from '@/types';
import { Block, BlockHeader, BlockStack, Button, Hint, Input, Modal } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { periodPicture } from '@/utils/periodPicture';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Slider } from '@/components/campaign/map/cardParts';

// ============================================
// Default presets (mirrors backend vibe-presets.ts)
// ============================================

const DEFAULT_PERIODS: VibePeriod[] = [
  { name: 'dawn', hue: '#E8B4C8', filter: 'brightness(0.92) saturate(0.95) hue-rotate(-5deg)', audio: null, picture: 'day' },
  { name: 'day',  hue: '#FFFFFF', filter: 'brightness(1.0) saturate(1.0)', audio: null, picture: 'day' },
  { name: 'dusk', hue: '#FF9966', filter: 'brightness(0.85) saturate(1.1)', audio: null, picture: 'day' },
  { name: 'night', hue: '#1A1A2E', filter: 'brightness(0.6) saturate(0.7) contrast(1.1)', audio: null, picture: 'night' },
];

/** Whether `periods` are not the default ones, in what a period holds that the editor changes. */
function differsFromDefaults(periods: VibePeriod[]): boolean {
  const key = (p: VibePeriod) => [p.name, p.hue, p.filter ?? '', periodPicture(p), p.lightsDecide === true].join('|');
  return periods.map(key).join('\n') !== DEFAULT_PERIODS.map(key).join('\n');
}

const PICTURE_CHOICES = [['day', 'Day'], ['night', 'Night']] as const;

// ============================================
// Filter string helpers
// ============================================

interface FilterValues {
  brightness: number;  // 0.3 – 1.5
  saturate: number;    // 0.0 – 2.0
  contrast: number;    // 0.5 – 1.5
  hueRotate: number;   // -90 – 90 (degrees)
}

function parseFilter(filterStr: string): FilterValues {
  const get = (name: string, defaultVal: number) => {
    const m = filterStr.match(new RegExp(`${name}\\(([\\d.-]+)(?:deg)?\\)`));
    return m ? parseFloat(m[1]) : defaultVal;
  };
  return {
    brightness: get('brightness', 1.0),
    saturate:   get('saturate',   1.0),
    contrast:   get('contrast',   1.0),
    hueRotate:  get('hue-rotate', 0),
  };
}

function buildFilter(v: FilterValues): string {
  const parts: string[] = [];
  if (Math.abs(v.brightness - 1.0) > 0.001) parts.push(`brightness(${v.brightness.toFixed(2)})`);
  if (Math.abs(v.saturate - 1.0) > 0.001)   parts.push(`saturate(${v.saturate.toFixed(2)})`);
  if (Math.abs(v.contrast - 1.0) > 0.001)   parts.push(`contrast(${v.contrast.toFixed(2)})`);
  if (Math.abs(v.hueRotate) > 0.5)           parts.push(`hue-rotate(${Math.round(v.hueRotate)}deg)`);
  return parts.length ? parts.join(' ') : 'brightness(1.0) saturate(1.0)';
}

// ============================================
// Period editor sub-component
// ============================================

interface PeriodEditorProps {
  period: VibePeriod;
  index: number;
  canDelete: boolean;
  onChange: (index: number, updated: VibePeriod) => void;
  onDelete: (index: number) => void;
}

function PeriodEditor({ period, index, canDelete, onChange, onDelete }: PeriodEditorProps) {
  const filterVals = parseFilter(period.filter ?? '');
  const pictureHelpId = useId();
  const lightsHelpId = useId();
  const nameId = useId();
  const hueId = useId();

  const updateFilterVal = (key: keyof FilterValues, val: number) => {
    const updated = { ...filterVals, [key]: val };
    onChange(index, { ...period, filter: buildFilter(updated) });
  };

  return (
    <div className="p-4 rounded-lg bg-parchment border border-moss-green/20">
      <BlockStack>
        {/* Period name + delete */}
        <Block>
          <FieldLabel htmlFor={nameId}>Period Name</FieldLabel>
          <div className="flex items-center gap-3">
            <Input
              id={nameId}
              type="text"
              value={period.name}
              maxLength={CAMPAIGN_LIMITS.maxVibePeriodNameLength}
              onChange={(e) => onChange(index, { ...period, name: e.target.value })}
              placeholder="e.g. dawn, midday, twilight..."
            />
            <button
              onClick={() => onDelete(index)}
              disabled={!canDelete}
              aria-label={`Remove ${period.name.trim() || `period ${index + 1}`}`}
              title={canDelete ? 'Remove this period' : 'Cannot remove the only period'}
              className="touch-target inline-flex shrink-0 items-center justify-center p-2 rounded-lg text-danger-ink hover:bg-danger/10 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </Block>

        {/* Which picture of a map it shows */}
        <Block>
          <ChoiceSegments
            label="Map picture"
            value={periodPicture(period)}
            options={PICTURE_CHOICES}
            onChange={(picture) => onChange(index, { ...period, picture })}
            describedBy={pictureHelpId}
          />
          <Hint id={pictureHelpId}>
            Night shows a map&apos;s night picture without this tint; a map without one shows its picture under the tint.
          </Hint>
        </Block>

        {/* Global light off on every scene while it is in force */}
        <SettingsRow bare label="Lights decide" hint="On: Global light is off on every scene while this period is active, so only lights and darkvision show players the map. Only on scenes with dynamic lighting." hintId={lightsHelpId}>
          <OnOff label="Lights decide" checked={period.lightsDecide === true} onChange={(v) => onChange(index, { ...period, lightsDecide: v })} describedBy={lightsHelpId} />
        </SettingsRow>

        {/* Hue color + preview */}
        <Block>
          <FieldLabel htmlFor={hueId}>Hue Color</FieldLabel>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={period.hue}
              aria-label="Hue Color picker"
              onChange={(e) => onChange(index, { ...period, hue: e.target.value })}
              className="w-10 h-10 rounded-lg border border-moss-green/20 cursor-pointer bg-transparent"
            />
            <input
              id={hueId}
              type="text"
              value={period.hue}
              maxLength={7}
              pattern="^#[0-9A-Fa-f]{6}$"
              onChange={(e) => {
                const v = e.target.value;
                if (/^#[0-9A-Fa-f]{0,6}$/.test(v)) {
                  onChange(index, { ...period, hue: v });
                }
              }}
              className="input-field w-32 font-mono text-sm"
              placeholder="#FF9966"
            />
            {/* Preview swatch */}
            <div className="flex-1 h-8 rounded-lg ring-1 ring-black/10" style={{ backgroundColor: period.hue }} />
          </div>
        </Block>

        {/* Filter sliders */}
        <Block>
          <BlockHeader as="p" tone="sub">Visual Filter</BlockHeader>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Block><Slider label="Brightness" valueText={filterVals.brightness.toFixed(2)} min={0.3} max={1.5} step={0.05} value={filterVals.brightness} onChange={(v) => updateFilterVal('brightness', v)} /></Block>
            <Block><Slider label="Saturation" valueText={filterVals.saturate.toFixed(2)} min={0} max={2} step={0.05} value={filterVals.saturate} onChange={(v) => updateFilterVal('saturate', v)} /></Block>
            <Block><Slider label="Contrast" valueText={filterVals.contrast.toFixed(2)} min={0.5} max={1.5} step={0.05} value={filterVals.contrast} onChange={(v) => updateFilterVal('contrast', v)} /></Block>
            <Block><Slider label="Hue Shift" valueText={`${Math.round(filterVals.hueRotate)}°`} min={-90} max={90} step={5} value={filterVals.hueRotate} onChange={(v) => updateFilterVal('hueRotate', v)} /></Block>
          </div>

          {/* Computed filter string */}
          <p className="text-xs font-mono text-stone-gray bg-parchment px-2 py-1 rounded-sm border border-moss-green/20 truncate">
            {period.filter || 'brightness(1.0) saturate(1.0)'}
          </p>
        </Block>

        {/* Filter preview */}
        <Block>
          <FieldLabel as="div">Preview</FieldLabel>
          <div className="relative h-16 rounded-lg overflow-hidden ring-1 ring-moss-green/20">
            {/* Simulated map background */}
            <div
              className="absolute inset-0 bg-linear-to-br/srgb from-success via-success to-warning"
              style={{ filter: period.filter || undefined }}
            />
            {/* Hue overlay */}
            <div
              className="absolute inset-0"
              style={{ backgroundColor: period.hue, opacity: 0.15, mixBlendMode: 'multiply' }}
            />
            <span className="absolute bottom-1 right-2 text-xs text-white/80 drop-shadow-sm capitalize">
              {period.name}
            </span>
          </div>
        </Block>
      </BlockStack>
    </div>
  );
}

// ============================================
// Main Modal
// ============================================

interface ConfigureVibeModalProps {
  onClose: () => void;
}

export default function ConfigureVibeModal({ onClose }: ConfigureVibeModalProps) {
  const { campaign, updateVibeSettings } = useCampaign();
  const { toast, showToast, hideToast } = useToast();

  // Initialize local state from campaign's current vibeSettings
  const [periods, setPeriods] = useState<VibePeriod[]>(
    () => (campaign?.vibeSettings?.periods ?? DEFAULT_PERIODS).map((p) => ({ ...p }))
  );
  const [isSaving, setIsSaving] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');

  const handleClose = useCallback(() => onClose(), [onClose]);

  // ============================================
  // Period CRUD
  // ============================================

  const handlePeriodChange = useCallback((index: number, updated: VibePeriod) => {
    setPeriods((prev) => prev.map((p, i) => (i === index ? updated : p)));
  }, []);

  const handleAddPeriod = () => {
    setPeriods((prev) => [
      ...prev,
      { name: `Period ${prev.length + 1}`, hue: '#AABBCC', filter: 'brightness(1.0) saturate(1.0)', audio: null, picture: 'day' },
    ]);
  };

  const handleDeletePeriod = (index: number) => {
    setPeriods((prev) => prev.filter((_, i) => i !== index));
  };

  const restoreDefaults = () => {
    setPeriods(DEFAULT_PERIODS.map((p) => ({ ...p })));
    setConfirmRestore(false);
  };

  // The person's own periods are lost by it, so it asks first; periods that are the defaults lose nothing.
  const handleRestoreDefaults = () => (differsFromDefaults(periods) ? setConfirmRestore(true) : restoreDefaults());

  // ============================================
  // Validation
  // ============================================

  const validate = (): string | null => {
    if (periods.length === 0) return 'At least one period is required.';
    if (periods.length > CAMPAIGN_LIMITS.maxVibePeriods) return `Maximum ${CAMPAIGN_LIMITS.maxVibePeriods} periods allowed.`;
    const names = periods.map((p) => p.name.trim().toLowerCase());
    for (const name of names) {
      if (!name) return 'All period names must be non-empty.';
      if (name.length > CAMPAIGN_LIMITS.maxVibePeriodNameLength) return `Period names must be ${CAMPAIGN_LIMITS.maxVibePeriodNameLength} characters or fewer.`;
    }
    const unique = new Set(names);
    if (unique.size !== names.length) return 'Period names must be unique.';
    for (const p of periods) {
      if (!/^#[0-9A-Fa-f]{6}$/.test(p.hue)) {
        return `"${p.name}" has an invalid hue color. Use format #RRGGBB.`;
      }
    }
    return null;
  };

  // ============================================
  // Save
  // ============================================

  const handleSave = async () => {
    const error = validate();
    if (error) {
      showToast(error, 'error');
      return;
    }

    if (!campaign) return;

    const newSettings: VibeSettings = {
      ...(campaign.vibeSettings ?? {}),
      enabled: true, // always keep enabled when DM is actively managing it
      periods: periods.map((p) => ({
        ...p,
        name: p.name.trim(),
        filter: p.filter || 'brightness(1.0) saturate(1.0)',
        picture: periodPicture(p),
        // A period no longer plays a track, so an old one is dropped on save
        // (it could also be gone, and the server would refuse the save).
        audio: null,
      })),
    };

    setIsSaving(true);
    try {
      const result = await api.updateVibeSettings(campaign.id, newSettings);
      // Patch local context so VibeTracker reflects new periods immediately
      updateVibeSettings(result.vibeSettings, result.currentVibe);
      showToast('Times of day saved!', 'success');
      setTimeout(onClose, 900);
    } catch (err) {
      console.error('Failed to save the times of day:', errorSummary(err));
      showToast(apiErrorMessage(err) || 'Failed to save the times of day', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ============================================
  // Render
  // ============================================

  return (
    <>
      {/* fitViewport with the buttons in the Modal's own footer: the period
          list is taller than most windows, and with the buttons at its end
          inside one scrolling body nothing said the dialog scrolled, so the
          editor looked like it had no save button. */}
      <Modal
        open
        onClose={handleClose}
        title="Time of Day"
        icon={Clock}
        size="lg"
        closeDisabled={isSaving}
        fitViewport
        footer={
          <>
            <Button onClick={onClose} disabled={isSaving} variant="secondary">
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={isSaving || periods.length === 0}>
              {isSaving ? 'Saving...' : 'Save Periods'}
            </Button>
          </>
        }
      >
        {/* Outside the scrolling list, so it stays in sight. */}
        <div className="shrink-0 pb-6">
          <Hint>Define the time-of-day periods and their visual effects.</Hint>
        </div>
        {/* The line above the buttons shows while the list scrolls (the fade says the same on the list's foot); the box keeps its height either way. */}
        <div className={cn('flex min-h-0 flex-1 flex-col border-b pb-4', more === 'none' ? 'border-transparent' : 'border-(--row-rule)')}>
          {/* The room round the list (-m-1 p-1) is for the focus rings, which the scrolling box would cut. */}
          <div ref={bodyRef} className={cn('flex-1 min-h-0 overflow-y-auto -m-1 p-1', scrollFade(more, { axis: 'y' }))}>
            <BlockStack>
              {/* Period Editors */}
              {periods.map((period, index) => (
                <PeriodEditor
                  key={index}
                  period={period}
                  index={index}
                  canDelete={periods.length > 1}
                  onChange={handlePeriodChange}
                  onDelete={handleDeletePeriod}
                />
              ))}

              {/* Add Period, and 24 px under it, at the very end, Restore Defaults, which replaces the list */}
              {periods.length < 20 && (
                <Button variant="secondary" icon={Plus} onClick={handleAddPeriod} className="w-full">
                  Add Period
                </Button>
              )}
              <Button variant="soft-ghost" icon={RotateCcw} onClick={handleRestoreDefaults} className="w-full">
                Restore Defaults
              </Button>
            </BlockStack>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={confirmRestore}
        title="Restore the default periods?"
        message="This replaces your own periods with the four default ones. Nothing is saved until you press Save Periods."
        confirmLabel="Restore Defaults"
        onConfirm={restoreDefaults}
        onCancel={() => setConfirmRestore(false)}
      />

      <Toast message={toast.message} type={toast.type} show={toast.show} onClose={hideToast} />
    </>
  );
}
