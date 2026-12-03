import type { Note, Pattern, Project, User } from "../api/client";
import {
  clearOfflinePatterns,
  getOfflinePattern,
  getOfflineUser,
  listOfflineChoices,
  listOfflinePatterns,
  listOfflineProjects,
  offlineWriteGeneration,
  pruneOfflinePatterns,
  pruneOfflineProjects,
  rememberOfflineUser,
  revokeOfflineWrites,
  saveOfflinePattern,
  saveOfflineProjects,
  setOfflineChoice,
  type SavedProject,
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
    available_offline: false,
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
  private readonly keyPaths = new Map<string, string | string[]>();
  private readonly database: IDBDatabase;
  /** The schema version on "disk"; 0 means the database was never created. */
  version = 0;
  openFailure: "none" | "blocked" | "error" = "none";
  transactionFailure = false;

  constructor() {
    const createStore = (name: string, options: { keyPath: string | string[] }): IDBObjectStore => {
      this.stores.set(name, new Map());
      this.keyPaths.set(name, options.keyPath);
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

  /** Put records straight into a store, as an older version of the app left them. */
  seed(name: string, keyPath: string | string[], records: Record<string, unknown>[]): void {
    if (!this.stores.has(name)) {
      this.stores.set(name, new Map());
      this.keyPaths.set(name, keyPath);
    }
    for (const record of records) {
      this.stores.get(name)?.set(JSON.stringify(keyOf(keyPath, record)), record);
    }
  }

  open(_name: string, version: number): IDBOpenDBRequest {
    const request = {
      result: this.database,
      transaction: null as IDBTransaction | null,
      error: null as DOMException | null,
      onupgradeneeded: null as ((event: { oldVersion: number }) => void) | null,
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
      if (version > this.version) {
        const oldVersion = this.version;
        this.version = version;
        request.transaction = this.makeTransaction([]);
        request.onupgradeneeded?.({ oldVersion });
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
        const keyPath = this.keyPaths.get(name) ?? "key";
        const inRange = (record: unknown, range?: IDBKeyRange) => {
          if (!range) return true;
          const bounds = range as unknown as { lower: unknown; upper: unknown };
          const key = keyOf(keyPath, record as Record<string, unknown>);
          return compareKeys(key, bounds.lower) >= 0 && compareKeys(key, bounds.upper) <= 0;
        };
        return {
          get: (key: IDBValidKey) => enqueue(() => records.get(JSON.stringify(key))),
          put: (record: unknown) =>
            enqueue(() => {
              const key = keyOf(keyPath, record as Record<string, unknown>);
              records.set(JSON.stringify(key), record);
              return key;
            }),
          delete: (key: IDBValidKey) =>
            enqueue(() => {
              records.delete(JSON.stringify(key));
              return undefined;
            }),
          clear: () =>
            enqueue(() => {
              records.clear();
              return undefined;
            }),
          // Like a browser, results come back in key order.
          getAll: (range?: IDBKeyRange) =>
            enqueue(() =>
              Array.from(records.entries())
                .sort(([left], [right]) =>
                  compareKeys(JSON.parse(left) as unknown, JSON.parse(right) as unknown),
                )
                .map(([, record]) => record)
                .filter((record) => inRange(record, range)),
            ),
          openCursor: (range?: IDBKeyRange) => {
            const entries = Array.from(records.entries())
              .filter(([, record]) => inRange(record, range))
              .sort(([left], [right]) =>
                compareKeys(JSON.parse(left) as unknown, JSON.parse(right) as unknown),
              );
            let index = 0;
            // The one request the caller holds; each continue() reports back through it.
            const holder: { request?: { result: unknown; onsuccess: (() => void) | null } } = {};
            const step = (): IDBRequest =>
              enqueue(() => {
                const entry = entries[index];
                if (!entry) return null;
                return {
                  value: entry[1],
                  delete: () => records.delete(entry[0]),
                  continue: () => {
                    index += 1;
                    const next = step();
                    next.onsuccess = () => {
                      const request = holder.request;
                      if (!request) return;
                      request.result = next.result;
                      request.onsuccess?.();
                    };
                  },
                };
              });
            const request = step();
            holder.request = request as unknown as typeof holder.request;
            return request;
          },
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

/** A record's key, read from its store's keyPath like a browser does. */
function keyOf(keyPath: string | string[], record: Record<string, unknown>): unknown {
  return Array.isArray(keyPath) ? keyPath.map((part) => record[part]) : record[keyPath];
}

/** IndexedDB key order: numbers, then strings, then arrays compared item by item. */
function compareKeys(left: unknown, right: unknown): number {
  const rank = (key: unknown) => (Array.isArray(key) ? 2 : typeof key === "string" ? 1 : 0);
  if (rank(left) !== rank(right)) return rank(left) - rank(right);
  if (Array.isArray(left) && Array.isArray(right)) {
    for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
      const order = compareKeys(left[index], right[index]);
      if (order !== 0) return order;
    }
    return left.length - right.length;
  }
  return left === right ? 0 : (left as number | string) < (right as number | string) ? -1 : 1;
}

let database: MemoryIndexedDB;

beforeEach(() => {
  database = new MemoryIndexedDB();
  vi.stubGlobal("indexedDB", database);
  vi.stubGlobal("IDBKeyRange", {
    bound: (lower: unknown, upper: unknown) => ({ lower, upper }),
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

function savedProject(ownerId: number, projectId: number, chosenId: number): SavedProject {
  return {
    ownerId,
    projectId,
    chosenId,
    project: {
      id: projectId,
      name: `Project ${String(projectId)}`,
      parent_id: projectId === chosenId ? null : chosenId,
      pattern_count: 1,
      folder_count: 0,
      steps_done: 0,
      steps_total: 0,
      available_offline: true,
      created_at: "2026-10-01T12:00:00Z",
      deleted_at: null,
      purge_at: null,
      path: [],
    },
    folders: [],
    files: [],
    savedAt: "2026-12-01T12:00:00Z",
  };
}

describe("what she chose to keep offline (Sprint 4 items 7 and 8)", () => {
  it("remembers chosen projects and files per account, and forgets one turned off", async () => {
    await setOfflineChoice(1, "project", 5, true, offlineWriteGeneration());
    await setOfflineChoice(1, "file", 8, true, offlineWriteGeneration());
    await setOfflineChoice(2, "file", 8, true, offlineWriteGeneration());

    const mine = await listOfflineChoices(1);
    expect(mine.map(({ kind, itemId }) => [kind, itemId])).toEqual([
      ["file", 8],
      ["project", 5],
    ]);

    await setOfflineChoice(1, "file", 8, false, offlineWriteGeneration());
    expect((await listOfflineChoices(1)).map((choice) => choice.itemId)).toEqual([5]);
    expect((await listOfflineChoices(2)).map((choice) => choice.itemId)).toEqual([8]);
  });

  it("ignores a choice made after sign-out revoked writes", async () => {
    const stale = offlineWriteGeneration();
    revokeOfflineWrites();
    await setOfflineChoice(1, "file", 8, true, stale);

    expect(await listOfflineChoices(1)).toEqual([]);
  });

  it("replaces only the folders downloaded under the same chosen project", async () => {
    await saveOfflineProjects(
      1,
      5,
      [savedProject(1, 5, 5), savedProject(1, 6, 5)],
      offlineWriteGeneration(),
    );
    await saveOfflineProjects(1, 9, [savedProject(1, 9, 9)], offlineWriteGeneration());
    // Folder 6 left project 5 since the last download.
    await saveOfflineProjects(1, 5, [savedProject(1, 5, 5)], offlineWriteGeneration());

    const ids = (await listOfflineProjects(1)).map((record) => record.projectId);
    expect(ids).toEqual([5, 9]);
  });

  it("prunes downloaded projects and files that nothing keeps any more", async () => {
    await saveOfflineProjects(1, 5, [savedProject(1, 5, 5)], offlineWriteGeneration());
    await saveOfflineProjects(1, 9, [savedProject(1, 9, 9)], offlineWriteGeneration());
    await saveOfflinePattern(1, pattern(8, "Kept"), PDF, [], [], offlineWriteGeneration());
    await saveOfflinePattern(1, pattern(12, "Gone"), PDF, [], [], offlineWriteGeneration());

    await pruneOfflineProjects(1, new Set([9]), offlineWriteGeneration());
    await pruneOfflinePatterns(1, new Set([8]), offlineWriteGeneration());

    expect((await listOfflineProjects(1)).map((record) => record.projectId)).toEqual([9]);
    expect((await listOfflinePatterns(1)).map((item) => item.id)).toEqual([8]);
  });

  it("clears choices and downloaded projects at sign-out and when someone else signs in", async () => {
    await rememberOfflineUser(user(1), offlineWriteGeneration());
    await setOfflineChoice(1, "project", 5, true, offlineWriteGeneration());
    await saveOfflineProjects(1, 5, [savedProject(1, 5, 5)], offlineWriteGeneration());
    await rememberOfflineUser(user(2), offlineWriteGeneration());

    expect(await listOfflineChoices(1)).toEqual([]);
    expect(await listOfflineProjects(1)).toEqual([]);

    await setOfflineChoice(2, "file", 8, true, offlineWriteGeneration());
    await clearOfflinePatterns();
    expect(await listOfflineChoices(2)).toEqual([]);
  });

  it("deletes the copies the old automatic sync saved, but keeps who is signed in", async () => {
    database.version = 2;
    database.seed(
      "saved-patterns",
      ["ownerId", "patternId"],
      [{ ownerId: 1, patternId: 8, pattern: pattern(8, "Auto-saved") }],
    );
    database.seed(
      "saved-pattern-metadata",
      ["ownerId", "patternId"],
      [{ ownerId: 1, patternId: 8, pattern: pattern(8, "Auto-saved") }],
    );
    database.seed("offline-reader", "key", [{ key: "current", user: user(1) }]);

    expect(await listOfflinePatterns(1)).toEqual([]);
    expect(await getOfflinePattern(1, 8)).toBeUndefined();
    expect(await getOfflineUser()).toEqual(user(1));
    expect(database.version).toBe(3);
  });
});
