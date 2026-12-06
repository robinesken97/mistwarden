// Added for Mistwarden on 2026-12-05.
/**
 * Folders for scenes and personal notes. A folder is a path of names joined
 * by "/" ("Act I/Arc C"), stored on each scene or note; a folder holds no row
 * of its own. Each name is trimmed and empty ones dropped, so "Act I / /Arc C/"
 * is "Act I/Arc C", and nothing left is the top level (null).
 */

import { z } from 'zod';

export const FOLDER_LIMITS = {
  /** The whole path, separators included. */
  maxPathLength: 200,
  /** Folders inside folders: "A/B/C/D" is four deep. */
  maxDepth: 4,
  /** The folders one order lists. */
  maxFolders: 500,
} as const;

export const FOLDER_PATH_TOO_LONG_MESSAGE = `A folder path can be at most ${FOLDER_LIMITS.maxPathLength} characters`;
export const FOLDER_TOO_DEEP_MESSAGE = `Folders go at most ${FOLDER_LIMITS.maxDepth} deep`;

/** A folder path as sent, as stored: null for the top level. */
export const FolderPathSchema = z
  .string('folder must be a string or null')
  .max(FOLDER_LIMITS.maxPathLength * 2, FOLDER_PATH_TOO_LONG_MESSAGE)
  .nullable()
  .transform((value) => {
    const path = (value ?? '').split('/').map((part) => part.trim()).filter(Boolean).join('/');
    return path || null;
  })
  .refine((path) => path === null || path.length <= FOLDER_LIMITS.maxPathLength, FOLDER_PATH_TOO_LONG_MESSAGE)
  .refine((path) => path === null || path.split('/').length <= FOLDER_LIMITS.maxDepth, FOLDER_TOO_DEEP_MESSAGE);

/** A place in a folder, 0 first; one past the end is the end. */
export const FolderPositionSchema = z.number('position must be a whole number').int('position must be a whole number').min(0, 'position must be 0 or more').max(100_000);

/** Where to put a scene or note: its folder, its place there, or both. */
export const FolderPlaceSchema = z.object({
  folder: FolderPathSchema.optional(),
  position: FolderPositionSchema.optional(),
});

/** The order of a list's folders, as the Scenes or Notes panel sends it. */
export const FolderOrderSchema = z
  .object({
    folders: z
      .array(FolderPathSchema.refine((path) => path !== null, 'A folder path cannot be empty'))
      .max(FOLDER_LIMITS.maxFolders, `At most ${FOLDER_LIMITS.maxFolders} folders`),
  })
  .strict();
