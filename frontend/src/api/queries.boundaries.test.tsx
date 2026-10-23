/**
 * The user should never lose an offline copy to a failed request, or see another
 * account's data when the session or storage is unavailable.
 *
 * Exercise the actual TanStack Query hooks with the real MSW request boundary.
 */
import type { PropsWithChildren } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";

import type { Pattern, User } from "./client";
import {
  queryKeys,
  useClips,
  useCurrentUser,
  useNotes,
  useOfflineCopy,
  usePattern,
  usePatternFile,
  usePatterns,
  useProjects,
  useStrokes,
} from "./queries";
import {
  getOfflinePattern,
  getOfflineUser,
  listOfflinePatterns,
  saveOfflinePattern,
  type SavedPattern,
} from "../lib/offlineStorage";
import {
  error,
  fake,
  seedClip,
  seedNote,
  seedPatterns,
  seedProject,
  seedStroke,
  seedUser,
} from "../test/handlers";
import { server } from "../test/server";

vi.mock("../lib/offlineStorage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/offlineStorage")>();
  return {
    ...original,
    getOfflinePattern: vi.fn(),
    getOfflineUser: vi.fn(),
    listOfflinePatterns: vi.fn(),
    saveOfflinePattern: vi.fn(),
    rememberOfflineUser: vi.fn().mockResolvedValue(undefined),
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

function verifiedUser(): User {
  const seed = seedUser();
  return { id: seed.id, username: seed.username, email: seed.email, created_at: seed.created_at };
}

function ownPattern(user: User): Pattern {
  seedPatterns(1, user.id);
  const pattern = fake.patterns.at(-1);
  if (!pattern) throw new Error("A pattern must have been seeded");
  return pattern;
}

function snapshot(user: User, pattern: Pattern): SavedPattern {
  return {
    ownerId: user.id,
    patternId: pattern.id,
    pattern,
    pdf: new Blob(["private PDF"], { type: "application/pdf" }),
    notes: [],
    projects: [],
    savedAt: "2026-10-22T12:00:00Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("indexedDB", {});
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
  vi.mocked(getOfflinePattern).mockResolvedValue(undefined);
  vi.mocked(getOfflineUser).mockResolvedValue(undefined);
  vi.mocked(listOfflinePatterns).mockResolvedValue([]);
  vi.mocked(saveOfflinePattern).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("offline identity and library boundaries", () => {
  it("uses the previously verified identity only when actually disconnected", async () => {
    const user = verifiedUser();
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(user);
    expect(getOfflineUser).toHaveBeenCalledOnce();
  });

  it("recovers the last verified identity when an online request loses its connection", async () => {
    const user = verifiedUser();
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.error()));

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(user);
  });

  it("reports a failed identity request when no verified offline identity exists", async () => {
    seedUser();
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.error()));

    const { result } = renderQuery(() => useCurrentUser());
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
  });

  it("refuses to enumerate offline patterns without a signed-in owner", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => usePatterns(1));
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("must sign in");
    expect(listOfflinePatterns).not.toHaveBeenCalled();
  });

  it("searches offline library metadata including designer tags and ignores missing designers", async () => {
    const user = seedUser();
    const original = ownPattern(user);
    vi.mocked(listOfflinePatterns).mockResolvedValue([
      {
        ...original,
        id: original.id + 1,
        title: "Pullover",
        designer: null,
        designer_tags: ["Wool"],
      },
      { ...original, id: original.id + 2, title: "Wool coat", designer: null, designer_tags: [] },
      {
        ...original,
        id: original.id + 3,
        title: "Skirt",
        designer: "Linen Studio",
        designer_tags: [],
      },
    ]);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => usePatterns(1, "wooL"), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items.map((item) => item.title)).toEqual(["Pullover", "Wool coat"]);
    expect(result.current.data?.total).toBe(2);
  });

  it("recovers a complete library page when the online request drops", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    vi.mocked(listOfflinePatterns).mockResolvedValue([pattern]);
    server.use(http.get("*/api/v1/patterns", () => HttpResponse.error()));

    const { result } = renderQuery(() => usePatterns(1), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([pattern]);
    expect(listOfflinePatterns).toHaveBeenCalledWith(user.id);
  });

  it("never reveals local library entries when the server denies access", async () => {
    const user = seedUser();
    vi.mocked(listOfflinePatterns).mockResolvedValue([ownPattern(user)]);
    server.use(http.get("*/api/v1/patterns", () => error(403, "forbidden", "Access denied")));

    const { result } = renderQuery(() => usePatterns(1), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(listOfflinePatterns).not.toHaveBeenCalled();
  });
});

describe("pattern details and PDF bytes", () => {
  it("returns a saved pattern after a transient failure", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(snapshot(user, pattern));
    server.use(http.get("*/api/v1/patterns/:id", () => HttpResponse.error()));

    const { result } = renderQuery(() => usePattern(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(pattern);
  });

  it("keeps an explicit not-found response authoritative even if a saved pattern exists", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(snapshot(user, pattern));
    server.use(http.get("*/api/v1/patterns/:id", () => error(404, "not_found", "Not found")));

    const { result } = renderQuery(() => usePattern(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(getOfflinePattern).not.toHaveBeenCalled();
  });

  it("reads the owner's PDF directly from IndexedDB while disconnected", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const saved = snapshot(user, pattern);
    vi.mocked(getOfflinePattern).mockResolvedValue(saved);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => usePatternFile(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBe(saved.pdf);
    expect(getOfflinePattern).toHaveBeenCalledWith(user.id, pattern.id);
  });

  it("uses saved PDF bytes if an online download is interrupted", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const saved = snapshot(user, pattern);
    vi.mocked(getOfflinePattern).mockResolvedValue(saved);
    server.use(http.get("*/api/v1/patterns/:id/file", () => HttpResponse.error()));

    const { result } = renderQuery(() => usePatternFile(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBe(saved.pdf);
  });

  it("does not claim that an interrupted PDF download succeeded when nothing is cached", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    server.use(http.get("*/api/v1/patterns/:id/file", () => HttpResponse.error()));

    const { result } = renderQuery(() => usePatternFile(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
    expect(getOfflinePattern).toHaveBeenCalledWith(user.id, pattern.id);
  });

  it("does not use the stored PDF after an explicit 404 from the server", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    vi.mocked(getOfflinePattern).mockResolvedValue(snapshot(user, pattern));
    server.use(http.get("*/api/v1/patterns/:id/file", () => error(404, "not_found", "Not found")));

    const { result } = renderQuery(() => usePatternFile(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(getOfflinePattern).not.toHaveBeenCalled();
  });
});

describe("offline snapshot completeness", () => {
  it("rejects an unavailable offline copy instead of marking the pattern saved", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    vi.mocked(getOfflineUser).mockResolvedValue(user);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, new Blob(["pdf"])));
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("not fully saved");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("does not download anything when the PDF is not yet available", () => {
    seedUser();
    const { result } = renderQuery(() => useOfflineCopy(2, undefined, undefined));
    expect(result.current.fetchStatus).toBe("idle");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("rejects an incomplete notes pagination response, never persisting a partial copy", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const note = seedNote(pattern.id);
    server.use(
      http.get("*/api/v1/patterns/:id/notes", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        if (page === 1)
          return HttpResponse.json({ items: [note], total: 2, page: 1, page_size: 100 });
        return HttpResponse.json({ items: [], total: 2, page: 2, page_size: 100 });
      }),
    );

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, new Blob(["pdf"])));
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("Incomplete notes list");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("rejects an incomplete projects pagination response, never persisting a partial copy", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const project = seedProject(pattern.id);
    server.use(
      http.get("*/api/v1/patterns/:id/projects", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        if (page === 1)
          return HttpResponse.json({ items: [project], total: 2, page: 1, page_size: 100 });
        return HttpResponse.json({ items: [], total: 2, page: 2, page_size: 100 });
      }),
    );

    const { result } = renderQuery(() => useOfflineCopy(pattern.id, pattern, new Blob(["pdf"])));
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toContain("Incomplete projects list");
    expect(saveOfflinePattern).not.toHaveBeenCalled();
  });

  it("returns an empty notes list for a saved pattern with no notes on this page", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const saved = snapshot(user, pattern);
    saved.notes = [seedNote(pattern.id, { page_number: 5 })];
    vi.mocked(getOfflinePattern).mockResolvedValue(saved);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useNotes(pattern.id, 2), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([]);
    expect(result.current.data?.total).toBe(0);
  });

  it("reads projects from an older snapshot that has no project field", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const oldSnapshot: SavedPattern = { ...snapshot(user, pattern), projects: undefined };
    vi.mocked(getOfflinePattern).mockResolvedValue(oldSnapshot);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    const { result } = renderQuery(() => useProjects(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([]);
    expect(result.current.data?.total).toBe(0);
  });
});

describe("gracefully handling terminated pagination", () => {
  it("stops fetching clips if the API returns an empty page instead of an infinite loop", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const clip = seedClip(pattern.id);
    const pages: number[] = [];
    server.use(
      http.get("*/api/v1/patterns/:id/clips", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        pages.push(page);
        return HttpResponse.json({
          items: page === 1 ? [clip] : [],
          total: 3,
          page,
          page_size: 100,
        });
      }),
    );

    const { result } = renderQuery(() => useClips(pattern.id), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.items).toEqual([clip]);
    expect(pages).toEqual([1, 2]);
  });

  it("stops fetching strokes when the server reports an empty follow-up page", async () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const stroke = seedStroke(pattern.id);
    const pages: number[] = [];
    server.use(
      http.get("*/api/v1/patterns/:id/strokes", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        pages.push(page);
        return HttpResponse.json({
          items: page === 1 ? [stroke] : [],
          total: 3,
          page,
          page_size: 100,
        });
      }),
    );

    const { result } = renderQuery(() => useStrokes(pattern.id, 1, true), user);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual([stroke]);
    expect(pages).toEqual([1, 2]);
  });

  it("does not request annotations on a PDF page before that page is enabled", () => {
    const user = seedUser();
    const pattern = ownPattern(user);
    const { result } = renderQuery(() => useStrokes(pattern.id, 1, false), user);
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
  });
});
