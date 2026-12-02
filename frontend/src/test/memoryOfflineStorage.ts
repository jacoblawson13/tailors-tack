/**
 * An in-memory stand-in for src/lib/offlineStorage, for tests that exercise
 * offline downloads through the UI or the download pass. jsdom has no IndexedDB;
 * the real storage module has its own tests against a fake IndexedDB.
 *
 * Use with: vi.mock("../lib/offlineStorage", () => import("../test/memoryOfflineStorage"));
 */
import type { Note, Pattern, Project, User } from "../api/client";
import type {
  OfflineChoice,
  OfflineChoiceKind,
  SavedPattern,
  SavedProject,
} from "../lib/offlineStorage";

export const device = {
  choices: new Map<string, OfflineChoice>(),
  patterns: new Map<number, SavedPattern>(),
  projects: new Map<number, SavedProject>(),
  user: undefined as User | undefined,
  generation: 0,
};

export function resetDevice(): void {
  device.choices.clear();
  device.patterns.clear();
  device.projects.clear();
  device.user = undefined;
  device.generation = 0;
}

export const offlineWriteGeneration = () => device.generation;

export function revokeOfflineWrites(): void {
  device.generation += 1;
}

export function listOfflineChoices(ownerId: number): Promise<OfflineChoice[]> {
  return Promise.resolve([...device.choices.values()].filter((c) => c.ownerId === ownerId));
}

export function setOfflineChoice(
  ownerId: number,
  kind: OfflineChoiceKind,
  itemId: number,
  chosen: boolean,
  generation: number,
): Promise<void> {
  if (generation !== device.generation) return Promise.resolve();
  const key = `${kind}:${String(itemId)}`;
  if (chosen) device.choices.set(key, { ownerId, kind, itemId, chosenAt: "now" });
  else device.choices.delete(key);
  return Promise.resolve();
}

export function getOfflinePattern(
  _ownerId: number,
  patternId: number,
): Promise<SavedPattern | undefined> {
  return Promise.resolve(device.patterns.get(patternId));
}

export function listOfflinePatterns(): Promise<Pattern[]> {
  return Promise.resolve([...device.patterns.values()].map((saved) => saved.pattern));
}

export function saveOfflinePattern(
  ownerId: number,
  pattern: Pattern,
  pdf: Blob,
  notes: Note[],
  projects: Project[],
  generation: number,
): Promise<void> {
  if (generation !== device.generation) return Promise.resolve();
  device.patterns.set(pattern.id, {
    ownerId,
    patternId: pattern.id,
    pattern,
    pdf,
    notes,
    projects,
    savedAt: "now",
    fileRevision: pattern.file_revision ?? undefined,
  });
  return Promise.resolve();
}

export function pruneOfflinePatterns(_ownerId: number, keep: ReadonlySet<number>): Promise<void> {
  for (const id of [...device.patterns.keys()]) if (!keep.has(id)) device.patterns.delete(id);
  return Promise.resolve();
}

export function listOfflineProjects(): Promise<SavedProject[]> {
  return Promise.resolve([...device.projects.values()]);
}

export function saveOfflineProjects(
  _ownerId: number,
  chosenId: number,
  records: SavedProject[],
  generation: number,
): Promise<void> {
  if (generation !== device.generation) return Promise.resolve();
  for (const [id, record] of [...device.projects]) {
    if (record.chosenId === chosenId) device.projects.delete(id);
  }
  for (const record of records) device.projects.set(record.projectId, record);
  return Promise.resolve();
}

export function pruneOfflineProjects(_ownerId: number, keep: ReadonlySet<number>): Promise<void> {
  for (const [id, record] of [...device.projects]) {
    if (!keep.has(record.chosenId)) device.projects.delete(id);
  }
  return Promise.resolve();
}

export function rememberOfflineUser(user: User): Promise<void> {
  device.user = user;
  return Promise.resolve();
}

export function getOfflineUser(): Promise<User | undefined> {
  return Promise.resolve(device.user);
}

export function clearOfflinePatterns(): Promise<void> {
  device.choices.clear();
  device.patterns.clear();
  device.projects.clear();
  device.user = undefined;
  return Promise.resolve();
}
