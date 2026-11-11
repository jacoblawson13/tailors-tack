/**
 * Open a saved file in a new tab, where the browser's own viewer prints it.
 * The pattern page's Print button and every ⋯ menu share this.
 */
export function printFile(patternId: number): void {
  window.open(`/api/v1/patterns/${String(patternId)}/file`, "_blank", "noopener");
}
