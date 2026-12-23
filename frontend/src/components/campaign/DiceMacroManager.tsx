/**
 * Add, rename, correct and delete your saved dice rolls, and give each one a
 * character and a purpose of its own.
 *
 * The macros themselves are one-click buttons in the dice panel; this is where
 * the list is managed, so the panel keeps a single row of buttons and nothing
 * else. Opening it pre-fills the expression box with whatever is currently typed
 * in the dice panel, so "I have typed this three times now" becomes a macro
 * without retyping it.
 *
 * Expressions are checked by the server against the code that actually rolls
 * them, and its message is what gets shown — the client cannot tell a good
 * expression from a bad one on its own, and pretending otherwise here would let
 * someone save a button that fails every time they press it.
 */

import { useEffect, useState, type KeyboardEvent } from 'react';
import { Dices, Plus, Pencil, Trash2, Loader2, Check, X } from 'lucide-react';
import { Button, Modal, Input, IconButton } from '@/components/ui';
import { ModalLead } from '@/components/ui/Modal';
import { Row } from '@/components/ui/Row';
import { BlockHeader } from '@/components/ui/Block';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { useDiceMacros } from '@/hooks/useDiceMacros';
import { savedRollDetail } from '@/utils/savedRolls';
import { dieForExpression } from '@/utils/rollFormula';
import { DieIcon } from '@/components/ui/DieButton';
import { MAX_MACRO_CHARACTER_NAME_LENGTH, MAX_MACRO_PURPOSE_LENGTH } from '@/constants/diceLimits';
import { cn } from '@/utils/cn';
import type { DiceMacro } from '@/types';

interface DiceMacroManagerProps {
  isOpen: boolean;
  onClose: () => void;
  campaignId: string;
  /** Whatever is currently in the dice panel's expression box. */
  initialExpression?: string;
  /** Tell the panel the list changed, so its buttons refresh. */
  onMacrosChanged: (macros: DiceMacro[]) => void;
}

export default function DiceMacroManager({
  isOpen,
  onClose,
  campaignId,
  initialExpression = '',
  onMacrosChanged,
}: DiceMacroManagerProps) {
  const { macros, loading, error, setError, saving, deletingId, load, add, update, remove } = useDiceMacros(campaignId, onMacrosChanged);

  const [newName, setNewName] = useState('');
  const [newExpression, setNewExpression] = useState('');
  const [newCharacter, setNewCharacter] = useState('');
  const [newPurpose, setNewPurpose] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editExpression, setEditExpression] = useState('');
  const [editCharacter, setEditCharacter] = useState('');
  const [editPurpose, setEditPurpose] = useState('');

  const [macroToDelete, setMacroToDelete] = useState<DiceMacro | null>(null);

  // Reload each time it opens: another tab may have changed the list, and the
  // panel behind is about to render whatever this returns.
  useEffect(() => {
    if (!isOpen) return;
    void load();
    setNewName('');
    setNewExpression(initialExpression.trim());
    setNewCharacter('');
    setNewPurpose('');
    setEditingId(null);
    setError(null);
  }, [isOpen, load, initialExpression, setError]);

  const handleAdd = async () => {
    if (!(await add({ name: newName, expression: newExpression, characterName: newCharacter, purpose: newPurpose }))) return;
    setNewName('');
    setNewExpression('');
    setNewCharacter('');
    setNewPurpose('');
  };

  const startEditing = (macro: DiceMacro) => {
    setEditingId(macro.id);
    setEditName(macro.name);
    setEditExpression(macro.expression);
    setEditCharacter(macro.characterName ?? '');
    setEditPurpose(macro.purpose ?? '');
    setError(null);
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    if (await update(editingId, { name: editName, expression: editExpression, characterName: editCharacter, purpose: editPurpose })) setEditingId(null);
  };

  const handleDelete = async () => {
    if (!macroToDelete) return;
    const doomed = macroToDelete;
    setMacroToDelete(null);
    await remove(doomed);
  };

  const canAdd = newName.trim().length > 0 && newExpression.trim().length > 0 && !saving;

  const addOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && canAdd && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleAdd();
    }
  };

  // One width for the whole list: the longest value, in monospace characters.
  const valueCh = macros.reduce((n, m) => Math.max(n, m.expression.length), 0);

  return (
    <>
      <Modal open={isOpen} onClose={onClose} title="Saved rolls" icon={Dices} size="md">
        <div className="flex flex-col">
          <ModalLead>
            Rolls you save here become buttons in the dice panel. They are yours alone
            and stay with this campaign. A roll with a character of its own is made as
            that character while the panel's Character box is empty, and a roll goes out
            with its purpose, or its name when it has none.
          </ModalLead>

          {error && (
            <p className="mb-3 text-sm leading-5 text-danger-ink" role="alert">
              {error}
            </p>
          )}

          {/* Existing macros: the app's rows, ruled, the expression and the two icon buttons at the end. */}
          {loading ? (
            <div className="mb-3 flex items-center gap-2 text-sm leading-5 text-ink-secondary">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading your macros…
            </div>
          ) : macros.length === 0 ? (
            <p className="mb-3 text-sm leading-5 text-ink-muted">
              Nothing saved yet. Add a roll below and it will appear in the dice panel.
            </p>
          ) : (
            // Edit, Delete, Save and Cancel are a 16 px icon each: 44 by 44 on a touch screen.
            <ul className="row-list">
              {macros.map((macro) => (editingId === macro.id ? (
                <li key={macro.id} className="row row-stack">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      aria-label={`Name for ${macro.name}`}
                      className="min-w-0"
                    />
                    <Input
                      value={editExpression}
                      onChange={(e) => setEditExpression(e.target.value)}
                      aria-label={`Expression for ${macro.name}`}
                      className="min-w-0 font-mono"
                    />
                    <Input
                      value={editCharacter}
                      onChange={(e) => setEditCharacter(e.target.value)}
                      placeholder="Character (optional)"
                      aria-label={`Character for ${macro.name}`}
                      maxLength={MAX_MACRO_CHARACTER_NAME_LENGTH}
                      className="min-w-0"
                    />
                    <Input
                      value={editPurpose}
                      onChange={(e) => setEditPurpose(e.target.value)}
                      placeholder="Purpose (optional)"
                      aria-label={`Purpose for ${macro.name}`}
                      maxLength={MAX_MACRO_PURPOSE_LENGTH}
                      className="min-w-0"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-u8">
                    <IconButton
                      ghost
                      icon={saving ? Loader2 : Check}
                      label={`Save changes to ${macro.name}`}
                      onClick={handleSaveEdit}
                      disabled={saving}
                      className={saving ? 'text-success-ink [&>svg]:animate-spin' : 'text-success-ink'}
                    />
                    <IconButton ghost icon={X} label="Cancel editing" onClick={() => setEditingId(null)} />
                  </div>
                </li>
              ) : (
                <Row
                  key={macro.id}
                  as="li"
                  // The die the formula is rolled with (the roll entries' die); a flat number has none, so a plain plus stands in the slot and the row is as tall as the others.
                  lead={(() => { const face = dieForExpression(macro.expression); return face ? <DieIcon face={face} size={40} /> : <Plus className="size-6 text-accent-ink" strokeWidth={1.6} aria-hidden="true" />; })()}
                  title={macro.name}
                  line={savedRollDetail(macro) || undefined}
                  trailing={(
                    <>
                      {/* One column of values, each centred on its own line (rules §2); the capitals are the text's box, so it centres on the row like the die. */}
                      <span className="shrink-0 text-center font-mono text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]" style={{ width: `${valueCh}ch` }}>{macro.expression}</span>
                      <IconButton ghost size="hit" className="-my-px" icon={Pencil} label={`Edit ${macro.name}`} onClick={() => startEditing(macro)} />
                      <IconButton
                        ghost
                        size="hit"
                        tone="danger"
                        icon={deletingId === macro.id ? Loader2 : Trash2}
                        label={`Delete ${macro.name}`}
                        onClick={() => setMacroToDelete(macro)}
                        disabled={deletingId === macro.id}
                        className={cn('-my-px text-danger-ink', deletingId === macro.id && '[&>svg]:animate-spin')}
                      />
                    </>
                  )}
                />
              )))}
            </ul>
          )}

          {/* Add a new one: a group of its own under its head. */}
          <div className="row-group">
            <BlockHeader as="div" tone="sub">Add a roll</BlockHeader>
            <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name, e.g. Random weather"
                aria-label="Macro name"
                className="min-w-0"
                onKeyDown={addOnEnter}
              />
              <Input
                value={newExpression}
                onChange={(e) => setNewExpression(e.target.value)}
                placeholder="e.g. 4d6kh3"
                aria-label="Macro expression"
                className="min-w-0 font-mono"
                onKeyDown={addOnEnter}
              />
              <Input
                value={newCharacter}
                onChange={(e) => setNewCharacter(e.target.value)}
                placeholder="Character (optional)"
                aria-label="Macro character"
                maxLength={MAX_MACRO_CHARACTER_NAME_LENGTH}
                className="min-w-0"
                onKeyDown={addOnEnter}
              />
              <Input
                value={newPurpose}
                onChange={(e) => setNewPurpose(e.target.value)}
                placeholder="Purpose (optional)"
                aria-label="Macro purpose"
                maxLength={MAX_MACRO_PURPOSE_LENGTH}
                className="min-w-0"
                onKeyDown={addOnEnter}
              />
            </div>
            {/* A narrow dialog's button fills the bar (rules §4). */}
            <div className="flex">
              <Button
                type="button"
                variant="soft-accent"
                onClick={handleAdd}
                disabled={!canAdd}
                loading={saving}
                icon={Plus}
                className="w-full"
              >
                Add
              </Button>
            </div>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={!!macroToDelete}
        title="Delete saved roll"
        message={`Delete "${macroToDelete?.name ?? 'this roll'}"? Its button disappears from the dice panel. Nothing you have already rolled is affected.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setMacroToDelete(null)}
      />
    </>
  );
}
