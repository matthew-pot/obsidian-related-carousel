/** Layout helpers with no Obsidian imports, so they can be tested in Node. */

/**
 * How far the bottom of the view is hidden, in pixels: by an element laid over it from `coverTop` down (on
 * phones, Obsidian's floating navigation bar), or by the bottom edge of the window. Returns 0 when nothing
 * is hidden; otherwise the hidden height plus `gap`, so whatever is padded by it clears the cover.
 * `coverTop` is Infinity when there is no cover. All values are in viewport coordinates.
 */
export function bottomInset(viewBottom: number, windowHeight: number, coverTop: number, gap: number): number {
  const visibleBottom = Math.min(coverTop, windowHeight);
  const hidden = viewBottom - visibleBottom;
  return hidden > 0.5 ? Math.ceil(hidden + gap) : 0;
}
