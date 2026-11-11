import type { Note, Pattern, Project, User } from "../api/client";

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
    const request = indexedDB.open(DATABASE, 2);
    request.onupgradeneeded = () => {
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
        }
        store.put({ key: SESSION_KEY, user } satisfies OfflineReaderSession);
      };
    },
    SESSION_STORE,
    [STORE, CATALOG_STORE],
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
    },
    STORE,
    [CATALOG_STORE, SESSION_STORE],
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
