// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
/**
 * Import Character Modal
 *
 * Allows users to import characters from JSON files
 * with validation, preview, and name conflict handling.
 */

import DropZone from '@/components/ui/DropZone';
import { useState, useCallback } from 'react';
import { Upload, AlertCircle, Dices } from 'lucide-react';
import { readJSONFile, validateImportedCharacter } from '@/utils/character-export';
import GameSystemBadge from '@/components/common/GameSystemBadge';
import type { GameSystem } from '@/types';
import { Block, Button, Modal } from '@/components/ui';
import { ModalLead } from '@/components/ui/Modal';
import { BlockStack } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { Row, RowGroup } from '@/components/ui/Row';
import { ListScroll, RingSymbol } from '@/components/common/ChangeList';
import { apiErrorMessage, errorMessage } from '@/utils/errors';
import type { CharacterData } from '@/types';
import { useUnsaved } from '@/components/common/useUnsaved';

interface ImportCharacterModalProps {
  onClose: () => void;
  onImport: (data: {
    name: string;
    gameSystem: string | null;
    data: CharacterData;
    description?: string;
  }) => Promise<void>;
  existingCharacterNames: string[];
  /**
   * What the JSON is being imported as.
   *
   * The file format is identical either way — a character export *is* a sheet
   * plus a game system, which is exactly what a template holds. This only
   * changes the wording and, for templates, offers a description field. It
   * means a sheet exported from one instance can be published as a template on
   * another.
   */
  mode?: 'character' | 'template';
}

export default function ImportCharacterModal({
  onClose,
  onImport,
  existingCharacterNames,
  mode = 'character',
}: ImportCharacterModalProps) {
  const isTemplate = mode === 'template';
  const noun = isTemplate ? 'Template' : 'Character';

  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    name: string;
    gameSystem: GameSystem | null;
    data: CharacterData;
  } | null>(null);
  const [nameConflict, setNameConflict] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [importName, setImportName] = useState('');
  const [importDescription, setImportDescription] = useState('');

  // Handle file selection
  const handleFileSelect = async (selectedFile: File) => {
    setFile(selectedFile);
    setError(null);
    setPreviewData(null);
    setNameConflict(false);
    setNotice(null);

    try {
      setIsLoading(true);
      const jsonData = await readJSONFile(selectedFile);
      const validation = validateImportedCharacter(jsonData);

      if (!validation.valid) {
        setError(validation.error || 'Invalid character data');
        return;
      }

      if (validation.character) {
        setPreviewData(validation.character);
        setNotice(validation.notice ?? null);

        // Check for name conflict
        const characterName = validation.character.name;
        if (existingCharacterNames.includes(characterName)) {
          setNameConflict(true);
          setImportName(`${characterName} (Imported)`);
        } else {
          setImportName(characterName);
        }
      }
    } catch (err: unknown) {
      setError(errorMessage(err) || 'Failed to read file.');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle file input change
  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      handleFileSelect(selectedFile);
    }
  };

  // Handle drag and drop
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  // Not memoized: it reads the names in use as they are at the drop.
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) {
      handleFileSelect(droppedFile);
    }
  };

  // Handle import
  const offeredName = previewData && (nameConflict ? `${previewData.name} (Imported)` : previewData.name);
  const unsaved = useUnsaved(previewData !== null && (importName !== offeredName || importDescription !== ''), onClose, { busy: isLoading });

  const handleImport = async () => {
    if (!previewData) return;

    try {
      setIsLoading(true);
      setError(null);

      await onImport({
        name: importName,
        gameSystem: previewData.gameSystem,
        data: previewData.data,
        ...(isTemplate && importDescription.trim()
          ? { description: importDescription.trim() }
          : {}),
      });

      onClose();
    } catch (err: unknown) {
      setError(
        apiErrorMessage(err) ||
          errorMessage(err) ||
          `Failed to import ${noun.toLowerCase()}`
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal mid
      open
      onClose={unsaved.close}
      title={isTemplate ? 'Import template' : 'Import character'}
      icon={Upload}
      size="md"
      closeDisabled={isLoading}
      fitContent
      phoneSheet
      footer={previewData && (
        <>
          <Button onClick={unsaved.close} disabled={isLoading} variant="secondary">
            Cancel
          </Button>
          <Button
            onClick={handleImport}
            disabled={isLoading || !importName.trim()}
            className="flex items-center gap-2"
          >
            {isLoading ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current"></div>
                Importing.
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                {isTemplate ? 'Publish as template' : 'Import character'}
              </>
            )}
          </Button>
        </>
      )}
    >
      {unsaved.dialog}
      <ListScroll>
        {isTemplate && !previewData && (
          <ModalLead>
            Any character JSON works here, including one exported from another Mistwarden
            server. Publishing it as a template makes it available for everyone here to
            copy. The original character is not affected.
          </ModalLead>
        )}
        {/* File Upload Area */}
        {!previewData && (
          <div>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleFileInputChange}
              className="hidden"
              id="character-file-input"
            />
            <DropZone
              aria-label="Choose a character JSON file"
              dragging={isDragging}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => document.getElementById('character-file-input')?.click()}
              note="A JSON file up to 5 MB."
            />
          </div>
        )}

        {/* Loading State */}
        {isLoading && !previewData && (
          <div className="text-center py-8">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-moss-green mb-4"></div>
            <p className="text-ink">Reading the file.</p>
          </div>
        )}

        {/* Error Display */}
        {error && (
          <div className="bg-spirit-red/10 border border-spirit-red/30 rounded-lg p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-danger-ink shrink-0 mt-0.5" />
            <div>
              <p className="text-sm text-ink">{error}</p>
            </div>
          </div>
        )}

        {/* Preview */}
        {previewData && (
          // A flex column: in a block the lead's 24 and the group head's own margin collapse to 24 instead of 28.
          <div className="flex flex-col">
            <ModalLead>{isTemplate ? 'Loaded. Check the details, then publish.' : 'Loaded. Check the details, then import.'}</ModalLead>

            {(nameConflict || notice) && <div className="space-y-4">
            {/* Name conflict */}
            {nameConflict && (
              <div className="bg-sunset-orange/10 border border-sunset-orange/30 rounded-lg p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-accent-ink shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm text-ink">
                      {isTemplate
                        ? `A template named "${previewData.name}" already exists. This one will be named "${importName}" — edit it below if you'd rather use something else.`
                        : `A character named "${previewData.name}" already exists. The imported character will be renamed to "${importName}".`}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* How the file was read, where that needs saying */}
            {notice && (
              <div role="note" className="bg-sunset-orange/10 border border-sunset-orange/30 rounded-lg p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-accent-ink shrink-0 mt-0.5" />
                <p className="text-sm text-ink">{notice}</p>
              </div>
            )}

            </div>}

            {/* Character preview */}
            <RowGroup title={isTemplate ? 'Template preview' : 'Character preview'}>
              <BlockStack>
                {/* Name */}
                <Block>
                  <FieldLabel htmlFor="import-name">{isTemplate ? 'Template name' : 'Character name'}</FieldLabel>
                  <input
                    id="import-name"
                    type="text"
                    value={importName}
                    onChange={(e) => setImportName(e.target.value)}
                    maxLength={200}
                    className="w-full px-3 py-2 rounded-lg border border-moss-green/30 bg-paper text-ink
                             focus:outline-hidden focus:ring-2 focus:ring-moss-green/50"
                  />
                </Block>

                {/* Description — templates only; characters have no such field */}
                {isTemplate && (
                  <Block>
                    <FieldLabel htmlFor="import-description">Description <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
                    <textarea
                      id="import-description"
                      value={importDescription}
                      onChange={(e) => setImportDescription(e.target.value)}
                      rows={2}
                      maxLength={2000}
                      placeholder="What this template is for, and who it suits."
                      className="w-full px-3 py-2 rounded-lg border border-moss-green/30 bg-paper text-ink
                               focus:outline-hidden focus:ring-2 focus:ring-moss-green/50 resize-none"
                    />
                  </Block>
                )}
              </BlockStack>

              {/* Game System */}
              <Row
                lead={<RingSymbol><Dices /></RingSymbol>}
                title="Game system"
                trailing={previewData.gameSystem ? <GameSystemBadge gameSystem={previewData.gameSystem} size="lg" /> : undefined}
                line={previewData.gameSystem ? undefined : 'Flexible (No specific system)'}
              />
            </RowGroup>

          </div>
        )}

        {/* File Info */}
        {file && !previewData && !error && !isLoading && (
          <div className="mt-4 text-sm text-ink">
            Selected file: <span className="font-medium text-ink">{file.name}</span>
          </div>
        )}
      </ListScroll>
    </Modal>
  );
}
