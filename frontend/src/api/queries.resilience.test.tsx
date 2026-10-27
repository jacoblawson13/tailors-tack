/**
 * Defensive query tests: offline snapshots must never override server access
 * decisions, and damaged local storage must not expose another user's data.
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
  usePattern,
  usePatternFile,
  usePatterns,
  useProjects,
  useWhiteboard,
} from "./queries";
import {
  clearOfflinePatterns,
  getOfflinePattern,
  getOfflineUser,
  listOfflinePatterns,
  rememberOfflineUser,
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
    rememberOfflineUser: vi.fn(),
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

function copy(user: User, pattern: Pattern, overrides: Partial<SavedPattern> = {}): SavedPattern {
  return {
    ownerId: user.id,
    patternId: pattern.id,
    pattern,
    pdf: new Blob(["PDF"], { type: "application/pdf" }),
    notes: [],
    projects: [],
    savedAt: "2026-10-22T13:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("indexedDB", {});
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
  vi.mocked(getOfflinePattern).mockResolvedValue(undefined);
  vi.mocked(getOfflineUser).mockResolvedValue(undefined);
  vi.mocked(listOfflinePatterns).mockResolvedValue([]);
  vi.mocked(clearOfflinePatterns).mockResolvedValue(undefined);
  vi.mocked(rememberOfflineUser).mockResolvedValue(undefined);
  vi.mocked(saveOfflinePattern).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("identity and offline access failures", () => {
  it("keeps a verified online session even if remembering it on this device fails", async () => {
    const user = seedUser();

    const publicUser = {
      id: user.id,
      username: user.username,
      email: user.email,
      created_at: user.created_at,
    };

    vi.mocked(rememberOfflineUser).mockRejectedValue(new Error("Storage unavailable"));

    const { result } = renderQuery(() => useCurrentUser());

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(result.current.data).toEqual(publicUser);
    expect(rememberOfflineUser).toHaveBeenCalledOnce();
    expect(vi.mocked(rememberOfflineUser).mock.calls[0]?.[0]).toEqual(publicUser);
    expect(typeof vi.mocked(rememberOfflineUser).mock.calls[0]?.[1]).toBe("number");
  });

  it("does not authorize offline reading when the identity store throws", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    vi.mocked(getOfflineUser).mockRejectedValue(new Error("IndexedDB blocked"));

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("No previously verified offline reader");
  });

  it("still signs out a rejected session when clearing offline storage fails", async () => {
    vi.mocked(clearOfflinePatterns).mockRejectedValue(new Error("Database unavailable"));

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBeNull();
    expect(clearOfflinePatterns).toHaveBeenCalledOnce();
  });

  it("does not fall back to saved identity after a 403 from the server", async () => {
    const user = seedUser();
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    server.use(
      http.get("*/api/v1/users/me", () =>
        HttpResponse.json({ code: "forbidden", detail: "Access denied" }, { status: 403 }),
      ),
    );

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(getOfflineUser).not.toHaveBeenCalled();
  });
});

describe("safe offline library and PDF reads", () => {
  it("normalizes search terms and returns the right offline page", async () => {
    const user = seedUser();
    const prototype = createPattern(user);
    const patterns = Array.from({ length: 26 }, (_, index): Pattern => ({
      ...prototype,
      id: prototype.id + index,
      title: `Garment ${String(index + 1)}`,
      designer: "Mira",
      designer_tags: [],
      created_at: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    }));
    vi.mocked(listOfflinePatterns).mockResolvedValue(patterns);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => usePatterns(2, "   mIrA  "), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.total).toBe(26);
    expect(result.current.data?.page).toBe(2);
    expect(result.current.data?.items.map((pattern) => pattern.title)).toEqual(["Garment 1"]);
    expect(listOfflinePatterns).toHaveBeenCalledWith(user.id);
  });

  it("does not disclose saved pattern details when the offline database rejects a read", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    vi.mocked(getOfflinePattern).mockRejectedValue(new Error("Database blocked"));
    server.use(http.get("*/api/v1/patterns/:id", () => HttpResponse.error()));

    const { result } = renderQuery(() => usePattern(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
  });

  it("does not expose a stored PDF after the server explicitly denies its file", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(copy(user, pattern));
    server.use(
      http.get("*/api/v1/patterns/:id/file", () =>
        HttpResponse.json({ code: "forbidden", detail: "Access denied" }, { status: 403 }),
      ),
    );

    const { result } = renderQuery(() => usePatternFile(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
    expect(getOfflinePattern).not.toHaveBeenCalled();
  });

  it("does not fetch a PDF when its query is disabled", () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const { result } = renderQuery(() => usePatternFile(pattern.id, false), user);
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
    expect(getOfflinePattern).not.toHaveBeenCalled();
  });
});

describe("offline notes and projects remain private and complete", () => {
  it("limits one page of offline notes to the API's maximum while reporting the true total", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const notes = Array.from({ length: 101 }, (_, index) =>
      seedNote(pattern.id, { page_number: 2, body: `Note ${String(index)}` }),
    );
    vi.mocked(getOfflinePattern).mockResolvedValue(copy(user, pattern, { notes }));
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useNotes(pattern.id, 2), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual(notes.slice(0, 100));
    expect(result.current.data?.total).toBe(101);
    expect(getOfflinePattern).toHaveBeenCalledWith(user.id, pattern.id);
  });

  it("recovers the owner's page notes from an interrupted online request", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const note = seedNote(pattern.id, { page_number: 3 });
    vi.mocked(getOfflinePattern).mockResolvedValue(copy(user, pattern, { notes: [note] }));
    server.use(http.get("*/api/v1/patterns/:id/notes", () => HttpResponse.error()));

    const { result } = renderQuery(() => useNotes(pattern.id, 3), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([note]);
  });

  it("does not use saved page notes to bypass a denied API request", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const note = seedNote(pattern.id);
    vi.mocked(getOfflinePattern).mockResolvedValue(copy(user, pattern, { notes: [note] }));
    server.use(
      http.get("*/api/v1/patterns/:id/notes", () =>
        HttpResponse.json({ code: "forbidden", detail: "Access denied" }, { status: 403 }),
      ),
    );

    const { result } = renderQuery(() => useNotes(pattern.id, 1), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
    expect(getOfflinePattern).not.toHaveBeenCalled();
  });

  it("fails clearly if offline notes were never saved and the connection is down", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    server.use(http.get("*/api/v1/patterns/:id/notes", () => HttpResponse.error()));

    const { result } = renderQuery(() => useNotes(pattern.id, 1), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
  });

  it("limits offline projects to a single page without hiding the total", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const projects = Array.from({ length: 101 }, (_, index) =>
      seedProject(pattern.id, { name: `Make ${String(index)}` }),
    );
    vi.mocked(getOfflinePattern).mockResolvedValue(copy(user, pattern, { projects }));
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useProjects(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual(projects.slice(0, 100));
    expect(result.current.data?.total).toBe(101);
  });

  it("restores offline projects on network failure", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const project = seedProject(pattern.id);
    vi.mocked(getOfflinePattern).mockResolvedValue(copy(user, pattern, { projects: [project] }));
    server.use(http.get("*/api/v1/patterns/:id/projects", () => HttpResponse.error()));

    const { result } = renderQuery(() => useProjects(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([project]);
  });

  it("never substitutes locally saved projects for a 403 response", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const project = seedProject(pattern.id);
    vi.mocked(getOfflinePattern).mockResolvedValue(copy(user, pattern, { projects: [project] }));
    server.use(
      http.get("*/api/v1/patterns/:id/projects", () =>
        HttpResponse.json({ code: "forbidden", detail: "Access denied" }, { status: 403 }),
      ),
    );

    const { result } = renderQuery(() => useProjects(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
    expect(getOfflinePattern).not.toHaveBeenCalled();
  });
});

describe("complete offline snapshots", () => {
  it("recognizes an already saved snapshot while disconnected without downloading it again", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const saved = copy(user, pattern);
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(saved);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, saved.pdf));
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBe(saved.savedAt);
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("reports a storage failure instead of claiming an offline PDF was saved", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    vi.mocked(getOfflinePattern).mockRejectedValue(new Error("IndexedDB unavailable"));
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, new Blob(["PDF"])));
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("IndexedDB unavailable");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("collects every note and project from multiple pages before saving a snapshot", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const notes = [seedNote(pattern.id), seedNote(pattern.id, { page_number: 4 })];
    const projects = [seedProject(pattern.id), seedProject(pattern.id, { name: "Second make" })];
    const pdf = new Blob(["PDF"], { type: "application/pdf" });
    server.use(
      http.get("*/api/v1/patterns/:id/notes", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        return HttpResponse.json({ items: [notes[page - 1]], total: 2, page, page_size: 100 });
      }),
      http.get("*/api/v1/patterns/:id/projects", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        return HttpResponse.json({ items: [projects[page - 1]], total: 2, page, page_size: 100 });
      }),
    );

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, pdf));
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(saveOfflinePattern).toHaveBeenCalledOnce();
    expect(vi.mocked(saveOfflinePattern).mock.calls[0]?.slice(0, 5)).toEqual([
      user.id,
      pattern,
      pdf,
      notes,
      projects,
    ]);
    expect(typeof vi.mocked(saveOfflinePattern).mock.calls[0]?.[5]).toBe("number");
  });

  it("never saves a partial snapshot when a later note page is denied", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    const note = seedNote(pattern.id);
    server.use(
      http.get("*/api/v1/patterns/:id/notes", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        if (page === 1) return HttpResponse.json({ items: [note], total: 2, page, page_size: 100 });
        return HttpResponse.json({ code: "forbidden", detail: "Access denied" }, { status: 403 });
      }),
    );

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, new Blob(["PDF"])));
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });
});

describe("whiteboard access errors", () => {
  it("reports an absent whiteboard rather than creating one silently", async () => {
    const user = seedUser();
    const pattern = createPattern(user);
    server.use(
      http.get("*/api/v1/patterns/:id/whiteboards", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, page_size: 1 }),
      ),
    );

    const { result } = renderQuery(() => useWhiteboard(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("no whiteboard");
  });
});
