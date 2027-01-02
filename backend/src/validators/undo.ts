// Added for Mistwarden on 2027-01-02.
/** One press of the table's Undo, or with `again` of its Redo (services/tableUndo.ts). */

import { z } from 'zod';

export const UndoTakeSchema = z.object({ id: z.uuid(), again: z.boolean().optional() }).strict();
