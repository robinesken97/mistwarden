// The saved rolls of one campaign: read, add, change, remove. Used by the old manager window and the log's foot.
import { useCallback, useState } from 'react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import type { DiceMacro } from '@/types';

export interface DiceMacroFields {
  name: string;
  expression: string;
  characterName: string;
  purpose: string;
}

export function useDiceMacros(campaignId: string | undefined, onChange?: (macros: DiceMacro[]) => void) {
  const [macros, setMacros] = useState<DiceMacro[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const publish = useCallback(
    (next: DiceMacro[]) => {
      setMacros(next);
      onChange?.(next);
    },
    [onChange]
  );

  const load = useCallback(async () => {
    if (!campaignId) return;
    setLoading(true);
    setError(null);
    try {
      const { macros: fetched } = await api.listDiceMacros(campaignId);
      publish(fetched);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not load your macros.');
    } finally {
      setLoading(false);
    }
  }, [campaignId, publish]);

  /** True when it was saved, so the form may clear. */
  const add = async (fields: DiceMacroFields): Promise<boolean> => {
    if (!campaignId) return false;
    setSaving(true);
    setError(null);
    try {
      const characterName = fields.characterName.trim();
      const purpose = fields.purpose.trim();
      const { macro } = await api.createDiceMacro(campaignId, {
        name: fields.name.trim(),
        expression: fields.expression.trim(),
        ...(characterName ? { characterName } : {}),
        ...(purpose ? { purpose } : {}),
      });
      publish([...macros, macro]);
      return true;
    } catch (err) {
      // The server's wording explains itself — "Too many dice. Maximum 100 per
      // expression." — so it is shown rather than replaced with something vague.
      setError(apiErrorMessage(err) ?? 'Could not save that macro.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const update = async (id: string, fields: DiceMacroFields): Promise<boolean> => {
    if (!campaignId) return false;
    setSaving(true);
    setError(null);
    try {
      // An empty character or purpose is sent as it is, which clears it.
      const { macro } = await api.updateDiceMacro(campaignId, id, {
        name: fields.name.trim(),
        expression: fields.expression.trim(),
        characterName: fields.characterName.trim(),
        purpose: fields.purpose.trim(),
      });
      // Replaced in place: the order is the order of the buttons, and an edit
      // must not move one.
      publish(macros.map((m) => (m.id === macro.id ? macro : m)));
      return true;
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not save that change.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const remove = async (doomed: DiceMacro) => {
    if (!campaignId) return;
    setDeletingId(doomed.id);
    setError(null);
    try {
      await api.deleteDiceMacro(campaignId, doomed.id);
      publish(macros.filter((m) => m.id !== doomed.id));
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not delete that macro.');
    } finally {
      setDeletingId(null);
    }
  };

  return { macros, loading, error, setError, saving, deletingId, load, add, update, remove };
}
