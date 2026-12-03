import type {
  ChecklistStep,
  FiledPattern,
  Note,
  OwnProject,
  Pattern,
  Project,
  User,
} from "../api/client";

/** A complete, read-only offline copy. Never store a partly downloaded PDF or notes list. */
export interface SavedPattern {
  ownerId: number;
  patternId: number;
  pattern: Pattern;
  pdf: Blob;
  notes: Note[];
  /** Missing on copies saved before projects existed: read as none. */
  projects?: Project[];
  savedAt: string;
  /** Older snapshots have none and are refreshed once on the next sync. */
  fileRevision?: string;
}

const DATABASE = "tailors-tac-offline";
const STORE = "saved-patterns";
const CATALOG_STORE = "saved-pattern-metadata";
const SESSION_STORE = "offline-reader";
const SESSION_KEY = "current";
/** What she chose to keep on this device: whole projects and single files. */
const CHOICE_STORE = "offline-choices";
/** Read-only copies of downloaded projects. */
const PROJECT_STORE = "saved-projects";
const DATABASE_VERSION = 3;

export type OfflineChoiceKind = "project" | "file";

/** One "Make available offline" she turned on. */
export interface OfflineChoice {
  ownerId: number;
  kind: OfflineChoiceKind;
  itemId: number;
  chosenAt: string;
}

/** A downloaded project, as it was when last downloaded. */
export interface SavedProject {
  ownerId: number;
  projectId: number;
  /**
   * The project she chose: its own id. A copy saved before folders were removed
   * (Sprint 4 item 4) may name the project it was inside; the next sync replaces it.
   */
  chosenId: number;
  project: OwnProject;
  files: FiledPattern[];
  /** Missing on downloads saved before checklists: shown as "reconnect to see it". */
  steps?: ChecklistStep[];
  savedAt: string;
}

interface OfflineReaderSession {
  key: string;
  user: User;
}

interface SavedPatternMetadata {
  ownerId: number;
  patternId: number;
  pattern: Pattern;
}
// A sign-out revokes snapshots still being downloaded in other async tasks.
let writeGeneration = 0;

export function offlineWriteGeneration(): number {
  return writeGeneration;
}

export function revokeOfflineWrites(): void {
  writeGeneration += 1;
}

/** IndexedDB supports large PDF Blobs; localStorage does not. */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, DATABASE_VERSION);
    request.onupgradeneeded = (event) => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) {
        database.createObjectStore(STORE, { keyPath: ["ownerId", "patternId"] });
      }
      if (!database.objectStoreNames.contains(CATALOG_STORE)) {
        const metadata = database.createObjectStore(CATALOG_STORE, {
          keyPath: ["ownerId", "patternId"],
        });
        // Preserve complete Stage 2 offline copies without reading every PDF into
        // memory on each library visit.
        const cursor = request.transaction?.objectStore(STORE).openCursor();
        if (cursor) {
          cursor.onsuccess = () => {
            const item = cursor.result;
            if (!item) return;
            const saved = item.value as SavedPattern;
            metadata.put({
              ownerId: saved.ownerId,
              patternId: saved.patternId,
              pattern: saved.pattern,
            } satisfies SavedPatternMetadata);
            item.continue();
          };
        }
      }
      if (!database.objectStoreNames.contains(SESSION_STORE)) {
        database.createObjectStore(SESSION_STORE, { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains(CHOICE_STORE)) {
        database.createObjectStore(CHOICE_STORE, { keyPath: ["ownerId", "kind", "itemId"] });
      }
      if (!database.objectStoreNames.contains(PROJECT_STORE)) {
        database.createObjectStore(PROJECT_STORE, { keyPath: ["ownerId", "projectId"] });
      }
      if (event.oldVersion >= 1 && event.oldVersion < 3) {
        // Before version 3 every file was saved automatically. Downloads are now her
        // choice, so give the device its storage back; nothing was chosen yet.
        const upgrade = request.transaction;
        upgrade?.objectStore(STORE).clear();
        upgrade?.objectStore(CATALOG_STORE).clear();
      }
    };
    request.onerror = () => {
      reject(request.error ?? new Error("Could not open offline storage."));
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onblocked = () => {
      reject(new Error("Offline storage is busy in another tab."));
    };
  });
}

/** Resolves only after a transaction commits, never just when a put request succeeds. */
async function inStore<T>(
  mode: IDBTransactionMode,
  action: (
    store: IDBObjectStore,
    setResult: (value: T) => void,
    transaction: IDBTransaction,
  ) => void,
  storeName: string = STORE,
  additionalStores: string[] = [],
): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    let result: T;
    try {
      const transaction = database.transaction([storeName, ...additionalStores], mode);
      transaction.oncomplete = () => {
        database.close();
        resolve(result);
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error ?? new Error("Offline storage transaction failed."));
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error ?? new Error("Offline storage transaction was cancelled."));
      };
      action(
        transaction.objectStore(storeName),
        (value) => {
          result = value;
        },
        transaction,
      );
    } catch (error) {
      database.close();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Save the complete pattern, its notes and projects atomically, separated by account ID. */
export async function saveOfflinePattern(
  ownerId: number,
  pattern: Pattern,
  pdf: Blob,
  notes: Note[],
  projects: Project[],
  expectedGeneration: number,
): Promise<void> {
  if (expectedGeneration !== writeGeneration) return;
  const record: SavedPattern = {
    ownerId,
    patternId: pattern.id,
    pattern,
    pdf,
    notes,
    projects,
    savedAt: new Date().toISOString(),
    fileRevision: pattern.file_revision ?? undefined,
  };
  await inStore<undefined>(
    "readwrite",
    (store, _setResult, transaction) => {
      if (expectedGeneration !== writeGeneration) return;
      store.put(record);
      transaction.objectStore(CATALOG_STORE).put({
        ownerId,
        patternId: pattern.id,
        pattern,
      } satisfies SavedPatternMetadata);
    },
    STORE,
    [CATALOG_STORE],
  );
}

export async function getOfflinePattern(
  ownerId: number,
  patternId: number,
): Promise<SavedPattern | undefined> {
  return inStore<SavedPattern | undefined>("readonly", (store, setResult) => {
    const request = store.get([ownerId, patternId]);
    request.onsuccess = () => {
      setResult(request.result as SavedPattern | undefined);
    };
  });
}

/** Store only the verified identity, never a token, cookie, or password. */
export async function rememberOfflineUser(user: User, expectedGeneration: number): Promise<void> {
  if (typeof indexedDB === "undefined" || expectedGeneration !== writeGeneration) return;
  await inStore<undefined>(
    "readwrite",
    (store, _setResult, transaction) => {
      const request = store.get(SESSION_KEY);
      request.onsuccess = () => {
        if (expectedGeneration !== writeGeneration) return;
        const previous = request.result as OfflineReaderSession | undefined;
        if (previous && previous.user.id !== user.id) {
          // Someone else signed in on this browser: never retain the prior account's PDFs.
          transaction.objectStore(STORE).clear();
          transaction.objectStore(CATALOG_STORE).clear();
          transaction.objectStore(CHOICE_STORE).clear();
          transaction.objectStore(PROJECT_STORE).clear();
        }
        store.put({ key: SESSION_KEY, user } satisfies OfflineReaderSession);
      };
    },
    SESSION_STORE,
    [STORE, CATALOG_STORE, CHOICE_STORE, PROJECT_STORE],
  );
}

/** Offline use is possible only for the last successfully verified, not signed-out account. */
export async function getOfflineUser(): Promise<User | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  return inStore<User | undefined>(
    "readonly",
    (store, setResult) => {
      const request = store.get(SESSION_KEY);
      request.onsuccess = () => {
        setResult((request.result as OfflineReaderSession | undefined)?.user);
      };
    },
    SESSION_STORE,
  );
}

/** Read only pattern metadata into the library; large PDF blobs stay in IndexedDB. */
export async function listOfflinePatterns(ownerId: number): Promise<Pattern[]> {
  if (typeof indexedDB === "undefined") return [];
  return inStore<Pattern[]>(
    "readonly",
    (store, setResult) => {
      const range = IDBKeyRange.bound([ownerId, 0], [ownerId, Number.MAX_SAFE_INTEGER]);
      const request = store.getAll(range);
      request.onsuccess = () => {
        const records = request.result as SavedPatternMetadata[];
        setResult(records.map((record) => record.pattern));
      };
    },
    CATALOG_STORE,
  );
}

/** Successful sign-out and authoritative session rejection revoke all private offline access. */
export async function clearOfflinePatterns(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await inStore<undefined>(
    "readwrite",
    (store, _setResult, transaction) => {
      store.clear();
      transaction.objectStore(CATALOG_STORE).clear();
      transaction.objectStore(SESSION_STORE).clear();
      transaction.objectStore(CHOICE_STORE).clear();
      transaction.objectStore(PROJECT_STORE).clear();
    },
    STORE,
    [CATALOG_STORE, SESSION_STORE, CHOICE_STORE, PROJECT_STORE],
  );
}

/** Forget documents removed from the active server library, never another account. */
export async function pruneOfflinePatterns(
  ownerId: number,
  keepIds: ReadonlySet<number>,
  expectedGeneration: number,
): Promise<void> {
  if (expectedGeneration !== writeGeneration || typeof indexedDB === "undefined") return;
  await inStore<undefined>(
    "readwrite",
    (store, _setResult, transaction) => {
      const catalog = transaction.objectStore(CATALOG_STORE);
      const range = IDBKeyRange.bound([ownerId, 0], [ownerId, Number.MAX_SAFE_INTEGER]);
      const request = catalog.openCursor(range);
      request.onsuccess = () => {
        if (expectedGeneration !== writeGeneration) {
          transaction.abort();
          return;
        }
        const cursor = request.result;
        if (!cursor) return;
        const record = cursor.value as SavedPatternMetadata;
        if (!keepIds.has(record.patternId)) {
          cursor.delete();
          store.delete([ownerId, record.patternId]);
        }
        cursor.continue();
      };
    },
    STORE,
    [CATALOG_STORE],
  );
}

function ownerRange(ownerId: number): IDBKeyRange {
  return IDBKeyRange.bound([ownerId], [ownerId, []]);
}

/** Every project and file she chose to keep on this device. */
export async function listOfflineChoices(ownerId: number): Promise<OfflineChoice[]> {
  if (typeof indexedDB === "undefined") return [];
  return inStore<OfflineChoice[]>(
    "readonly",
    (store, setResult) => {
      const request = store.getAll(ownerRange(ownerId));
      request.onsuccess = () => {
        setResult(request.result as OfflineChoice[]);
      };
    },
    CHOICE_STORE,
  );
}

/** Turn "Make available offline" on or off for one project or file. */
export async function setOfflineChoice(
  ownerId: number,
  kind: OfflineChoiceKind,
  itemId: number,
  chosen: boolean,
  expectedGeneration: number,
): Promise<void> {
  if (expectedGeneration !== writeGeneration) return;
  await inStore<undefined>(
    "readwrite",
    (store) => {
      if (expectedGeneration !== writeGeneration) return;
      if (chosen) {
        store.put({
          ownerId,
          kind,
          itemId,
          chosenAt: new Date().toISOString(),
        } satisfies OfflineChoice);
      } else {
        store.delete([ownerId, kind, itemId]);
      }
    },
    CHOICE_STORE,
  );
}

/** Downloaded projects, for reading while offline. */
export async function listOfflineProjects(ownerId: number): Promise<SavedProject[]> {
  if (typeof indexedDB === "undefined") return [];
  return inStore<SavedProject[]>(
    "readonly",
    (store, setResult) => {
      const request = store.getAll(ownerRange(ownerId));
      request.onsuccess = () => {
        setResult(request.result as SavedProject[]);
      };
    },
    PROJECT_STORE,
  );
}

/**
 * Replace everything downloaded under one chosen project in a single step, so a
 * half-read project is never saved, and a copy of a folder that was inside it
 * before folders were removed does not linger.
 */
export async function saveOfflineProjects(
  ownerId: number,
  chosenId: number,
  records: SavedProject[],
  expectedGeneration: number,
): Promise<void> {
  if (expectedGeneration !== writeGeneration) return;
  await inStore<undefined>(
    "readwrite",
    (store, _setResult, transaction) => {
      const request = store.openCursor(ownerRange(ownerId));
      request.onsuccess = () => {
        if (expectedGeneration !== writeGeneration) {
          transaction.abort();
          return;
        }
        const cursor = request.result;
        if (cursor) {
          if ((cursor.value as SavedProject).chosenId === chosenId) cursor.delete();
          cursor.continue();
          return;
        }
        for (const record of records) store.put(record);
      };
    },
    PROJECT_STORE,
  );
}

/** Forget downloaded projects she no longer keeps, or that no longer exist. */
export async function pruneOfflineProjects(
  ownerId: number,
  keepChosenIds: ReadonlySet<number>,
  expectedGeneration: number,
): Promise<void> {
  if (expectedGeneration !== writeGeneration || typeof indexedDB === "undefined") return;
  await inStore<undefined>(
    "readwrite",
    (store) => {
      const request = store.openCursor(ownerRange(ownerId));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (!keepChosenIds.has((cursor.value as SavedProject).chosenId)) cursor.delete();
        cursor.continue();
      };
    },
    PROJECT_STORE,
  );
}
