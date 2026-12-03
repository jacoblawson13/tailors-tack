/**
 * Opt-in offline downloads (Sprint 4 items 7 and 8).
 *
 * She chooses what to keep offline, Spotify-style: a whole project (with the folders
 * inside it) or a single file. The choice is saved on her account
 * (`available_offline`), so every device she signs in on downloads the same things.
 * This device keeps a copy of the list so it still knows what it holds while
 * offline. This module downloads exactly what she chose, keeps it up to date while
 * online, and deletes copies nothing asks for any more. Nothing is downloaded on
 * its own.
 *
 * Progress lives in a tiny external store read with useSyncExternalStore, so the
 * ring on a file can fill as its bytes arrive. It is device-local download state,
 * not server state, so it does not belong in TanStack Query's cache.
 */
import {
  getOfflinePattern,
  listOfflineChoices,
  listOfflineProjects,
  offlineWriteGeneration,
  pruneOfflinePatterns,
  pruneOfflineProjects,
  saveOfflinePattern,
  saveOfflineProjects,
  setOfflineChoice,
  type OfflineChoice,
  type SavedProject,
} from "../lib/offlineStorage";
import {
  api,
  ApiError,
  errorMessage,
  unwrap,
  type ChecklistStep,
  type FiledPattern,
  type Note,
  type OwnProject,
  type Pattern,
  type Project,
} from "./client";

const PAGE_SIZE = 100;

export interface DownloadProgress {
  /** True while a download pass is running. */
  running: boolean;
  /** Files being downloaded right now, by id: how much has arrived, from 0 to 1. */
  files: ReadonlyMap<number, number>;
  /** Files she wants that could not be downloaded on the last pass. */
  failed: ReadonlySet<number>;
  /** Bumped whenever something was saved or removed, so the lists re-read storage. */
  revision: number;
  /** Why the last "Make available offline" or "Remove download" didn't save, if it didn't. */
  choiceError: string | null;
}

let progress: DownloadProgress = {
  running: false,
  files: new Map(),
  failed: new Set(),
  revision: 0,
  choiceError: null,
};
const listeners = new Set<() => void>();

function publish(next: Partial<DownloadProgress>): void {
  progress = { ...progress, ...next };
  for (const listener of listeners) listener();
}

export function subscribeToDownloads(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDownloadProgress(): DownloadProgress {
  return progress;
}

/** Close the message about a choice that didn't save. */
export function dismissChoiceError(): void {
  publish({ choiceError: null });
}

/** Back to the start, for a sign-out and between tests. */
export function resetDownloadProgress(): void {
  controller?.abort();
  controller = null;
  rerun = null;
  progress = {
    running: false,
    files: new Map(),
    failed: new Set(),
    revision: 0,
    choiceError: null,
  };
  for (const listener of listeners) listener();
}

function setFileProgress(patternId: number, fraction: number | null): void {
  const files = new Map(progress.files);
  if (fraction === null) files.delete(patternId);
  else files.set(patternId, Math.min(1, Math.max(0, fraction)));
  publish({ files });
}

let controller: AbortController | null = null;
let rerun: number | null = null;

/**
 * Start a download pass for this account, or, if one is running, run another
 * straight after it so a choice made mid-pass is never missed.
 */
export function requestOfflineSync(ownerId: number): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  if (controller) {
    rerun = ownerId;
    return Promise.resolve();
  }
  const current = new AbortController();
  controller = current;
  publish({ running: true });
  return syncOfflineDownloads(ownerId, current.signal)
    .catch(() => undefined)
    .finally(() => {
      if (controller !== current) return;
      controller = null;
      publish({ running: false, files: new Map(), revision: progress.revision + 1 });
      const next = rerun;
      rerun = null;
      if (next !== null && !current.signal.aborted) void requestOfflineSync(next);
    });
}

/**
 * Turn "Make available offline" on or off on her account, then download or delete
 * on this device to match. Needs a connection: the choice lives on the server.
 */
export async function chooseOffline(
  ownerId: number,
  choice: Pick<OfflineChoice, "kind" | "itemId">,
  chosen: boolean,
): Promise<void> {
  try {
    await saveChoiceOnAccount(choice, chosen);
    publish({ choiceError: null });
  } catch (error) {
    publish({
      choiceError: `${chosen ? "Couldn’t make it available offline." : "Couldn’t remove the download."} ${errorMessage(error)}`,
    });
    return;
  }
  await setOfflineChoice(ownerId, choice.kind, choice.itemId, chosen, offlineWriteGeneration());
  publish({ revision: progress.revision + 1 });
  if (!chosen) {
    await pruneUnchosen(ownerId, offlineWriteGeneration());
    publish({ revision: progress.revision + 1 });
  }
  await requestOfflineSync(ownerId);
}

/** A 409 means another device already made the same change, which is what she wants. */
async function saveChoiceOnAccount(
  { kind, itemId }: Pick<OfflineChoice, "kind" | "itemId">,
  chosen: boolean,
): Promise<void> {
  try {
    if (kind === "file") {
      const params = { path: { pattern_id: itemId } };
      unwrap(
        chosen
          ? await api.POST("/api/v1/patterns/{pattern_id}/make-available-offline", { params })
          : await api.POST("/api/v1/patterns/{pattern_id}/remove-download", { params }),
      );
    } else {
      const params = { path: { project_id: itemId } };
      unwrap(
        chosen
          ? await api.POST("/api/v1/projects/{project_id}/make-available-offline", { params })
          : await api.POST("/api/v1/projects/{project_id}/remove-download", { params }),
      );
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return;
    throw error;
  }
}

/**
 * Make this device's copy of the list match her account: what she chose on another
 * device is added, and what she removed anywhere is dropped.
 */
async function mirrorAccountChoices(
  ownerId: number,
  signal: AbortSignal,
  generation: number,
): Promise<void> {
  const files = await allPages<Pattern>(
    async (page) =>
      unwrap(
        await api.GET("/api/v1/patterns", {
          params: { query: { available_offline: true, page, page_size: PAGE_SIZE } },
          signal,
        }),
      ),
    "offline files",
  );
  const projects = await allPages<OwnProject>(
    async (page) =>
      unwrap(
        await api.GET("/api/v1/projects", {
          params: { query: { available_offline: true, page, page_size: PAGE_SIZE } },
          signal,
        }),
      ),
    "offline projects",
  );
  const onAccount = new Set([
    ...files.map((file) => `file:${String(file.id)}`),
    ...projects.map((project) => `project:${String(project.id)}`),
  ]);
  const onDevice = await listOfflineChoices(ownerId);
  const here = new Set(onDevice.map((c) => `${c.kind}:${String(c.itemId)}`));
  for (const choice of onDevice) {
    if (!onAccount.has(`${choice.kind}:${String(choice.itemId)}`)) {
      await setOfflineChoice(ownerId, choice.kind, choice.itemId, false, generation);
    }
  }
  for (const file of files) {
    if (!here.has(`file:${String(file.id)}`)) {
      await setOfflineChoice(ownerId, "file", file.id, true, generation);
    }
  }
  for (const project of projects) {
    if (!here.has(`project:${String(project.id)}`)) {
      await setOfflineChoice(ownerId, "project", project.id, true, generation);
    }
  }
}

/**
 * Delete every saved file and project that no choice asks for. Reads only this
 * device, so it is safe offline and after a failed download pass.
 */
async function pruneUnchosen(ownerId: number, generation: number): Promise<void> {
  const choices = await listOfflineChoices(ownerId);
  const chosenProjects = new Set(choices.filter((c) => c.kind === "project").map((c) => c.itemId));
  await pruneOfflineProjects(ownerId, chosenProjects, generation);
  const wanted = new Set(choices.filter((c) => c.kind === "file").map((c) => c.itemId));
  for (const saved of await listOfflineProjects(ownerId)) {
    for (const file of saved.files) wanted.add(file.pattern_id);
  }
  await pruneOfflinePatterns(ownerId, wanted, generation);
}

async function allPages<T>(
  load: (page: number) => Promise<{ items: T[]; total: number }>,
  what: string,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const response = await load(page);
    items.push(...response.items);
    if (items.length >= response.total) return items;
    if (response.items.length === 0) throw new Error(`Incomplete ${what} list.`);
  }
}

/** A chosen project and every folder inside it, read completely or not at all. */
async function readProjectTree(
  ownerId: number,
  chosenId: number,
  signal: AbortSignal,
): Promise<SavedProject[]> {
  const records: SavedProject[] = [];
  const savedAt = new Date().toISOString();
  const queue = [chosenId];
  const seen = new Set<number>();
  while (queue.length) {
    const projectId = queue.shift();
    if (projectId === undefined || seen.has(projectId)) continue;
    seen.add(projectId);
    const path = { project_id: projectId };
    const project = unwrap(
      await api.GET("/api/v1/projects/{project_id}", { params: { path }, signal }),
    );
    const folders = await allPages<OwnProject>(
      async (page) =>
        unwrap(
          await api.GET("/api/v1/projects/{project_id}/projects", {
            params: { path, query: { page, page_size: PAGE_SIZE, sort: "name" } },
            signal,
          }),
        ),
      "folders",
    );
    const files = await allPages<FiledPattern>(
      async (page) =>
        unwrap(
          await api.GET("/api/v1/projects/{project_id}/patterns", {
            params: { path, query: { page, page_size: PAGE_SIZE, sort: "created_at" } },
            signal,
          }),
        ),
      "files",
    );
    const steps = await allPages<ChecklistStep>(
      async (page) =>
        unwrap(
          await api.GET("/api/v1/projects/{project_id}/checklist-steps", {
            params: { path, query: { page, page_size: PAGE_SIZE, sort: "position" } },
            signal,
          }),
        ),
      "checklist",
    );
    records.push({ ownerId, projectId, chosenId, project, folders, files, steps, savedAt });
    queue.push(...folders.map((folder) => folder.id));
  }
  return records;
}

/** The file's notes and its projects, so it reads the same offline as online. */
async function readFileDetails(
  patternId: number,
  signal: AbortSignal,
): Promise<{ notes: Note[]; projects: Project[] }> {
  const path = { pattern_id: patternId };
  const notes = await allPages<Note>(
    async (page) =>
      unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/notes", {
          params: { path, query: { page, page_size: PAGE_SIZE, sort: "created_at" } },
          signal,
        }),
      ),
    "notes",
  );
  const projects = await allPages<Project>(
    async (page) =>
      unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/projects", {
          params: { path, query: { page, page_size: PAGE_SIZE, sort: "created_at" } },
          signal,
        }),
      ),
    "projects",
  );
  return { notes, projects };
}

/** Download a PDF, reporting each chunk so the ring fills as it arrives. */
async function downloadPdf(pattern: Pattern, signal: AbortSignal): Promise<Blob> {
  const result = await api.GET("/api/v1/patterns/{pattern_id}/file", {
    params: { path: { pattern_id: pattern.id } },
    parseAs: "stream",
    signal,
  });
  const body = unwrap(result);
  if (!body) throw new Error("The file came back empty.");
  const total = pattern.file_size_bytes;
  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    if (total > 0) setFileProgress(pattern.id, received / total);
  }
  const pdf = new Blob(chunks as BlobPart[], { type: "application/pdf" });
  if (pdf.size !== total) throw new Error("Incomplete PDF download.");
  return pdf;
}

const isGone = (error: unknown) =>
  error instanceof ApiError && (error.status === 404 || error.status === 410);
const isDenied = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

/** One pass: refresh what she chose from the server, then delete what nobody chose. */
async function syncOfflineDownloads(ownerId: number, signal: AbortSignal): Promise<void> {
  const generation = offlineWriteGeneration();
  const stillCurrent = () => !signal.aborted && generation === offlineWriteGeneration();
  if (!navigator.onLine) {
    await pruneUnchosen(ownerId, generation);
    return;
  }
  try {
    await mirrorAccountChoices(ownerId, signal, generation);
  } catch (error) {
    // Signed out: stop. Anything else: carry on with the list this device has.
    if (isDenied(error) || !stillCurrent()) return;
  }
  if (!stillCurrent()) return;
  const choices = await listOfflineChoices(ownerId);

  // 1. Projects: what is in each one now. A project that is gone stops being chosen;
  //    one that failed to load keeps its last download.
  for (const choice of choices.filter((c) => c.kind === "project")) {
    if (!stillCurrent()) return;
    try {
      const records = await readProjectTree(ownerId, choice.itemId, signal);
      await saveOfflineProjects(ownerId, choice.itemId, records, generation);
    } catch (error) {
      if (isDenied(error)) return;
      if (isGone(error))
        await setOfflineChoice(ownerId, "project", choice.itemId, false, generation);
    }
  }
  if (!stillCurrent()) return;
  // Forget projects that are gone before working out which files are wanted.
  await pruneUnchosen(ownerId, generation);
  publish({ revision: progress.revision + 1 });

  // 2. Files: every file she chose, plus every file in a chosen project.
  const fileChoices = new Set(choices.filter((c) => c.kind === "file").map((c) => c.itemId));
  const wanted = new Set(fileChoices);
  for (const saved of await listOfflineProjects(ownerId)) {
    for (const file of saved.files) wanted.add(file.pattern_id);
  }
  const failed = new Set<number>();
  for (const patternId of wanted) {
    if (!stillCurrent()) return;
    try {
      const pattern = unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}", {
          params: { path: { pattern_id: patternId } },
          signal,
        }),
      );
      const cached = await getOfflinePattern(ownerId, patternId);
      // A changed file changes file_revision; edits to the title or notes do not,
      // so those refresh without downloading the PDF again.
      const sameFile = Boolean(
        cached &&
        pattern.file_revision &&
        cached.fileRevision === pattern.file_revision &&
        cached.pdf.size === pattern.file_size_bytes,
      );
      if (!sameFile) setFileProgress(patternId, 0);
      const pdf = sameFile && cached ? cached.pdf : await downloadPdf(pattern, signal);
      const { notes, projects } = await readFileDetails(patternId, signal);
      if (!stillCurrent()) return;
      await saveOfflinePattern(ownerId, pattern, pdf, notes, projects, generation);
      publish({ revision: progress.revision + 1 });
    } catch (error) {
      if (!stillCurrent() || isDenied(error)) return;
      if (isGone(error)) {
        if (fileChoices.has(patternId)) {
          await setOfflineChoice(ownerId, "file", patternId, false, generation);
        }
      } else {
        // Out of space, a dropped connection, a server error: keep any older copy.
        failed.add(patternId);
      }
    } finally {
      setFileProgress(patternId, null);
    }
  }
  if (!stillCurrent()) return;
  publish({ failed });

  // 3. Delete copies nothing asks for any more, now the lists are complete.
  await pruneUnchosen(ownerId, generation);
}
