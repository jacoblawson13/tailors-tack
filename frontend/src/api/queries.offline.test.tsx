/**
 * API-query regression coverage for offline recovery and account isolation.
 * The real TanStack Query hooks and MSW API handlers run; only IndexedDB is
 * replaced because jsdom does not implement persistent browser storage.
 */
import type { PropsWithChildren } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";

import type { Pattern, User } from "./client";
import {
  queryKeys,
  useCurrentUser,
  useNotes,
  useOfflineCopy,
  useAutomaticOfflineLibrary,
  usePattern,
  usePatternFile,
  usePatterns,
  useProjects,
} from "./queries";
import {
  clearOfflinePatterns,
  getOfflinePattern,
  getOfflineUser,
  listOfflinePatterns,
  offlineWriteGeneration,
  pruneOfflinePatterns,
  rememberOfflineUser,
  revokeOfflineWrites,
  saveOfflinePattern,
  type SavedPattern,
} from "../lib/offlineStorage";
import { fake, seedNote, seedPatterns, seedProject, seedUser } from "../test/handlers";
import { server } from "../test/server";

vi.mock("../lib/offlineStorage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/offlineStorage")>();
  return {
    ...original,
    clearOfflinePatterns: vi.fn(),
    getOfflinePattern: vi.fn(),
    getOfflineUser: vi.fn(),
    listOfflinePatterns: vi.fn(),
    pruneOfflinePatterns: vi.fn(),
    rememberOfflineUser: vi.fn(),
    revokeOfflineWrites: vi.fn(),
    saveOfflinePattern: vi.fn(),
  };
});

function renderQuery<T>(hook: () => T, user?: User) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  if (user) queryClient.setQueryData(queryKeys.currentUser, user);
  function wrapper({ children }: PropsWithChildren) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return { ...renderHook(hook, { wrapper }), queryClient };
}

function createPattern(user: User): Pattern {
  seedPatterns(1, user.id);
  const pattern = fake.patterns.at(-1);
  if (!pattern) throw new Error("Expected a seeded pattern");
  return pattern;
}

function savedCopy(
  user: User,
  pattern: Pattern,
  overrides: Partial<SavedPattern> = {},
): SavedPattern {
  return {
    ownerId: user.id,
    patternId: pattern.id,
    pattern,
    pdf: new Blob(["PDF test bytes"], { type: "application/pdf" }),
    notes: [],
    projects: [],
    savedAt: "2026-10-22T13:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // The storage functions are mocked; only this presence check needs IndexedDB.
  vi.stubGlobal("indexedDB", {});
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
  vi.mocked(getOfflinePattern).mockResolvedValue(undefined);
  vi.mocked(getOfflineUser).mockResolvedValue(undefined);
  vi.mocked(listOfflinePatterns).mockResolvedValue([]);
  vi.mocked(pruneOfflinePatterns).mockResolvedValue(undefined);
  vi.mocked(clearOfflinePatterns).mockResolvedValue(undefined);
  vi.mocked(rememberOfflineUser).mockResolvedValue(undefined);
  vi.mocked(saveOfflinePattern).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("session identity and private offline copies", () => {
  it("uses only the last verified local identity when the browser is offline", async () => {
    const user = seedUser();
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(user);
    expect(getOfflineUser).toHaveBeenCalledOnce();
    expect(rememberOfflineUser).not.toHaveBeenCalled();
  });

  it("refuses offline access when no verified identity was retained", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("No previously verified offline reader");
  });

  it("revokes private offline access when the server says the session expired", async () => {
    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBeNull();
    expect(revokeOfflineWrites).toHaveBeenCalledOnce();
    expect(clearOfflinePatterns).toHaveBeenCalledOnce();
  });

  it("recovers a verified identity from storage on a connection failure", async () => {
    const user = seedUser();
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.error()));

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(user);
  });

  it("does not manufacture a user when the network and offline identity both fail", async () => {
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.error()));
    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
  });
});

describe("offline library and individual pattern access", () => {
  it("filters, sorts, and paginates only the signed-in account's offline patterns", async () => {
    const user = seedUser();
    const oldest = createPattern(user);
    const latest: Pattern = {
      ...oldest,
      id: oldest.id + 100,
      title: "New dress",
      designer: "Fiona",
      created_at: "2026-10-21T00:00:00Z",
    };
    vi.mocked(listOfflinePatterns).mockResolvedValue([
      { ...oldest, title: "Older dress", created_at: "2026-01-01T00:00:00Z" },
      latest,
      {
        ...oldest,
        id: oldest.id + 200,
        title: "Coat",
        designer_tags: ["DRESS"],
        created_at: "2026-10-22T00:00:00Z",
      },
    ]);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => usePatterns(1, "dress"), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items.map((pattern) => pattern.title)).toEqual([
      "Coat",
      "New dress",
      "Older dress",
    ]);
    expect(result.current.data?.total).toBe(3);
    expect(listOfflinePatterns).toHaveBeenCalledWith(user.id);
  });

  it("never lists saved patterns without a signed-in account", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderQuery(() => usePatterns(1));
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("must sign in");
    expect(listOfflinePatterns).not.toHaveBeenCalled();
  });

  it("recovers the library after a transport failure but not after a denied request", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.mocked(listOfflinePatterns).mockResolvedValue([pattern]);
    server.use(http.get("*/api/v1/patterns", () => HttpResponse.error()));

    const { result } = renderQuery(() => usePatterns(1), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([pattern]);
    expect(listOfflinePatterns).toHaveBeenCalledWith(user.id);
  });

  it("does not reveal offline library data after an authoritative access denial", async () => {
    const user = seedUser();
    server.use(
      http.get("*/api/v1/patterns", () =>
        HttpResponse.json({ code: "forbidden", detail: "Not permitted" }, { status: 403 }),
      ),
    );
    const { result } = renderQuery(() => usePatterns(1), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(listOfflinePatterns).not.toHaveBeenCalled();
  });

  it("loads an offline pattern for its owner", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(savedCopy(user, pattern));
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => usePattern(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(pattern);
    expect(getOfflinePattern).toHaveBeenCalledWith(user.id, pattern.id);
  });

  it("does not fall back to a private copy when the server denies the pattern", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(savedCopy(user, pattern));
    server.use(
      http.get("*/api/v1/patterns/:id", () =>
        HttpResponse.json({ code: "forbidden", detail: "Not permitted" }, { status: 403 }),
      ),
    );
    const { result } = renderQuery(() => usePattern(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(getOfflinePattern).not.toHaveBeenCalled();
  });

  it("uses the owner's saved pattern on a failed network request", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(savedCopy(user, pattern));
    server.use(http.get("*/api/v1/patterns/:id", () => HttpResponse.error()));
    const { result } = renderQuery(() => usePattern(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(pattern);
  });

  it("reads a saved PDF from the owner's copy without contacting the network", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const copy = savedCopy(user, pattern);
    vi.mocked(getOfflinePattern).mockResolvedValue(copy);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderQuery(() => usePatternFile(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBe(copy.pdf);
    expect(getOfflinePattern).toHaveBeenCalledWith(user.id, pattern.id);
  });
});

describe("page-specific notes and project metadata", () => {
  it("returns only the selected page's offline notes", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const onPage = seedNote(pattern.id, { page_number: 3, body: "Armhole" });
    const elsewhere = seedNote(pattern.id, { page_number: 4, body: "Hem" });
    vi.mocked(getOfflinePattern).mockResolvedValue(
      savedCopy(user, pattern, { notes: [onPage, elsewhere] }),
    );
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderQuery(() => useNotes(pattern.id, 3), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([onPage]);
    expect(result.current.data?.total).toBe(1);
  });

  it("handles older saved copies that predate project metadata", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(
      savedCopy(user, pattern, { projects: undefined }),
    );
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderQuery(() => useProjects(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([]);
    expect(result.current.data?.total).toBe(0);
  });

  it("refuses to claim an offline copy exists when no full snapshot was saved", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderQuery(
      () => useOfflineCopy(pattern.id, pattern, new Blob(["PDF"])),
      user,
    );
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("not fully saved");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("captures notes and projects in a complete online copy", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const note = seedNote(pattern.id, { page_number: 4 });
    const project = seedProject(pattern.id);
    const pdf = new Blob(["PDF"], { type: "application/pdf" });

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, pdf), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(saveOfflinePattern).toHaveBeenCalledOnce();
    expect(saveOfflinePattern).toHaveBeenCalledWith(user.id, pattern, pdf, [note], [project], 0);
  });

  it("refuses partial offline copies when note pagination stops too early", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    server.use(
      http.get("*/api/v1/patterns/:id/notes", () =>
        HttpResponse.json({ items: [], total: 3, page: 1, page_size: 100 }),
      ),
    );
    const { result } = renderQuery(
      () => useOfflineCopy(pattern.id, pattern, new Blob(["PDF"])),
      user,
    );
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("Incomplete notes list");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("refuses partial offline copies when project pagination stops too early", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    server.use(
      http.get("*/api/v1/patterns/:id/projects", () =>
        HttpResponse.json({ items: [], total: 3, page: 1, page_size: 100 }),
      ),
    );
    const { result } = renderQuery(
      () => useOfflineCopy(pattern.id, pattern, new Blob(["PDF"])),
      user,
    );
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("Incomplete projects list");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });
});

describe("automatic account-wide offline synchronization", () => {
  it("saves unopened PDFs, reuses matching file revisions, and refreshes notes", async () => {
    const user = seedUser();
    seedPatterns(2, user.id);
    const one = fake.patterns.at(-2);
    const two = fake.patterns.at(-1);
    if (!one || !two) throw new Error("Missing seeded PDFs");
    const pdfBytes = new TextEncoder().encode("%PDF-1.7\n%fake\n");
    for (const pattern of [one, two]) {
      pattern.file_size_bytes = pdfBytes.byteLength;
      pattern.file_revision = `revision-${String(pattern.id)}`;
    }
    const note = seedNote(one.id, { body: "Background note" });
    vi.mocked(getOfflinePattern).mockImplementation((_, patternId) =>
      Promise.resolve(
        patternId === two.id
          ? savedCopy(user, two, {
              pdf: new Blob([pdfBytes], { type: "application/pdf" }),
              fileRevision: two.file_revision ?? undefined,
            })
          : undefined,
      ),
    );
    let requestedFiles = 0;
    server.use(
      http.get("*/api/v1/patterns/:id/file", () => {
        requestedFiles += 1;
        return new HttpResponse(pdfBytes, { headers: { "Content-Type": "application/pdf" } });
      }),
    );

    const generation = offlineWriteGeneration();
    const { result } = renderQuery(() => useAutomaticOfflineLibrary(user.id, true), user);
    await waitFor(
      () => {
        expect(result.current.state).toBe("ready");
      },
      { timeout: 8000 },
    );

    expect(requestedFiles).toBe(1);
    expect(pruneOfflinePatterns).toHaveBeenCalledWith(
      user.id,
      new Set([one.id, two.id]),
      generation,
    );
    expect(saveOfflinePattern).toHaveBeenCalledTimes(2);
    expect(saveOfflinePattern).toHaveBeenCalledWith(
      user.id,
      expect.objectContaining({ id: one.id }),
      expect.any(Blob),
      [note],
      [],
      generation,
    );
  }, 10000);

  it("does not synchronize when the reader is active or the account is unverified", async () => {
    const user = seedUser();
    const { rerender } = renderQuery(() => useAutomaticOfflineLibrary(user.id, false), user);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(saveOfflinePattern).not.toHaveBeenCalled();
    expect(pruneOfflinePatterns).not.toHaveBeenCalled();
    rerender();
  }, 4000);
});
