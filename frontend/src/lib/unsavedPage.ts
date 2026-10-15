/**
 * The page she was reading when the app closed without her saving it. Kept in this
 * browser only, so it never changes the saved reading position the server holds.
 */
function unsavedPageKey(patternId: number) {
  return `pattern-clipper:pattern:${String(patternId)}:unsaved-page`;
}

export function readUnsavedPage(patternId: number): number | null {
  try {
    const page = Number(window.localStorage.getItem(unsavedPageKey(patternId)));
    return Number.isInteger(page) && page >= 1 ? page : null;
  } catch {
    return null;
  }
}

export function rememberUnsavedPage(patternId: number, page: number) {
  try {
    window.localStorage.setItem(unsavedPageKey(patternId), String(page));
  } catch {
    // Without browser storage she is simply not offered the page next time.
  }
}

export function forgetUnsavedPage(patternId: number) {
  try {
    window.localStorage.removeItem(unsavedPageKey(patternId));
  } catch {
    // Nothing was stored, so there is nothing to forget.
  }
}
