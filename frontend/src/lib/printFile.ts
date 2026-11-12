/**
 * Open a saved file in a new tab, where the browser's own viewer prints it.
 * The pattern page's Print button and every ⋯ menu share this, through PrintDialog.
 *
 * With `drawings`, the server sends a print copy with her drawn lines on the pages
 * (the saved file is never changed). Notes are never printed.
 */
export function printFile(patternId: number, { drawings }: { drawings: boolean }): void {
  const url = `/api/v1/patterns/${String(patternId)}/file`;
  window.open(drawings ? `${url}?drawings=true` : url, "_blank", "noopener");
}
