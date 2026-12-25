// Added for Mistwarden on 2026-12-25: the Appearance tab of the Admin page, out of pages/AdminPage.
/** The theme and font the login page and new accounts get. */

import { useState, useEffect } from 'react';
import { Palette, RotateCcw } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { useTheme } from '@/contexts/ThemeContext';
import { adminService } from '@/services/admin.service';
import type { AdminSystemSettings } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { PRESET_THEMES, FONT_OPTIONS, applyThemeColors, applyFont, currentThemeId } from '@/themes';
import ThemePicker from '@/components/appearance/ThemePicker';
import Button from '@/components/ui/Button';
import { RowGroup } from '@/components/ui/Row';
import SettingsLoadFailed from './SettingsLoadFailed';
import { LoadingRows } from './adminShared';

interface AppearanceColors {
  primary: string;
  accent: string;
  background: string;
  text: string;
}

interface AppearanceTabProps {
  active: boolean;
  settings: AdminSystemSettings | null;
  settingsLoading: boolean;
  settingsLoadError: string;
  onRetry: () => void;
}

export default function AppearanceTab({ active, settings, settingsLoading, settingsLoadError, onRetry }: AppearanceTabProps) {
  const { showToast } = useToast();
  const { refreshAppearance } = useTheme();
  const [appearanceForm, setAppearanceForm] = useState<{
    themeId: string;
    fontId: string;
    customColors: AppearanceColors;
  }>({
    themeId: 'mistwarden',
    fontId: 'mistwarden',
    customColors: {
      primary: '#4A5D4E',
      accent: '#D4A574',
      background: '#FFF9E6',
      text: '#1F2937',
    },
  });
  const [appearanceSaving, setAppearanceSaving] = useState(false);
  const [appearanceError, setAppearanceError] = useState('');

  useEffect(() => {
    if (!settings) return;
    setAppearanceForm({
      // A retired theme's id (an older server's answer) is the theme that took its place.
      themeId: currentThemeId(settings.themeId || 'mistwarden'),
      fontId: settings.fontId || 'mistwarden',
      customColors: (settings.customThemeColors as AppearanceColors | null) || {
        primary: '#4A5D4E',
        accent: '#D4A574',
        background: '#FFF9E6',
        text: '#1F2937',
      },
    });
  }, [settings]);

  const save = async () => {
    setAppearanceSaving(true);
    setAppearanceError('');
    try {
      const updateData: Record<string, unknown> = {
        themeId: appearanceForm.themeId,
        fontId: appearanceForm.fontId,
      };
      if (appearanceForm.themeId === 'custom') {
        updateData.customThemeColors = appearanceForm.customColors;
      }
      await adminService.updateSettings(updateData);
      await refreshAppearance();
      showToast('Appearance saved!', 'success');
    } catch (err: unknown) {
      setAppearanceError(apiErrorMessage(err) || 'Failed to save appearance.');
    } finally {
      setAppearanceSaving(false);
    }
  };

  const reset = () => {
    const defaultTheme = PRESET_THEMES[0];
    setAppearanceForm((f) => ({ ...f, themeId: 'mistwarden', fontId: 'mistwarden' }));
    applyThemeColors(defaultTheme.colors);
    applyFont(FONT_OPTIONS[0]);
  };

  if (!active) return null;

  return (
    <RowGroup
      title="Default theme and branding"
      icon={Palette}
      headAs="h2"
      note="The default theme shows on the sign-in page and is applied to new users. Each user can pick their own theme in their profile. Logo, favicon, and mascot remain instance-wide."
    >
      {settingsLoading && !settings ? (
        <LoadingRows label="Loading settings" />
      ) : !settings ? (
        <SettingsLoadFailed message={settingsLoadError} onRetry={onRetry} />
      ) : (
        <>
          <ThemePicker
            themeId={appearanceForm.themeId}
            fontId={appearanceForm.fontId}
            customColors={appearanceForm.customColors}
            onChange={(next) => setAppearanceForm((f) => ({ ...f, themeId: next.themeId, fontId: next.fontId, customColors: next.customColors }))}
          />
          {appearanceError && <p role="alert" className="mt-3 text-sm text-danger-ink">{appearanceError}</p>}
          <div className="mt-4 flex flex-col gap-2 md:ml-auto md:max-w-md">
            <Button variant="primary" className="h-11" onClick={() => void save()} loading={appearanceSaving} disabled={appearanceSaving}>Save default theme</Button>
            <Button variant="soft" className="h-11" icon={RotateCcw} onClick={reset}>Reset to default</Button>
          </div>
        </>
      )}
    </RowGroup>
  );
}
