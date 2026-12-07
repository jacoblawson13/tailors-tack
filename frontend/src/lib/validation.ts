/**
 * Client-side checks that mirror the backend's rules, so she gets instant
 * feedback. The backend stays the authority: it re-checks everything.
 * Messages match the backend's wording where both can produce them.
 */

import { MAX_KIND_NAME_LENGTH } from "./patternKind";

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_TITLE_LENGTH = 200;

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validateUsername(value: string): string | undefined {
  const username = value.trim();
  if (!username) return "Enter a username.";
  if (!USERNAME_RE.test(username)) {
    return "Username must be 3 to 30 characters, using only letters, numbers, _ . or -.";
  }
  return undefined;
}

export function validateEmail(value: string): string | undefined {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (!EMAIL_RE.test(email)) return "Enter a valid email address, like name@example.com.";
  return undefined;
}

/** Product owner rule: a letter, a number, and a special character. No length limits. */
export function validateNewPassword(value: string): string | undefined {
  const missing: string[] = [];
  if (!/\p{L}/u.test(value)) missing.push("a letter");
  if (!/\p{N}/u.test(value)) missing.push("a number");
  if (!/[^\p{L}\p{N}\s]/u.test(value)) missing.push("a special character");
  return missing.length ? `Password must include ${missing.join(", ")}.` : undefined;
}

export function validateRequired(value: string, message: string): string | undefined {
  return value.trim() ? undefined : message;
}

export function validateTitle(value: string): string | undefined {
  const title = value.trim();
  if (!title) return "Enter a title.";
  if (title.length > MAX_TITLE_LENGTH)
    return `Title must be ${String(MAX_TITLE_LENGTH)} characters or fewer.`;
  return undefined;
}

export function validateDesigner(value: string): string | undefined {
  return value.trim().length > MAX_TITLE_LENGTH
    ? `Designer must be ${String(MAX_TITLE_LENGTH)} characters or fewer.`
    : undefined;
}

/** A type she names herself under "Other" is optional but short. */
export function validateKindName(value: string): string | undefined {
  return value.trim().length > MAX_KIND_NAME_LENGTH
    ? `Type names must be ${String(MAX_KIND_NAME_LENGTH)} characters or fewer.`
    : undefined;
}

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/heic", "image/heif"];
const PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".heic", ".heif"];

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

/** By type or name: some browsers give HEIC photos no type at all. */
function isPhoto(file: File): boolean {
  const name = file.name.toLowerCase();
  return PHOTO_TYPES.includes(file.type) || PHOTO_EXTENSIONS.some((ext) => name.endsWith(ext));
}

/**
 * One PDF, or one or more photos that the server makes into one PDF.
 * These are quick early checks; the server looks inside each file and has the final say.
 */
export function validateUploadFiles(files: readonly File[]): string | undefined {
  const [first] = files;
  if (!first) return "Choose a PDF or photos.";
  if (files.length === 1 && isPdf(first)) {
    return first.size > MAX_UPLOAD_BYTES ? "Files can be at most 100 MB." : undefined;
  }
  if (files.some(isPdf)) return "Add a PDF on its own. Only photos can be combined into one PDF.";
  const notPhoto = files.find((file) => !isPhoto(file));
  if (notPhoto) {
    const name = files.length === 1 ? "That file" : notPhoto.name;
    return `${name} is not a PDF or a photo. Choose a PDF, JPG, PNG or HEIC file.`;
  }
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_UPLOAD_BYTES) return "Photos can be at most 100 MB together.";
  return undefined;
}

export function hasErrors<K extends string>(errors: FieldErrors<K>): boolean {
  return Object.values(errors).some(Boolean);
}

/**
 * A page to jump to: a whole number from 1 to the page count. Typed as text, not
 * read from a number input, because browsers silently drop letters from those and
 * she would get no feedback at all.
 */
export function validatePageNumber(value: string, pageCount: number): string | undefined {
  const text = value.trim();
  const range =
    pageCount === 1
      ? "This pattern has only 1 page."
      : `Enter a number from 1 to ${String(pageCount)}.`;
  if (!text) return `Enter a page number. ${range}`;
  if (!/^\d+$/.test(text)) return `Page numbers are whole numbers. ${range}`;
  const page = Number(text);
  if (page < 1 || page > pageCount) {
    return pageCount === 1 ? range : `This pattern has ${String(pageCount)} pages. ${range}`;
  }
  return undefined;
}

/** Clip titles are optional; blank saves an untitled clip. */
export function validateClipTitle(value: string): string | undefined {
  return value.trim().length > MAX_TITLE_LENGTH
    ? `Clip titles must be ${String(MAX_TITLE_LENGTH)} characters or fewer.`
    : undefined;
}

/** The backend's limit on one note's text. */
export const MAX_NOTE_LENGTH = 2000;

/** A note must say something, and fit the backend's limit once trimmed. */
export function validateNoteBody(value: string): string | undefined {
  const body = value.trim();
  if (!body) return "Write something before saving the note.";
  if (body.length > MAX_NOTE_LENGTH) {
    return `Notes can be at most ${MAX_NOTE_LENGTH.toLocaleString("en-US")} characters. This one has ${body.length.toLocaleString("en-US")}.`;
  }
  return undefined;
}

/** The backend's limits on a project's fields. */
export const MAX_PROJECT_NAME_LENGTH = 200;
export const MAX_PROJECT_SIZE_LENGTH = 100;

/** Every project needs a name, so she can tell her makes apart. */
export function validateProjectName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return "Enter a name for this project.";
  if (name.length > MAX_PROJECT_NAME_LENGTH) {
    return `Project names must be ${String(MAX_PROJECT_NAME_LENGTH)} characters or fewer.`;
  }
  return undefined;
}

/** At most this many characters in a pattern folder's name (matches the API). */
export const MAX_FOLDER_NAME_LENGTH = 200;

export function validateFolderName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return "Enter a name for the pattern folder, such as Fall Dress.";
  if (name.length > MAX_FOLDER_NAME_LENGTH) {
    return `Pattern folder names must be ${String(MAX_FOLDER_NAME_LENGTH)} characters or fewer.`;
  }
  return undefined;
}

/** Size is optional; blank means she has not recorded it. */
export function validateProjectSize(value: string): string | undefined {
  return value.trim().length > MAX_PROJECT_SIZE_LENGTH
    ? `Sizes must be ${String(MAX_PROJECT_SIZE_LENGTH)} characters or fewer.`
    : undefined;
}
