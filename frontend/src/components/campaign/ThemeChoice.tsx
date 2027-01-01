// Added for Mistwarden on 2026-12-27.
/**
 * The account's colour theme, chosen at the table: the same preference as the profile's Color theme, applied at once and
 * saved to the account. Own colours are made in the profile; stored ones are offered here and never cleared.
 */

import { useContext, useRef, useState } from 'react';
import { AuthContext } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { api } from '@/services/api';
import { currentThemeId, PRESET_THEMES } from '@/themes';
import { apiErrorMessage } from '@/utils/errors';
import { BlockRows } from '@/components/ui/Block';
import { CardSelect } from './map/cardParts';

export default function ThemeChoice() {
  const auth = useContext(AuthContext);
  const { appearance, applyUserPreferences } = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const saves = useRef(0);
  const user = auth?.user;
  if (!user) return null;

  const stored = user.preferences ?? {};
  const themeId = currentThemeId(chosen ?? stored.themeId ?? appearance?.themeId ?? PRESET_THEMES[0].id);

  const choose = async (next: string) => {
    const save = ++saves.current;
    setChosen(next);
    setError('');
    applyUserPreferences({ ...stored, themeId: next });
    try {
      await api.updateUserPreferences(user.id, { themeId: next });
      // An older save's answer would put an older theme back.
      if (save === saves.current) await auth.refreshUser();
    } catch (err) {
      if (save !== saves.current) return;
      setError(apiErrorMessage(err) || 'Could not save the theme.');
      setChosen(null);
      applyUserPreferences(user.preferences ?? null);
      // An earlier choice may have been saved: the account says which theme stands.
      void auth.refreshUser();
    }
  };

  return (
    <BlockRows>
      <CardSelect
        label="Color theme"
        hint={error ? <span role="alert" className="text-danger-ink">{error}</span> : 'On all your devices.'}
        value={themeId}
        onChange={(next) => { void choose(next); }}
      >
        {PRESET_THEMES.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
        {(stored.customThemeColors || themeId === 'custom') && <option value="custom">Own colors</option>}
      </CardSelect>
    </BlockRows>
  );
}
