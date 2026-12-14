// Added for Mistwarden on 2026-12-13: a player's AI writing help (routes/campaignAi.ts).

export interface AiHelpStatus {
  /** The server has an AI configured. */
  serverEnabled: boolean;
  /** The DM turned it on for players (always true for the DM). */
  allowed: boolean;
  limit: number;
  used: number;
  left: number;
}

export interface BackstoryRequest {
  name: string;
  species: string;
  className: string;
  background: string;
  alignment: string;
  keywords: string;
  length: 'short' | 'medium' | 'long';
}

export interface AiDraftResult { text: string; left: number; limit: number }

export interface AiDraftSummary {
  id: string;
  kind: 'backstory' | 'session-summary';
  label: string | null;
  text: string;
  createdAt: string;
  user: { id: string; displayName: string };
}
