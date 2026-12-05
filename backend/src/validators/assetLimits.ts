// Modified for Mistwarden on 2026-12-04: the drawn-map tag is mistwarden-drawn-map; the old name still counts.
// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
/**
 * The limits on what an upload says about itself: its name, description and
 * tags, and the one tag kept for the pictures Paint makes.
 *
 * The server refuses an upload over them and the upload dialog stops each box
 * at them. This file exists twice, as backend/src/validators/assetLimits.ts
 * and frontend/src/constants/assetLimits.ts, and a test keeps the two copies
 * identical, so the dialog never allows what the server refuses.
 */
export const ASSET_LIMITS = {
  /** The longest name an asset may have. */
  maxNameLength: 200,
  /** The longest description. */
  maxDescriptionLength: 1000,
  /** The most tags one asset may have. */
  maxTags: 50,
  /** The longest tag. */
  maxTagLength: 50,
  /** How far a token picture may be zoomed in its circle (its framing); 1 shows it whole. */
  maxFramingZoom: 4,
} as const;

/**
 * The tag every picture Paint makes carries, which is how a map's picture is
 * known to be one Paint may change and a save may write over: matched exactly,
 * case included. Only a campaign map picture, which only the campaign's GM
 * may upload, may carry it; every other upload is refused it, in any case,
 * and a campaign archive's import leaves it out.
 */
export const DRAWN_MAP_TAG = 'mistwarden-drawn-map';

/**
 * Every name the tag has had, matched alike: a migration renamed the old one
 * on stored pictures, but a backup restored from before it, or a page still
 * open from before the upgrade, can bring it back.
 */
export const DRAWN_MAP_TAGS: readonly string[] = [DRAWN_MAP_TAG, 'cozyvtt-drawn-map'];

/** What an upload that may not carry DRAWN_MAP_TAG is told, by the server and by the upload window. */
export const DRAWN_MAP_TAG_REFUSAL = `The tag ${DRAWN_MAP_TAG} is kept for maps drawn in Mistwarden.`;

/**
 * The version after a drawn picture's address, `/api/assets/maps/<id>?v=<n>`,
 * exactly: a save in Paint writes over the picture under the same id, and
 * gives the map its address with a new version, so each open table loads the
 * new picture. The address names the same asset as the one without it.
 */
export const PICTURE_VERSION_QUERY = /^\?v=\d{1,16}$/;
