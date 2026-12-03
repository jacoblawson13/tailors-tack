import { api, unwrap } from "./client";

/** Fetch the original bytes through the authenticated PDF endpoint. */
export async function fetchPatternFile(patternId: number, signal?: AbortSignal): Promise<Blob> {
  return unwrap(
    await api.GET("/api/v1/patterns/{pattern_id}/file", {
      params: { path: { pattern_id: patternId } },
      parseAs: "blob",
      signal,
    }),
  );
}
