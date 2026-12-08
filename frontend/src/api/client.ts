import createClient from "openapi-fetch";

import type { components, paths } from "./schema";

export type User = components["schemas"]["UserRead"];
export type Pattern = components["schemas"]["PatternRead"];
export type PatternPage = components["schemas"]["Page_PatternRead_"];
/** A pattern folder, such as "Fall Dress", holding the files a pattern came as. */
export type PatternFolder = components["schemas"]["PatternGroupRead"];
export type PatternFolderPage = components["schemas"]["Page_PatternGroupRead_"];
export type DesignerTagPage = components["schemas"]["Page_DesignerTagRead_"];
export type Clip = components["schemas"]["ClipRead"];
export type ClipCreate = components["schemas"]["ClipCreate"];
export type Note = components["schemas"]["NoteRead"];
export type NotePage = components["schemas"]["Page_NoteRead_"];
export type Project = components["schemas"]["PatternProjectRead"];
export type ProjectPage = components["schemas"]["Page_PatternProjectRead_"];
/** One of her projects on its own, which can hold several patterns. */
export type OwnProject = components["schemas"]["ProjectRead"];
export type OwnProjectPage = components["schemas"]["Page_ProjectRead_"];
export type ProjectPhoto = components["schemas"]["ProjectPhotoRead"];
/** What deleting a project did: the patterns that stay in her library. */
export type ProjectDeleteResult = components["schemas"]["ProjectDeleteRead"];
/** One pattern filed under a project, at the size she cut it. */
export type FiledPattern = components["schemas"]["FiledPatternRead"];
export type FiledPatternPage = components["schemas"]["Page_FiledPatternRead_"];
export type Material = components["schemas"]["MaterialRead"];
/** One line on a project's checklist. `done` is worked out by the server from `done_at`. */
export type ChecklistStep = components["schemas"]["ChecklistStepRead"];
export type Stroke = components["schemas"]["StrokeRead"];
export type StrokeCreate = components["schemas"]["StrokeCreate"];
export type Whiteboard = components["schemas"]["WhiteboardDetail"];
export type WhiteboardItem = components["schemas"]["WhiteboardItemRead"];

/**
 * Typed API client. Request and response types come from schema.d.ts, which is
 * generated from the backend's OpenAPI schema. Never hand-write those types.
 *
 * The API lives on the page's own origin: Vite proxies /api in development and
 * nginx proxies it in Docker. Same origin is what lets the session cookie be
 * HttpOnly + SameSite=Lax.
 */
export const api = createClient<paths>({
  baseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) || window.location.origin,
  credentials: "same-origin",
  // Look fetch up on every call. openapi-fetch otherwise keeps the fetch that existed
  // when this module loaded, which bypasses MSW (installed later) in tests.
  fetch: (request) => globalThis.fetch(request),
});

/** Every backend error uses the envelope { code, detail }. This carries it to the UI. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

function isEnvelope(value: unknown): value is { code: string; detail: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { code?: unknown }).code === "string" &&
    typeof (value as { detail?: unknown }).detail === "string"
  );
}

/**
 * Turn an openapi-fetch result into its data, or throw ApiError.
 * TanStack Query treats a thrown error as the query's error state.
 */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || result.data === undefined) {
    const { error, response } = result;
    if (isEnvelope(error)) throw new ApiError(response.status, error.code, error.detail);
    throw new ApiError(
      response.status,
      "unexpected_error",
      "Something went wrong. Please try again.",
    );
  }
  return result.data;
}

/** A sentence to show her for any error: the server's own message, or a connection hint. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "We couldn’t reach Tailor’s Tack. Check your connection and try again.";
}
