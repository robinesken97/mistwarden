// Added for Mistwarden on 2027-01-02.
/** This page's own connection, which a REST request names, so that the table's Undo offers a step to the page that did it (api.ts sends it, socket.ts sets it). */
export const pageSocket: { id?: string } = {};
