// Added for Mistwarden on 2026-12-26.
// What an administrator brings beside the books (backend routes/admin.ts, routes/adminLibraryTables.ts).

/** The instance's encounter table: its numbers are the administrator's, only when it was stored is shown. */
export interface StoredEncounterTable { table: object | null; updatedAt: string | null }

/** The answer to a book's roll tables, a dry run's too. */
export interface LibraryTablesReport {
  source: string;
  dryRun: boolean;
  counts: { imported: number; updated: number; unchanged: number; deleted: number };
  /** Library tables the rows name that the server does not have. */
  missing: Array<{ source: string; key: string }>;
  warnings: string[];
}

/** One rule of a feature, as the administrator's list has it. */
export interface AdminFeatureMapping { kind: string; owner: string; name: string; source: string | null; mapping: object; updatedAt: string }
/** One as it is sent: `mapping` null deletes it. */
export interface FeatureMappingInput { kind?: unknown; owner?: unknown; name?: unknown; source?: unknown; mapping?: unknown }
