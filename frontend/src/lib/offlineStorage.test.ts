import type { Note, Pattern, Project, User } from "../api/client";
import {
  clearOfflinePatterns,
  getOfflinePattern,
  getOfflineUser,
  listOfflinePatterns,
  offlineWriteGeneration,
  rememberOfflineUser,
  revokeOfflineWrites,
  saveOfflinePattern,
} from "./offlineStorage";

const PDF = new Blob(["%PDF-1.4\nOffline pattern"], { type: "application/pdf" });

function pattern(id: number, title: string): Pattern {
  return {
    id,
    title,
    designer: "A Maker",
    designer_tags: ["Casual"],
    kind: "pattern",
    kind_name: null,
    original_filename: `${title}.pdf`,
    file_size_bytes: PDF.size,
    last_viewed_page: 2,
    created_at: "2026-10-01T12:00:00Z",
    deleted_at: null,
    purge_at: null,
  };
}

function user(id: number): User {
  return {
    id,
    username: `reader_${String(id)}`,
    email: `reader${String(id)}@example.com`,
    created_at: "2026-10-01T12:00:00Z",
  };
}

function note(patternId: number): Note {
  return {
    id: 15,
    pattern_id: patternId,
    project_id: null,
    origin_project_name: null,
    page_number: 2,
    body: "Check the seam allowance before cutting.",
    created_at: "2026-10-01T12:00:00Z",
  };
}

function project(patternId: number): Project {
  return {
    id: 18,
    pattern_id: patternId,
    name: "Winter jacket",
    size: "M",
    material_notes: "Wool",
    materials: [],
    created_at: "2026-10-01T12:00:00Z",
  };
}

/**
 * A deliberately narrow implementation of the browser's IndexedDB boundary.
 * The code under test is never mocked. Requests fire asynchronously, and a
 * transaction completes only after its requests and their success callbacks.
 * Browser-specific IndexedDB integration is also covered by the Playwright tests.
 */
class MemoryIndexedDB {
  private readonly stores = new Map<string, Map<string, unknown>>();
  private readonly database: IDBDatabase;
  openFailure: "none" | "blocked" | "error" = "none";
  transactionFailure = false;

  constructor() {
    const createStore = (name: string): IDBObjectStore => {
      this.stores.set(name, new Map());
      return {} as IDBObjectStore;
    };
    this.database = {
      objectStoreNames: {
        contains: (name: string) => this.stores.has(name),
      },
      createObjectStore: createStore,
      transaction: (names: string[] | string) => {
        if (this.transactionFailure) throw new Error("Storage transactions are unavailable.");
        return this.makeTransaction(Array.isArray(names) ? names : [names]);
      },
      close: () => {
        // Closing a connection does not erase the shared in-memory database.
      },
    } as unknown as IDBDatabase;
  }

  open(): IDBOpenDBRequest {
    const request = {
      result: this.database,
      transaction: null as IDBTransaction | null,
      error: null as DOMException | null,
      onupgradeneeded: null as (() => void) | null,
      onsuccess: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onblocked: null as (() => void) | null,
    };
    queueMicrotask(() => {
      if (this.openFailure === "blocked") {
        request.onblocked?.();
        return;
      }
      if (this.openFailure === "error") {
        request.onerror?.();
        return;
      }
      if (this.stores.size === 0) {
        request.transaction = this.makeTransaction([]);
        request.onupgradeneeded?.();
      }
      queueMicrotask(() => {
        request.onsuccess?.();
      });
    });
    return request as unknown as IDBOpenDBRequest;
  }

  private makeTransaction(names: string[]): IDBTransaction {
    let pending = 0;
    let completed = false;
    const transaction = {
      error: null,
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
      objectStore: (name: string): IDBObjectStore => {
        if (names.length > 0 && !names.includes(name)) {
          throw new Error(`Store ${name} was not part of this transaction.`);
        }
        const records = this.stores.get(name);
        if (!records) throw new Error(`Store ${name} does not exist.`);
        const enqueue = <T>(operation: () => T): IDBRequest<T> => {
          const request = {
            result: undefined as T,
            error: null as DOMException | null,
            onsuccess: null as (() => void) | null,
            onerror: null as (() => void) | null,
          };
          pending += 1;
          queueMicrotask(() => {
            try {
              request.result = operation();
              request.onsuccess?.();
            } catch (error) {
              request.error = new DOMException(String(error), "UnknownError");
              request.onerror?.();
              transaction.onerror?.();
            } finally {
              pending -= 1;
              queueMicrotask(() => {
                if (pending === 0 && !completed) {
                  completed = true;
                  transaction.oncomplete?.();
                }
              });
            }
          });
          return request as unknown as IDBRequest<T>;
        };
        return {
          get: (key: IDBValidKey) => enqueue(() => records.get(JSON.stringify(key))),
          put: (record: unknown) =>
            enqueue(() => {
              const item = record as { key?: string; ownerId?: number; patternId?: number };
              const key = item.key ?? [item.ownerId, item.patternId];
              records.set(JSON.stringify(key), record);
              return key;
            }),
          clear: () =>
            enqueue(() => {
              records.clear();
              return undefined;
            }),
          getAll: (range: IDBKeyRange) =>
            enqueue(() => {
              const bounds = range as unknown as {
                lower: [number, number];
                upper: [number, number];
              };
              return Array.from(records.values()).filter((record) => {
                const entry = record as { ownerId: number; patternId: number };
                return (
                  entry.ownerId === bounds.lower[0] &&
                  entry.patternId >= bounds.lower[1] &&
                  entry.patternId <= bounds.upper[1]
                );
              });
            }),
          openCursor: () => enqueue(() => null),
        } as unknown as IDBObjectStore;
      },
    };
    // Browsers also commit empty transactions (for example, a revoked write).
    queueMicrotask(() => {
      if (pending === 0 && !completed) {
        completed = true;
        transaction.oncomplete?.();
      }
    });
    return transaction as unknown as IDBTransaction;
  }
}

let database: MemoryIndexedDB;

beforeEach(() => {
  database = new MemoryIndexedDB();
  vi.stubGlobal("indexedDB", database);
  vi.stubGlobal("IDBKeyRange", {
    bound: (lower: [number, number], upper: [number, number]) => ({ lower, upper }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("offline pattern copies", () => {
  it("saves a complete PDF, notes and projects and lists only the pattern metadata", async () => {
    const saved = pattern(8, "Coat");
    const notes = [note(saved.id)];
    const projects = [project(saved.id)];

    await saveOfflinePattern(1, saved, PDF, notes, projects, offlineWriteGeneration());

    expect(await listOfflinePatterns(1)).toEqual([saved]);
    const offlineCopy = await getOfflinePattern(1, saved.id);
    expect(offlineCopy).toMatchObject({
      ownerId: 1,
      patternId: saved.id,
      pattern: saved,
      notes,
      projects,
      pdf: PDF,
    });
    expect(await offlineCopy?.pdf.text()).toBe("%PDF-1.4\nOffline pattern");
    expect(Number.isNaN(Date.parse(offlineCopy?.savedAt ?? ""))).toBe(false);
  });

  it("returns no copy for a missing pattern or a different account", async () => {
    await saveOfflinePattern(1, pattern(8, "Coat"), PDF, [], [], offlineWriteGeneration());

    expect(await getOfflinePattern(1, 999)).toBeUndefined();
    expect(await getOfflinePattern(2, 8)).toBeUndefined();
    expect(await listOfflinePatterns(2)).toEqual([]);
  });

  it("keeps the same pattern ID belonging to two accounts separate", async () => {
    await saveOfflinePattern(1, pattern(8, "First copy"), PDF, [], [], offlineWriteGeneration());
    await saveOfflinePattern(2, pattern(8, "Second copy"), PDF, [], [], offlineWriteGeneration());

    expect((await getOfflinePattern(1, 8))?.pattern.title).toBe("First copy");
    expect((await getOfflinePattern(2, 8))?.pattern.title).toBe("Second copy");
    expect((await listOfflinePatterns(2)).map((item) => item.title)).toEqual(["Second copy"]);
  });

  it("updates an existing offline copy rather than duplicating it", async () => {
    await saveOfflinePattern(1, pattern(8, "Original"), PDF, [], [], offlineWriteGeneration());
    const updated = pattern(8, "Updated");
    await saveOfflinePattern(1, updated, PDF, [note(8)], [], offlineWriteGeneration());

    expect(await listOfflinePatterns(1)).toEqual([updated]);
    expect((await getOfflinePattern(1, 8))?.notes).toEqual([note(8)]);
  });

  it("ignores a save revoked before it starts", async () => {
    const oldGeneration = offlineWriteGeneration();
    revokeOfflineWrites();

    await saveOfflinePattern(1, pattern(8, "Too late"), PDF, [], [], oldGeneration);

    expect(await getOfflinePattern(1, 8)).toBeUndefined();
  });

  it("revokes a download while the database is still opening", async () => {
    const pendingSave = saveOfflinePattern(
      1,
      pattern(8, "No longer permitted"),
      PDF,
      [],
      [],
      offlineWriteGeneration(),
    );
    revokeOfflineWrites();
    await pendingSave;

    expect(await getOfflinePattern(1, 8)).toBeUndefined();
  });
});

describe("offline reader identity and privacy", () => {
  it("remembers a verified user without saving authentication credentials", async () => {
    const reader = user(1);
    await rememberOfflineUser(reader, offlineWriteGeneration());

    expect(await getOfflineUser()).toEqual(reader);
  });

  it("keeps copies if the same verified account signs in again", async () => {
    await rememberOfflineUser(user(1), offlineWriteGeneration());
    await saveOfflinePattern(1, pattern(8, "Coat"), PDF, [], [], offlineWriteGeneration());
    await rememberOfflineUser(user(1), offlineWriteGeneration());

    expect((await getOfflinePattern(1, 8))?.pattern.title).toBe("Coat");
  });

  it("clears the previous account's PDFs and catalog when someone else signs in", async () => {
    await rememberOfflineUser(user(1), offlineWriteGeneration());
    await saveOfflinePattern(1, pattern(8, "Private"), PDF, [], [], offlineWriteGeneration());
    await rememberOfflineUser(user(2), offlineWriteGeneration());

    expect(await getOfflineUser()).toEqual(user(2));
    expect(await getOfflinePattern(1, 8)).toBeUndefined();
    expect(await listOfflinePatterns(1)).toEqual([]);
  });

  it("clears the saved PDF, catalog and identity together at sign-out", async () => {
    await rememberOfflineUser(user(1), offlineWriteGeneration());
    await saveOfflinePattern(1, pattern(8, "Private"), PDF, [], [], offlineWriteGeneration());

    await clearOfflinePatterns();

    expect(await getOfflineUser()).toBeUndefined();
    expect(await listOfflinePatterns(1)).toEqual([]);
    expect(await getOfflinePattern(1, 8)).toBeUndefined();
  });

  it("will not remember a user if sign-out revokes the in-flight operation", async () => {
    const operation = rememberOfflineUser(user(1), offlineWriteGeneration());
    revokeOfflineWrites();
    await operation;

    expect(await getOfflineUser()).toBeUndefined();
  });

  it("ignores an already stale request to remember a reader", async () => {
    const oldGeneration = offlineWriteGeneration();
    revokeOfflineWrites();
    await rememberOfflineUser(user(1), oldGeneration);

    expect(await getOfflineUser()).toBeUndefined();
  });
});

describe("offline storage failures", () => {
  it("degrades safely when IndexedDB is not available", async () => {
    vi.stubGlobal("indexedDB", undefined);

    expect(await getOfflineUser()).toBeUndefined();
    expect(await listOfflinePatterns(1)).toEqual([]);
    await expect(rememberOfflineUser(user(1), offlineWriteGeneration())).resolves.toBeUndefined();
    await expect(clearOfflinePatterns()).resolves.toBeUndefined();
  });

  it("reports a blocked database rather than hanging", async () => {
    database.openFailure = "blocked";

    await expect(getOfflinePattern(1, 8)).rejects.toThrow("busy in another tab");
  });

  it("reports a database-opening failure", async () => {
    database.openFailure = "error";

    await expect(getOfflinePattern(1, 8)).rejects.toThrow("Could not open offline storage");
  });

  it("propagates transaction-start failures instead of reporting a successful save", async () => {
    database.transactionFailure = true;

    await expect(
      saveOfflinePattern(1, pattern(8, "Coat"), PDF, [], [], offlineWriteGeneration()),
    ).rejects.toThrow("Storage transactions are unavailable");
  });
});
