/**
 * Every route the server answers has a test that sends a request to it, or is
 * listed as not having one yet.
 *
 * The route list is read from the app itself, as createApp (src/app.ts)
 * builds it for the server and the test app alike, so a new route fails this
 * file until someone writes its test and adds it to TESTED, or knowingly adds
 * it to UNTESTED. UNTESTED is a list to shrink: those routes are where a
 * broken permission check would go unnoticed. A test file that sends a
 * request to one of them fails this file too, until the route moves to
 * TESTED, so the list cannot go on claiming a route nobody tests.
 *
 * TESTED names one test file per route that sends a request to it. One is
 * enough to find the tests; it is not a claim that every case is covered.
 */

import fs from 'fs';
import path from 'path';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { mountedRoutes, routeKey } from '../../__tests__/helpers/routeInventory';

const SRC = path.resolve(__dirname, '../..');

/** Route, and a test file under backend/src that sends a request to it. */
const TESTED: Record<string, string> = {
  'GET /health': 'routes/__tests__/auth.e2e.test.ts',
  'GET /api/config': 'routes/__tests__/uploadLimitsConfig.e2e.test.ts',
  'GET /api/sheet-form': 'routes/__tests__/sheetForm.e2e.test.ts',
  'PUT /api/sheet-form': 'routes/__tests__/sheetForm.e2e.test.ts',
  'DELETE /api/sheet-form': 'routes/__tests__/sheetForm.e2e.test.ts',
  'POST /api/auth/register': 'routes/__tests__/registrationApproval.e2e.test.ts',
  'GET /api/auth/registration-status': 'routes/__tests__/registrationStatus.e2e.test.ts',
  'POST /api/auth/login': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'POST /api/auth/logout': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'GET /api/auth/me': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'POST /api/auth/forgot-password': 'routes/__tests__/authMalformedInput.e2e.test.ts',
  'POST /api/auth/reset-password': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'POST /api/auth/change-password': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'DELETE /api/auth/account': 'routes/__tests__/accessRevocation.e2e.test.ts',
  'POST /api/auth/mfa/setup': 'routes/__tests__/mfaEnrolment.e2e.test.ts',
  'POST /api/auth/mfa/verify': 'routes/__tests__/mfaEnrolment.e2e.test.ts',
  'POST /api/auth/mfa/verify-login': 'routes/__tests__/mfaCodeReplay.e2e.test.ts',
  'POST /api/auth/mfa/disable': 'routes/__tests__/mfaCodeReplay.e2e.test.ts',
  'POST /api/auth/mfa/backup-codes': 'routes/__tests__/signInLimiter.e2e.test.ts',
  'GET /api/auth/ping': 'routes/__tests__/auth.e2e.test.ts',
  'GET /api/auth/appearance': 'routes/__tests__/passwordChangeGate.e2e.test.ts',
  'GET /api/admin/settings': 'routes/__tests__/adminBranding.e2e.test.ts',
  'PUT /api/admin/settings': 'routes/__tests__/adminBranding.e2e.test.ts',
  'GET /api/admin/config': 'routes/__tests__/uploadLimitsConfig.e2e.test.ts',
  'POST /api/admin/backups': 'routes/__tests__/backupRestore.e2e.test.ts',
  'GET /api/admin/backups': 'routes/__tests__/backupRestore.e2e.test.ts',
  'POST /api/admin/backups/restore': 'routes/__tests__/backupRestore.e2e.test.ts',
  'GET /api/campaigns/:campaignId': 'routes/__tests__/campaignMapMeta.e2e.test.ts',
  'GET /api/campaigns/:campaignId/characters': 'routes/__tests__/characterCampaignAssignment.e2e.test.ts',
  'GET /api/campaigns/:campaignId/characters/overview': 'routes/__tests__/gmCharacterOverview.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/characters/:characterId/level-up-approval': 'routes/__tests__/gmCharacterOverview.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/characters/:characterId/stand-in': 'routes/__tests__/standIn.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/characters/:characterId/stand-in': 'routes/__tests__/standIn.e2e.test.ts',
  'POST /api/characters/:id/foretold/spend': 'routes/__tests__/foretoldRolls.e2e.test.ts',
  'PUT /api/campaigns/:campaignId': 'routes/__tests__/atmosphereTrackWrite.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/vibe': 'routes/__tests__/atmosphereTrackWrite.e2e.test.ts',
  'POST /api/campaigns/:campaignId/xp/preview': 'routes/__tests__/campaignXp.e2e.test.ts',
  'POST /api/campaigns/:campaignId/xp/award': 'routes/__tests__/campaignXp.e2e.test.ts',
  'GET /api/campaigns/:campaignId/library-tables': 'routes/__tests__/libraryTables.e2e.test.ts',
  'GET /api/campaigns/:campaignId/library-tables/:source/:key': 'routes/__tests__/libraryTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/library-tables/:source/:key/roll': 'routes/__tests__/libraryTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/library-tables/:source/:key/copy': 'routes/__tests__/libraryTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/loot/give': 'routes/__tests__/libraryTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/loot/hoard': 'websocket/__tests__/dmHelpers.integration.test.ts',
  'PUT /api/admin/library-tables': 'routes/__tests__/libraryTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/downtime/preview': 'websocket/__tests__/campaignDowntime.integration.test.ts',
  'POST /api/campaigns/:campaignId/downtime/apply': 'websocket/__tests__/campaignDowntime.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel': 'websocket/__tests__/travelMap.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel/undo': 'websocket/__tests__/travelMap.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel/scene': 'websocket/__tests__/travelMap.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel/night': 'websocket/__tests__/beforeFight.integration.test.ts',
  'POST /api/campaigns/:campaignId/travel/preview': 'websocket/__tests__/campaignTravel.integration.test.ts',
  'POST /api/campaigns/:campaignId/travel/apply': 'websocket/__tests__/campaignTravel.integration.test.ts',
  'POST /api/campaigns/:campaignId/travel/confirm': 'websocket/__tests__/campaignTravel.integration.test.ts',
  'POST /api/campaigns/:campaignId/encounter/rate': 'routes/__tests__/campaignEncounter.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId': 'routes/__tests__/campaignDeleteAssets.e2e.test.ts',
  'POST /api/campaigns/:campaignId/invite': 'routes/__tests__/campaignInvite.e2e.test.ts',
  'GET /api/campaigns/:campaignId/invitable-users': 'routes/__tests__/invitableUsers.e2e.test.ts',
  'GET /api/character-templates/:id': 'routes/__tests__/characterTemplates.e2e.test.ts',
  'GET /api/assets/avatars/:userId': 'routes/__tests__/avatarReplace.e2e.test.ts',
  'POST /api/campaigns/:campaignId/creatures/seed': 'routes/__tests__/srdSeedRoute.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/members/:userId': 'routes/__tests__/campaignOwnerRemoval.e2e.test.ts',
  'POST /api/campaigns/:campaignId/leave': 'routes/__tests__/leaveCampaign.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/members/:userId/role': 'websocket/__tests__/initiativeResend.integration.test.ts',
  'PUT /api/campaigns/:campaignId/members/:userId/color': 'routes/__tests__/memberColor.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/gm': 'routes/__tests__/campaignOwnerRemoval.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/dm': 'legacy/__tests__/oldValuesAccepted.e2e.test.ts',
  'GET /api/campaigns/:campaignId/messages': 'routes/__tests__/campaignMessages.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/messages/join-leave': 'routes/__tests__/clearJoinLeaveMessages.e2e.test.ts',
  'POST /api/campaigns/practice': 'routes/__tests__/practiceCampaign.e2e.test.ts',
  'POST /api/campaigns/:campaignId/practice/reset': 'routes/__tests__/practiceCampaign.e2e.test.ts',
  'POST /api/campaigns/:campaignId/practice/fight': 'routes/__tests__/practiceCampaign.e2e.test.ts',
  'GET /api/campaigns/:campaignId/log': 'routes/__tests__/campaignLog.e2e.test.ts',
  'GET /api/campaigns/:campaignId/dice-rolls': 'routes/__tests__/campaignDiceRolls.e2e.test.ts',
  'GET /api/campaigns/:campaignId/notes': 'routes/__tests__/personalNotes.e2e.test.ts',
  'POST /api/campaigns/:campaignId/notes': 'routes/__tests__/personalNotes.e2e.test.ts',
  'GET /api/campaigns/:campaignId/notes/:noteId': 'routes/__tests__/personalNotes.e2e.test.ts',
  'GET /api/campaigns/:campaignId/notes/download': 'routes/__tests__/notesDownload.e2e.test.ts',
  'GET /api/campaigns/:campaignId/notes/download/campaign': 'routes/__tests__/notesDownload.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/notes/:noteId': 'routes/__tests__/personalNotes.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/notes/folders': 'routes/__tests__/folders.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/notes/:noteId': 'routes/__tests__/personalNotes.e2e.test.ts',
  'GET /api/campaigns/left': 'routes/__tests__/leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId': 'routes/__tests__/leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId/notes': 'routes/__tests__/leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId/notes/:noteId': 'routes/__tests__/leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/:campaignId/sessions': 'routes/__tests__/sessionHistory.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/sessions/:sessionId/notes': 'routes/__tests__/sessionHistory.e2e.test.ts',
  'POST /api/campaigns/:campaignId/sessions': 'routes/__tests__/sessionResume.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/sessions/:sessionId/pause': 'routes/__tests__/sessionResume.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/resume': 'routes/__tests__/sessionResume.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/sessions/:sessionId/end': 'routes/__tests__/sessionLifecycle.e2e.test.ts',
  'POST /api/campaigns/:campaignId/sessions/:sessionId/reopen': 'routes/__tests__/sessionAutoEnd.e2e.test.ts',
  'GET /api/campaigns/:campaignId/export': 'routes/__tests__/campaignArchiveLimits.e2e.test.ts',
  'POST /api/campaigns/import/preview': 'routes/__tests__/campaignImportBounds.e2e.test.ts',
  'POST /api/campaigns/import': 'routes/__tests__/campaignImportAllowlist.e2e.test.ts',
  'GET /api/campaigns/:campaignId/macros': 'routes/__tests__/diceMacros.e2e.test.ts',
  'POST /api/campaigns/:campaignId/macros': 'routes/__tests__/diceMacros.e2e.test.ts',
  'GET /api/campaigns/:campaignId/macros/:macroId': 'routes/__tests__/diceMacros.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/macros/:macroId': 'routes/__tests__/diceMacros.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/macros/:macroId': 'routes/__tests__/diceMacros.e2e.test.ts',
  'GET /api/campaigns/:campaignId/documents': 'routes/__tests__/campaignDocuments.e2e.test.ts',
  'POST /api/campaigns/:campaignId/documents': 'routes/__tests__/campaignDocuments.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/documents/:assetId': 'routes/__tests__/campaignDocumentsTab.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/documents/:assetId': 'routes/__tests__/campaignDocuments.e2e.test.ts',
  'GET /api/campaigns/:campaignId/gallery': 'routes/__tests__/campaignGallery.e2e.test.ts',
  'POST /api/campaigns/:campaignId/gallery': 'routes/__tests__/campaignGallery.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/gallery/folders': 'routes/__tests__/galleryFolders.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/gallery/folders/rename': 'routes/__tests__/galleryFolders.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/gallery/:pictureId': 'routes/__tests__/campaignGallery.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/gallery/:pictureId': 'routes/__tests__/campaignGallery.e2e.test.ts',
  'GET /api/campaigns/:campaignId/playlists': 'routes/__tests__/campaignPlaylists.e2e.test.ts',
  'POST /api/campaigns/:campaignId/playlists': 'routes/__tests__/campaignPlaylists.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/playlists/:playlistId': 'routes/__tests__/campaignPlaylists.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/playlists/:playlistId': 'routes/__tests__/campaignPlaylists.e2e.test.ts',
  'POST /api/campaigns/:campaignId/youtube/lookup': 'routes/__tests__/youtube.e2e.test.ts',
  'GET /api/playlists': 'routes/__tests__/userPlaylists.e2e.test.ts',
  'POST /api/playlists': 'routes/__tests__/userPlaylists.e2e.test.ts',
  'PATCH /api/playlists/:playlistId': 'routes/__tests__/userPlaylists.e2e.test.ts',
  'DELETE /api/playlists/:playlistId': 'routes/__tests__/userPlaylists.e2e.test.ts',
  'GET /api/campaigns/:campaignId/moods': 'routes/__tests__/campaignMoods.e2e.test.ts',
  'POST /api/campaigns/:campaignId/moods': 'routes/__tests__/campaignMoods.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/moods/:moodId': 'routes/__tests__/campaignMoods.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/moods/:moodId': 'routes/__tests__/campaignMoods.e2e.test.ts',
  'GET /api/campaigns/:campaignId/tables': 'routes/__tests__/campaignTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/tables': 'routes/__tests__/campaignTables.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/tables/:tableId': 'routes/__tests__/campaignTables.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/tables/:tableId': 'routes/__tests__/campaignTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/tables/apply': 'routes/__tests__/campaignTables.e2e.test.ts',
  'POST /api/campaigns/:campaignId/tables/:tableId/roll': 'routes/__tests__/campaignTables.e2e.test.ts',
  'GET /api/campaigns/:campaignId/event-prompts': 'routes/__tests__/campaignEventPrompts.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/event-prompts': 'routes/__tests__/campaignEventPrompts.e2e.test.ts',
  'POST /api/campaigns/:campaignId/ai/write': 'routes/__tests__/campaignAi.e2e.test.ts',
  'GET /api/campaigns/:campaignId/ai/player-help': 'routes/__tests__/campaignAiPlayers.e2e.test.ts',
  'POST /api/campaigns/:campaignId/ai/backstory': 'routes/__tests__/campaignAiPlayers.e2e.test.ts',
  'POST /api/campaigns/:campaignId/ai/session-summary': 'routes/__tests__/campaignAiPlayers.e2e.test.ts',
  'GET /api/campaigns/:campaignId/ai/drafts': 'routes/__tests__/campaignAiPlayers.e2e.test.ts',
  'GET /api/campaigns/:campaignId/creatures/seed/status': 'routes/__tests__/creatureCampaignScope.e2e.test.ts',
  'GET /api/campaigns/:campaignId/creatures': 'routes/__tests__/creatures.e2e.test.ts',
  'GET /api/campaigns/:campaignId/creatures/:creatureId': 'routes/__tests__/creatures.e2e.test.ts',
  'POST /api/campaigns/:campaignId/creatures': 'routes/__tests__/creatures.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/creatures/:creatureId': 'routes/__tests__/creatures.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/creatures/:creatureId': 'routes/__tests__/creatures.e2e.test.ts',
  'POST /api/campaigns/:campaignId/creatures/:creatureId/duplicate': 'routes/__tests__/creatureCampaignScope.e2e.test.ts',
  'GET /api/campaigns/:campaignId/creatures/favorites/list': 'routes/__tests__/creatures.e2e.test.ts',
  'POST /api/campaigns/:campaignId/creatures/:creatureId/favorite': 'routes/__tests__/creatures.e2e.test.ts',
  'POST /api/creatures/import-markdown': 'routes/__tests__/creatureImport.e2e.test.ts',
  'DELETE /api/creatures/imported/:sourceTag': 'routes/__tests__/creatureImport.e2e.test.ts',
  'POST /api/creatures/match-token-pictures': 'routes/__tests__/creatureImport.e2e.test.ts',
  'PUT /api/creatures/imported/:creatureId/picture': 'routes/__tests__/creatureImport.e2e.test.ts',
  'GET /api/spells/seed/status': 'routes/__tests__/spells.e2e.test.ts',
  'POST /api/spells/seed': 'routes/__tests__/spells.e2e.test.ts',
  'POST /api/spells/import-markdown': 'routes/__tests__/spellImport.e2e.test.ts',
  'DELETE /api/spells/imported/:sourceTag': 'routes/__tests__/spellImport.e2e.test.ts',
  'POST /api/spells': 'routes/__tests__/spells.e2e.test.ts',
  'PUT /api/spells/:spellId': 'routes/__tests__/spells.e2e.test.ts',
  'DELETE /api/spells/:spellId': 'routes/__tests__/spells.e2e.test.ts',
  'GET /api/classes/seed/status': 'routes/__tests__/classes.e2e.test.ts',
  'POST /api/classes/seed': 'routes/__tests__/classes.e2e.test.ts',
  'POST /api/classes/import': 'routes/__tests__/classImport.e2e.test.ts',
  'PATCH /api/classes/:classId/icon': 'routes/__tests__/classes.e2e.test.ts',
  'DELETE /api/classes/imported/:sourceTag': 'routes/__tests__/classImport.e2e.test.ts',
  'POST /api/character-options/species/import-markdown': 'routes/__tests__/optionImport.e2e.test.ts',
  'DELETE /api/character-options/species/imported/:sourceTag': 'routes/__tests__/optionImport.e2e.test.ts',
  'POST /api/character-options/backgrounds/import-markdown': 'routes/__tests__/optionImport.e2e.test.ts',
  'DELETE /api/character-options/backgrounds/imported/:sourceTag': 'routes/__tests__/optionImport.e2e.test.ts',
  'POST /api/character-options/feats/import-markdown': 'routes/__tests__/optionImport.e2e.test.ts',
  'DELETE /api/character-options/feats/imported/:sourceTag': 'routes/__tests__/optionImport.e2e.test.ts',
  'PATCH /api/character-options/species/:id/icon': 'routes/__tests__/optionImport.e2e.test.ts',
  'PATCH /api/character-options/feats/:id/icon': 'routes/__tests__/optionImport.e2e.test.ts',
  'GET /api/campaigns/:campaignId/sources': 'routes/__tests__/librarySources.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/sources/:tag': 'routes/__tests__/librarySources.e2e.test.ts',
  'GET /api/admin/library': 'routes/__tests__/librarySources.e2e.test.ts',
  'PUT /api/admin/library/versions': 'routes/__tests__/onePerName.e2e.test.ts',
  'PATCH /api/admin/library/:tag': 'routes/__tests__/librarySources.e2e.test.ts',
  'DELETE /api/admin/library/:tag': 'routes/__tests__/librarySources.e2e.test.ts',
  'GET /api/admin/library/entries': 'routes/__tests__/dmOnlyEntries.e2e.test.ts',
  'PUT /api/admin/library/entries/:kind/:id': 'routes/__tests__/dmOnlyEntries.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/sources/entries/shown': 'routes/__tests__/dmOnlyEntries.e2e.test.ts',
  'GET /api/characters/:id/library': 'routes/__tests__/dmOnlyEntries.e2e.test.ts',
  'GET /api/admin/feature-mappings': 'routes/__tests__/featureMappingsSurviveReimport.e2e.test.ts',
  'PUT /api/admin/feature-mappings': 'routes/__tests__/featureMappingsSurviveReimport.e2e.test.ts',
  'GET /api/admin/encounter-table': 'routes/__tests__/campaignEncounter.e2e.test.ts',
  'PUT /api/admin/encounter-table': 'routes/__tests__/campaignEncounter.e2e.test.ts',
  'DELETE /api/admin/encounter-table': 'routes/__tests__/campaignEncounter.e2e.test.ts',
  'GET /api/feature-mappings': 'routes/__tests__/featureMappingsRead.e2e.test.ts',
  'GET /api/feature-mappings/origins': 'routes/__tests__/featureMappingsRead.e2e.test.ts',
  'GET /api/campaigns/:campaignId/classes': 'routes/__tests__/classes.e2e.test.ts',
  'GET /api/campaigns/:campaignId/classes/:classId': 'routes/__tests__/classes.e2e.test.ts',
  'GET /api/campaigns/:campaignId/character-options': 'routes/__tests__/classes.e2e.test.ts',
  'GET /api/character-options': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/classes': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/classes/:classId': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/spells': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/spells/:spellId': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/items': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/items/:itemId': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/campaigns/:campaignId/spells': 'routes/__tests__/spells.e2e.test.ts',
  'GET /api/campaigns/:campaignId/spells/:spellId': 'routes/__tests__/spells.e2e.test.ts',
  'POST /api/campaigns/:campaignId/spells': 'routes/__tests__/spells.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/spells/:spellId': 'routes/__tests__/spells.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/spells/:spellId': 'routes/__tests__/spells.e2e.test.ts',
  'POST /api/items/import-markdown': 'routes/__tests__/items.e2e.test.ts',
  'DELETE /api/items/imported/:sourceTag': 'routes/__tests__/items.e2e.test.ts',
  'POST /api/items': 'routes/__tests__/items.e2e.test.ts',
  'PUT /api/items/:itemId': 'routes/__tests__/items.e2e.test.ts',
  'DELETE /api/items/:itemId': 'routes/__tests__/items.e2e.test.ts',
  'GET /api/items/seed/status': 'routes/__tests__/items.seed.e2e.test.ts',
  'POST /api/items/seed': 'routes/__tests__/items.seed.e2e.test.ts',
  'GET /api/campaigns/:campaignId/items': 'routes/__tests__/items.e2e.test.ts',
  'GET /api/campaigns/:campaignId/items/:itemId': 'routes/__tests__/items.e2e.test.ts',
  'POST /api/campaigns/:campaignId/items': 'routes/__tests__/items.e2e.test.ts',
  'POST /api/campaigns/:campaignId/items/:itemId/override': 'routes/__tests__/items.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/items/:itemId': 'routes/__tests__/items.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/items/:itemId': 'routes/__tests__/items.e2e.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/inventory': 'routes/__tests__/items.e2e.test.ts',
  'GET /api/campaigns/:campaignId/characters/:characterId/item-secrets': 'websocket/__tests__/itemSecrets.integration.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-secrets/:secretId/identify': 'websocket/__tests__/itemSecrets.integration.test.ts',
  'DELETE /api/campaigns/:campaignId/characters/:characterId/item-secrets/:secretId': 'websocket/__tests__/itemSecrets.integration.test.ts',
  'PUT /api/campaigns/:campaignId/characters/:characterId/item-curses': 'websocket/__tests__/itemCurses.integration.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-curses/remove': 'websocket/__tests__/itemCurses.integration.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-curses/reveal': 'websocket/__tests__/itemCurses.integration.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-curses/lift': 'websocket/__tests__/itemCurses.integration.test.ts',
  'PUT /api/campaigns/:campaignId/characters/:characterId/item-lore': 'websocket/__tests__/itemLore.integration.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-lore/show': 'websocket/__tests__/itemLore.integration.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-lore/contest': 'websocket/__tests__/itemLore.integration.test.ts',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-lore/control': 'websocket/__tests__/itemLore.integration.test.ts',
  'GET /api/campaigns/:campaignId/token-templates': 'routes/__tests__/tokenTemplates.e2e.test.ts',
  'GET /api/campaigns/:campaignId/token-templates/:id': 'routes/__tests__/tokenTemplates.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/token-templates/:id': 'routes/__tests__/unreadableRecords.e2e.test.ts',
  'POST /api/campaigns/:campaignId/token-templates': 'routes/__tests__/tokenTemplates.e2e.test.ts',
  'POST /api/campaigns/:campaignId/token-templates/:id/copy-to/:targetCampaignId': 'routes/__tests__/assetReferenceChecks.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/token-templates/:id': 'routes/__tests__/statBlockRefusals.e2e.test.ts',
  'POST /api/campaigns/:campaignId/token-templates/from-token': 'routes/__tests__/statBlockRefusals.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps': 'routes/__tests__/mapSizeInput.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps': 'routes/__tests__/mapSettings.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/maps/folders': 'routes/__tests__/folders.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/import-uvtt': 'routes/__tests__/mapSizeInput.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/export-uvtt': 'routes/__tests__/exportReferenceChecks.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id': 'routes/__tests__/spectatorNeverControls.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/maps/:id': 'routes/__tests__/mapSizeInput.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/maps/:id': 'websocket/__tests__/initiativeResend.integration.test.ts',
  'PUT /api/campaigns/:campaignId/maps/:id/set-current': 'websocket/__tests__/initiativeResend.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/tokens': 'routes/__tests__/spectatorNeverControls.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/maps/:id/tokens/:tokenId': 'websocket/__tests__/initiativeResend.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/summons': 'websocket/__tests__/summons.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/tokens/move': 'routes/__tests__/mapTokenLimits.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/maps/:id/tokens/:tokenId': 'websocket/__tests__/initiativeResend.integration.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/walls': 'routes/__tests__/preparedMapsGmOnly.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/drawings': 'routes/__tests__/mapDrawingsRead.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/areas': 'websocket/__tests__/areas.integration.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/player-view': 'routes/__tests__/mapPlayerView.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/maps/:id/walls': 'routes/__tests__/wallLightBounds.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/walls': 'routes/__tests__/wallRestBroadcast.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/walls/batch': 'routes/__tests__/wallBatch.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/maps/:id/walls/:sid': 'routes/__tests__/mapEditLocking.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/maps/:id/walls/:sid': 'routes/__tests__/mapEditLocking.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/lights': 'routes/__tests__/preparedMapsGmOnly.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/maps/:id/lights': 'routes/__tests__/wallLightBounds.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/lights': 'routes/__tests__/preparedMapBroadcasts.e2e.test.ts',
  'PATCH /api/campaigns/:campaignId/maps/:id/lights/:lightId': 'routes/__tests__/mapEditLocking.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/maps/:id/lights/:lightId': 'routes/__tests__/mapEditLocking.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/fog': 'routes/__tests__/mapSizeLimits.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/fog/operation': 'routes/__tests__/fogRest.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/vibe/current': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/atmosphere/effect': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/atmosphere/audio': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'GET /api/campaigns/:campaignId/atmosphere/queue': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/atmosphere/queue': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/messages': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/dice-rolls': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'GET /api/campaigns/:campaignId/initiative': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/initiative/start': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/initiative/next': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/initiative/end': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/initiative/combatants': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/initiative/combatants/:tokenId': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/initiative/combatants/:tokenId': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/initiative/roll': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/initiative/order': 'routes/__tests__/initiativeRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/areas': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/maps/:id/areas/:areaId': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/maps/:id/areas': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/weather/roll': 'websocket/__tests__/dmHelpers.integration.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/exploration/reset': 'routes/__tests__/gmTableActionsRest.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/duplicate': 'routes/__tests__/mapDuplicate.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/save-as-template': 'routes/__tests__/sceneTemplates.e2e.test.ts',
  'POST /api/campaigns/:campaignId/maps/:id/create-from-template': 'routes/__tests__/sceneTemplates.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/maps/:id/lighting': 'routes/__tests__/mapSettings.e2e.test.ts',
  'POST /api/characters': 'routes/__tests__/characterValidate.e2e.test.ts',
  'GET /api/characters/:id': 'routes/__tests__/memberRemovalCharacters.e2e.test.ts',
  'GET /api/characters/:id/validate': 'routes/__tests__/characterValidate.e2e.test.ts',
  'PUT /api/characters/:id': 'websocket/__tests__/initiativeResend.integration.test.ts',
  'POST /api/characters/:id/assign': 'routes/__tests__/assignAndInviteInput.e2e.test.ts',
  'POST /api/characters/:id/feature-dice/spend': 'routes/__tests__/featureDice.e2e.test.ts',
  'POST /api/characters/:id/granted-dice/spend': 'routes/__tests__/featureBlocks.e2e.test.ts',
  'POST /api/characters/:id/inspiration/give': 'routes/__tests__/inspirationGive.e2e.test.ts',
  'GET /api/campaigns/:campaignId/scores': 'routes/__tests__/campaignScores.e2e.test.ts',
  'PUT /api/campaigns/:campaignId/scores/:userId': 'routes/__tests__/campaignScores.e2e.test.ts',
  'POST /api/characters/:id/feature-sync': 'routes/__tests__/featureSync.e2e.test.ts',
  'GET /api/characters/:id/choices': 'routes/__tests__/characterChoices.e2e.test.ts',
  'POST /api/characters/:id/choices': 'routes/__tests__/characterChoices.e2e.test.ts',
  'GET /api/character-templates': 'routes/__tests__/characterTemplates.e2e.test.ts',
  'POST /api/character-templates': 'routes/__tests__/characterTemplates.e2e.test.ts',
  'PUT /api/character-templates/:id': 'routes/__tests__/characterTemplates.e2e.test.ts',
  'DELETE /api/character-templates/:id': 'routes/__tests__/characterTemplates.e2e.test.ts',
  'PUT /api/users/:id': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'DELETE /api/users/:id': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'POST /api/users/:id/reset-password': 'websocket/__tests__/liveSessionsEnd.integration.test.ts',
  'GET /api/assets': 'routes/__tests__/assetScopeAndReferences.e2e.test.ts',
  'POST /api/assets/upload': 'routes/__tests__/assetScopeAndReferences.e2e.test.ts',
  'POST /api/assets/import-zip': 'routes/__tests__/assetZipImport.e2e.test.ts',
  'GET /api/assets/import-zip/:jobId': 'routes/__tests__/assetZipImport.e2e.test.ts',
  'GET /api/assets/:id': 'routes/__tests__/assetScopeAndReferences.e2e.test.ts',
  'DELETE /api/assets/:id': 'routes/__tests__/assetDelete.e2e.test.ts',
  'GET /api/assets/:id/download': 'routes/__tests__/campaignDocuments.e2e.test.ts',
  'POST /api/assets/documents': 'routes/__tests__/atmosphereTrackWrite.e2e.test.ts',
  'PUT /api/assets/documents/:id/content': 'routes/__tests__/assetScopeAndReferences.e2e.test.ts',
  'PUT /api/assets/:id/picture': 'routes/__tests__/drawnPictureReplace.e2e.test.ts',
  'GET /api/assets/documents/:id': 'routes/__tests__/atmosphereTrackWrite.e2e.test.ts',
  'GET /api/assets/maps/:id': 'routes/__tests__/assetScopeAndReferences.e2e.test.ts',
  'GET /api/assets/tokens/:id': 'routes/__tests__/assetReferenceChecks.e2e.test.ts',
  'GET /api/assets/maps/:id/thumbnail': 'routes/__tests__/assetThumbnails.e2e.test.ts',
  'GET /api/assets/tokens/:id/thumbnail': 'routes/__tests__/assetThumbnails.e2e.test.ts',
  'GET /api/assets/audio/:id': 'routes/__tests__/atmosphereAudioAccess.e2e.test.ts',
  'PATCH /api/assets/:id/scope': 'routes/__tests__/assetScopeAndReferences.e2e.test.ts',
  'PATCH /api/assets/:id/framing': 'routes/__tests__/assetFraming.e2e.test.ts',
  'GET /api/assets/framing': 'routes/__tests__/assetFraming.e2e.test.ts',
  'POST /api/invitations/:id/accept': 'routes/__tests__/invitationAccept.e2e.test.ts',
  'POST /api/invitations/:id/decline': 'routes/__tests__/unreadableRecords.e2e.test.ts',
  'GET /api/invitations': 'routes/__tests__/invitationList.e2e.test.ts',
  'POST /api/invitations/link': 'routes/__tests__/inviteLink.e2e.test.ts',
  'POST /api/invitations/link/join': 'routes/__tests__/inviteLink.e2e.test.ts',
  'GET /api/campaigns/:campaignId/invite-link': 'routes/__tests__/inviteLink.e2e.test.ts',
  'POST /api/campaigns/:campaignId/invite-link': 'routes/__tests__/inviteLink.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/invite-link': 'routes/__tests__/inviteLink.e2e.test.ts',
  'GET /api/campaigns/:campaignId/invitations': 'routes/__tests__/invitationWithdraw.e2e.test.ts',
  'DELETE /api/campaigns/:campaignId/invitations/:invitationId': 'routes/__tests__/invitationWithdraw.e2e.test.ts',
  'GET /api/users': 'routes/__tests__/userRoutes.e2e.test.ts',
  'GET /api/users/:id': 'routes/__tests__/userRoutes.e2e.test.ts',
  'GET /api/users/:id/preferences': 'routes/__tests__/userRoutes.e2e.test.ts',
  'PUT /api/users/:id/preferences': 'routes/__tests__/userRoutes.e2e.test.ts',
  'POST /api/users/:id/send-reset-link': 'routes/__tests__/userRoutes.e2e.test.ts',
  'GET /api/admin/stats': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'GET /api/admin/pending-approvals': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'GET /api/admin/health': 'routes/__tests__/adminHealth.e2e.test.ts',
  'POST /api/admin/users': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'POST /api/admin/users/invite': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'POST /api/admin/users/:id/resend-invite': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'POST /api/admin/users/:id/approve': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'POST /api/admin/users/:id/reset-mfa': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'DELETE /api/admin/users/:id/sign-in-lock': 'routes/__tests__/adminSignInLock.e2e.test.ts',
  'GET /api/admin/activity': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'POST /api/admin/smtp/test': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'GET /api/admin/backups/:filename/download': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'DELETE /api/admin/backups/:filename': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'GET /api/admin/orphaned-files': 'routes/__tests__/orphanedFiles.e2e.test.ts',
  'DELETE /api/admin/orphaned-files': 'routes/__tests__/orphanedFiles.e2e.test.ts',
  'GET /api/campaigns/admin/all': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'GET /api/campaigns': 'routes/__tests__/characterAndCampaignCreate.e2e.test.ts',
  'POST /api/campaigns': 'routes/__tests__/characterAndCampaignCreate.e2e.test.ts',
  'GET /api/characters': 'routes/__tests__/characterAndCampaignCreate.e2e.test.ts',
  'DELETE /api/characters/:id': 'routes/__tests__/characterAndCampaignCreate.e2e.test.ts',
  'POST /api/characters/:id/copy': 'routes/__tests__/characterAndCampaignCreate.e2e.test.ts',
  'GET /api/setup/status': 'routes/__tests__/setupWizard.e2e.test.ts',
  'POST /api/setup/init': 'routes/__tests__/setupWizard.e2e.test.ts',
  'GET /api/characters/templates/:gameSystem/:templateName': 'routes/__tests__/flexibleTemplateLookup.e2e.test.ts',
};

/** Routes no test sends a request to yet. Shrink this list; do not grow it. */
const UNTESTED: string[] = [];

const mounted = mountedRoutes(createTestApp()).map(routeKey);

it('reads the routes from the routers', () => {
  // A sanity floor, so a walk that silently found nothing cannot pass.
  expect(mounted.length).toBeGreaterThan(150);
  expect(mounted).toContain('GET /api/campaigns/:campaignId/maps/:id');
});

it('has every route either tested or listed as untested', () => {
  const unaccounted = mounted.filter((key) => !(key in TESTED) && !UNTESTED.includes(key));
  // A route here is new. Write a test that sends a request to it and add it
  // to TESTED with that file's path.
  expect(unaccounted).toEqual([]);
});

it('lists only routes that exist', () => {
  const stale = [...Object.keys(TESTED), ...UNTESTED].filter((key) => !mounted.includes(key));
  expect(stale).toEqual([]);
});

it('does not list a route as both tested and untested', () => {
  expect(UNTESTED.filter((key) => key in TESTED)).toEqual([]);
  expect(new Set(UNTESTED).size).toBe(UNTESTED.length);
});

it('names test files that exist', () => {
  const missing = Object.entries(TESTED)
    .filter(([, file]) => !fs.existsSync(path.join(SRC, file)))
    .map(([key, file]) => `${key}: ${file}`);
  expect(missing).toEqual([]);
});

it('reads the server\'s own app: server.ts adds nothing to what createApp builds', () => {
  const source = fs.readFileSync(path.join(SRC, 'server.ts'), 'utf8');
  expect(source).toMatch(/\bcreateApp\(/);
  expect(source).not.toMatch(/\bapp\.(use|get|post|put|patch|delete|all|route)\(/);
});

/** Every test file under backend/src, as path and text. */
function testFiles(dir: string = SRC): Array<[string, string]> {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry): Array<[string, string]> => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : testFiles(full);
    return /\.test\.ts$/.test(entry.name) ? [[path.relative(SRC, full), fs.readFileSync(full, 'utf8')]] : [];
  });
}

/**
 * A request to the route as the suites write one: `.put(` then a quoted or
 * template path, each `:param` standing for an id, a `${...}` or anything
 * else without a slash. A path built from a variable is not seen, so this
 * finds most new tests, not all.
 */
function requestTo(route: string): RegExp {
  const [method, routePath] = route.split(' ');
  const segments = routePath
    .split('/')
    .map((segment) => (segment.startsWith(':') ? '[^/\'"`\\s]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`\\.${method.toLowerCase()}\\(\\s*['"\`]${segments.join('/')}['"\`?]`);
}

it('moves a route to TESTED once a test sends a request to it', () => {
  // This file's own examples below are not tests of the routes.
  const files = testFiles().filter(([file]) => path.join(SRC, file) !== __filename);
  const nowTested = UNTESTED.flatMap((route) => {
    const file = files.find(([, text]) => requestTo(route).test(text));
    return file ? [`${route}: ${file[0]}`] : [];
  });
  // A route here has a test now: move it from UNTESTED to TESTED with that file.
  expect(nowTested).toEqual([]);
});

it('recognises a request to a route in the forms the suites write', () => {
  const pattern = requestTo('PUT /api/campaigns/:campaignId/sessions/:sessionId/end');
  expect(pattern.test("agent.put(`/api/campaigns/${campaign.id}/sessions/${id}/end`)")).toBe(true);
  expect(pattern.test("request(app).put('/api/campaigns/c1/sessions/s1/end').send({})")).toBe(true);
  expect(pattern.test("agent.put(`/api/campaigns/${campaign.id}/sessions/${id}/notes`)")).toBe(false);
  expect(pattern.test("agent.get(`/api/campaigns/${campaign.id}/sessions/${id}/end`)")).toBe(false);
  expect(requestTo('GET /api/invitations').test("agent.get('/api/invitations/abc/accept')")).toBe(false);
  expect(requestTo('GET /api/invitations').test("agent.get('/api/invitations?status=PENDING')")).toBe(true);
});
