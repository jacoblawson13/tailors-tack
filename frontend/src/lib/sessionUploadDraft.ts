/**
 * Short-lived drafts survive route changes and sign-out/sign-in in this running tab.
 * Do not put the chosen PDF in localStorage/IndexedDB: sign-out must not leave an
 * accessible, persistent copy of an unsubmitted private file on a shared device.
 * A tab reload ends this restoration window.
 */
import type { FieldErrors } from "./validation";

export type UploadDraftFields = "title" | "designer" | "file";

export interface UploadDraft {
  title: string;
  designer: string;
  designerTags: string[];
  customTag: string;
  file: File | null;
  errors: FieldErrors<UploadDraftFields>;
  formError: string | null;
}

const drafts = new Map<number, UploadDraft>();

export function readUploadDraft(ownerId: number | undefined): UploadDraft | undefined {
  return ownerId === undefined ? undefined : drafts.get(ownerId);
}

export function rememberUploadDraft(ownerId: number | undefined, draft: UploadDraft): void {
  if (ownerId !== undefined) drafts.set(ownerId, draft);
}

export function forgetUploadDraft(ownerId: number | undefined): void {
  if (ownerId !== undefined) drafts.delete(ownerId);
}

/** A test must not inherit drafts from another test's reused fake user ID. */
export function resetUploadDraftsForTests(): void {
  drafts.clear();
}
