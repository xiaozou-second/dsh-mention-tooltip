/**
 * @module @xiaozou-wine/mention-tooltip
 *
 * Host half: nothing to serve.
 *
 * The whole feature lives in the browser half, which reads the suggestion
 * menu's rendered rows. This module exists because a browser bundle is composed
 * from a Loader row, and a row needs a host entry point; it deliberately holds
 * no config, no route and no service, so it can never fail to start.
 */

/** The plugin adds no Host behaviour; the row only carries the client bundle. */
export function apply() {}
