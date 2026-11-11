/**
 * Every server read and write the UI makes, as TanStack Query hooks.
 * Components never call fetch or the API client directly.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";

import type { PatternKind } from "../lib/patternKind";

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
} from "../lib/offlineStorage";

import {
  api,
  ApiError,
  errorMessage,
  unwrap,
  type Clip,
  type ClipCreate,
  type DesignerTagPage,
  type Note,
  type NotePage,
  type Pattern,
  type FiledPattern,
  type FiledPatternPage,
  type OwnProject,
  type OwnProjectPage,
  type Project,
  type ProjectDeleteResult,
  type ProjectDetail,
  type ProjectPage,
  type Stroke,
  type StrokeCreate,
  type User,
  type Whiteboard,
  type WhiteboardItem,
} from "./client";

export const queryKeys = {
  currentUser: ["current-user"] as const,
  patterns: ["patterns"] as const,
  patternPage: (page: number, q = "") => ["patterns", { page, q }] as const,
  libraryClips: (page: number, q: string, tag: string) =>
    ["patterns", "library-clips", { page, q, tag }] as const,
  deletedPage: (page: number) => ["patterns", "deleted", { page }] as const,
  pattern: (id: number) => ["patterns", id] as const,
  designerTags: ["designer-tags"] as const,
  kindNames: ["kind-names"] as const,
  patternFile: (id: number) => ["patterns", id, "file"] as const,
  clips: (patternId: number) => ["patterns", patternId, "clips"] as const,
  // Not under `clips`, so nothing that reshapes the clip list ever touches it.
  clip: (patternId: number, clipId: number) => ["patterns", patternId, "clip", clipId] as const,
  whiteboard: (patternId: number) => ["patterns", patternId, "whiteboard"] as const,
  notes: (patternId: number) => ["patterns", patternId, "notes"] as const,
  notesOnPage: (patternId: number, pageNumber: number) =>
    ["patterns", patternId, "notes", { pageNumber }] as const,
  projects: (patternId: number) => ["patterns", patternId, "projects"] as const,
  // Her projects on their own, each of which can hold several patterns.
  myProjects: ["projects"] as const,
  projectPatterns: (projectId: number) => ["projects", projectId, "patterns"] as const,
  // Projects work like folders (SCRUM-26): the top level, one folder, and what is inside.
  topProjects: ["projects", "top"] as const,
  project: (projectId: number) => ["projects", projectId, "detail"] as const,
  subfolders: (projectId: number) => ["projects", projectId, "folders"] as const,
  deletedProjects: ["projects", "deleted"] as const,
  strokesOnPage: (patternId: number, pageNumber: number) =>
    ["patterns", patternId, "strokes", { pageNumber }] as const,
};

/** The most clips one request returns (the API's maximum page size). */
export const CLIPS_PAGE_SIZE = 100;

export const PAGE_SIZE = 25;

/** The most notes the sidebar reads for one page (the API's maximum page size). */
export const NOTES_PAGE_SIZE = 100;

/** The most projects one request returns (the API's maximum page size). */
export const PROJECTS_PAGE_SIZE = 100;

/** The signed-in user, or null if nobody is signed in. Not signed in is not an error. */
export function useCurrentUser() {
  return useQuery({
    queryKey: queryKeys.currentUser,
    networkMode: "always", // Allow the offline identity lookup on a fresh browser launch.
    queryFn: async (): Promise<User | null> => {
      if (!navigator.onLine && typeof indexedDB !== "undefined") {
        const saved = await getOfflineUser().catch(() => undefined);
        if (saved) return saved;
        throw new Error("No previously verified offline reader is available on this device.");
      }
      try {
        const result = await api.GET("/api/v1/users/me");
        if (result.response.status === 401) {
          revokeOfflineWrites();
          await clearOfflinePatterns().catch(() => undefined);
          return null;
        }
        const user = unwrap(result);
        await rememberOfflineUser(user, offlineWriteGeneration()).catch(() => undefined);
        return user;
      } catch (error) {
        if (isConnectionFailure(error)) {
          const saved = await getOfflineUser().catch(() => undefined);
          if (saved) return saved;
        }
        throw error;
      }
    },
    staleTime: 5 * 60 * 1000,
  });
}

export interface SignUpInput {
  username: string;
  email: string;
  password: string;
}

export function useSignUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SignUpInput) =>
      unwrap(await api.POST("/api/v1/users", { body: input })),
    onSuccess: async (user) => {
      await rememberOfflineUser(user, offlineWriteGeneration()).catch(() => undefined);
      queryClient.setQueryData(queryKeys.currentUser, user);
    },
  });
}

export interface SignInInput {
  identifier: string;
  password: string;
}

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SignInInput) =>
      unwrap(await api.POST("/api/v1/sessions", { body: input })),
    onSuccess: async (user) => {
      await rememberOfflineUser(user, offlineWriteGeneration()).catch(() => undefined);
      queryClient.setQueryData(queryKeys.currentUser, user);
    },
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  return useMutation({
    mutationFn: async () => {
      const { response } = await api.DELETE("/api/v1/sessions/current");
      if (!response.ok) {
        throw new ApiError(response.status, "sign_out_failed", "Could not sign out. Try again.");
      }
    },
    onSuccess: async () => {
      const previousUser = queryClient.getQueryData<User | null>(queryKeys.currentUser);
      // Restore whichever authenticated page was open, including an unfinished
      // upload form. The owner check in PublicOnly prevents cross-account leaks.
      const protectedPage = /^\/patterns(?:\/(?:new|deleted|[1-9]\d*))?$/.test(location.pathname);
      const returnState =
        previousUser && protectedPage
          ? { from: location.pathname + location.search + location.hash, ownerId: previousUser.id }
          : undefined;
      revokeOfflineWrites();
      // The server session has ended. Remove the offline copies before leaving the page.
      // Even if device storage is unavailable, never keep the previous user signed in.
      try {
        await clearOfflinePatterns();
      } finally {
        queryClient.removeQueries({ queryKey: queryKeys.patterns });
        queryClient.removeQueries({ queryKey: queryKeys.designerTags });
        queryClient.removeQueries({ queryKey: queryKeys.kindNames });
        queryClient.removeQueries({ queryKey: ["offline-copy"] });
        queryClient.setQueryData(queryKeys.currentUser, null);
        void navigate("/sign-in", { replace: true, flushSync: true, state: returnState });
      }
    },
  });
}

export function usePatterns(page: number, q = "") {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.patternPage(page, q),
    networkMode: "always",
    queryFn: async () => {
      const ownerId = queryClient.getQueryData<User | null>(queryKeys.currentUser)?.id;
      const savedPage = async () => {
        if (ownerId === undefined) throw new Error("You must sign in before reading patterns.");
        const all = await listOfflinePatterns(ownerId);
        const needle = q.trim().toLocaleLowerCase();
        const items = all
          .filter((pattern) =>
            [pattern.title, pattern.designer ?? "", ...pattern.designer_tags].some((field) =>
              field.toLocaleLowerCase().includes(needle),
            ),
          )
          .sort((left, right) => right.created_at.localeCompare(left.created_at));
        return {
          items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
          total: items.length,
          page,
          page_size: PAGE_SIZE,
        };
      };
      if (!navigator.onLine) return savedPage();
      try {
        return unwrap(
          await api.GET("/api/v1/patterns", {
            params: { query: { page, q, page_size: PAGE_SIZE, sort: "-created_at" } },
          }),
        );
      } catch (error) {
        if (isConnectionFailure(error)) return savedPage();
        throw error;
      }
    },
  });
}

export function useDesignerTags() {
  return useQuery({
    queryKey: queryKeys.designerTags,
    queryFn: async (): Promise<DesignerTagPage> => {
      const first = unwrap(
        await api.GET("/api/v1/patterns/designer-tags", {
          params: { query: { page: 1, page_size: 100, sort: "tag" } },
        }),
      );
      const items = [...first.items];
      for (let page = 2; items.length < first.total; page += 1) {
        const next = unwrap(
          await api.GET("/api/v1/patterns/designer-tags", {
            params: { query: { page, page_size: 100, sort: "tag" } },
          }),
        );
        items.push(...next.items);
        if (next.items.length === 0) break;
      }
      return { ...first, items };
    },
  });
}

/**
 * The types she named herself under "Other", A to Z, all pages. Fetched fresh
 * each time a form opens, so a type no file uses any more has dropped off.
 */
export function useKindNames() {
  return useQuery({
    queryKey: queryKeys.kindNames,
    queryFn: async (): Promise<string[]> => {
      const names: string[] = [];
      for (let page = 1; ; page += 1) {
        const next = unwrap(
          await api.GET("/api/v1/patterns/kind-names", {
            params: { query: { page, page_size: 100, sort: "name" } },
          }),
        );
        names.push(...next.items.map((item) => item.name));
        if (names.length >= next.total || next.items.length === 0) return names;
      }
    },
  });
}

/** Her Recently Deleted: patterns she deleted in the last 30 days, newest deletion first. */
export function useDeletedPatterns(page: number) {
  return useQuery({
    queryKey: queryKeys.deletedPage(page),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/patterns", {
          params: { query: { page, page_size: PAGE_SIZE, sort: "-deleted_at", deleted: true } },
        }),
      ),
  });
}

/**
 * Library and Recently Deleted both change when a pattern moves between them.
 * Not awaited: the row that started the change disappears on refetch, and its own
 * mutate callbacks only run while it is still on screen.
 */
function useRefreshPatterns() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
  };
}

/** Create independent PDF files and refresh every affected library/project view. */
export function useSplitPattern(patternId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      mode: "keep" | "replace";
      split_after?: number[];
      ranges?: { start: number; end: number }[];
    }) =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/split", {
          params: { path: { pattern_id: patternId } },
          body: input,
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.patterns });
      void client.invalidateQueries({ queryKey: queryKeys.myProjects });
      void client.invalidateQueries({ queryKey: queryKeys.topProjects });
    },
  });
}

/** Move a pattern to Recently Deleted. */
export function useDeletePattern() {
  const refresh = useRefreshPatterns();
  return useMutation({
    mutationFn: async (patternId: number) => {
      const { response, error } = await api.DELETE("/api/v1/patterns/{pattern_id}", {
        params: { path: { pattern_id: patternId } },
      });
      if (!response.ok) unwrap({ error, response });
    },
    onSuccess: refresh,
  });
}

/** Bring a pattern back from Recently Deleted, under a new title if one is given. */
export function useRestorePattern() {
  const refresh = useRefreshPatterns();
  return useMutation({
    mutationFn: async ({ patternId, title }: { patternId: number; title?: string }) =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/restore", {
          params: { path: { pattern_id: patternId } },
          ...(title === undefined ? {} : { body: { title } }),
        }),
      ),
    onSuccess: refresh,
  });
}

/** Remove a pattern in Recently Deleted for good. */
export function useDeletePatternForever() {
  const refresh = useRefreshPatterns();
  return useMutation({
    mutationFn: async (patternId: number) => {
      const { response, error } = await api.POST("/api/v1/patterns/{pattern_id}/delete-forever", {
        params: { path: { pattern_id: patternId } },
      });
      if (!response.ok) unwrap({ error, response });
    },
    onSuccess: refresh,
  });
}

/** Cache reads are allowed only for an already verified signed-in account. */
async function cachedIfDisconnected<T>(
  ownerId: number | undefined,
  patternId: number,
  pick: (saved: NonNullable<Awaited<ReturnType<typeof getOfflinePattern>>>) => T,
): Promise<T | undefined> {
  if (ownerId === undefined || typeof indexedDB === "undefined") return undefined;
  const saved = await getOfflinePattern(ownerId, patternId).catch(() => undefined);
  return saved ? pick(saved) : undefined;
}

/** Never replace an API authorization failure with previously saved private content. */
function isConnectionFailure(error: unknown): boolean {
  // 401/403/404 are authoritative server responses, never offline fallbacks.
  if (error instanceof ApiError) return false;
  return !navigator.onLine || error instanceof TypeError;
}

export function usePattern(id: number) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.pattern(id),
    networkMode: "always", // IndexedDB fallback must run while the browser is offline.
    queryFn: async (): Promise<Pattern> => {
      const ownerId = queryClient.getQueryData<User | null>(queryKeys.currentUser)?.id;
      if (!navigator.onLine) {
        const saved = await cachedIfDisconnected(ownerId, id, (record) => record.pattern);
        if (saved) return saved;
      }
      try {
        return unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}", { params: { path: { pattern_id: id } } }),
        );
      } catch (error) {
        if (isConnectionFailure(error)) {
          const saved = await cachedIfDisconnected(ownerId, id, (record) => record.pattern);
          if (saved) return saved;
        }
        throw error;
      }
    },
  });
}

export function useSaveReadingPosition(patternId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (page: number): Promise<Pattern> =>
      unwrap(
        await api.PUT("/api/v1/patterns/{pattern_id}/reading-position", {
          params: { path: { pattern_id: patternId } },
          body: { page },
        }),
      ),
    onSuccess: (pattern) => {
      queryClient.setQueryData(queryKeys.pattern(patternId), pattern);
    },
  });
}

/**
 * Best-effort save when the browser is hiding or unloading the page. `keepalive` lets
 * the request finish after Safari starts closing or reloading the document. There is
 * no UI to report an error at that point, so failures are intentionally ignored.
 */
export function saveReadingPositionForBrowserExit(patternId: number, page: number): void {
  void api
    .PUT("/api/v1/patterns/{pattern_id}/reading-position", {
      params: { path: { pattern_id: patternId } },
      body: { page },
      keepalive: true,
    })
    .catch(() => undefined);
}

/** The pattern's PDF file itself. */
export function usePatternFile(id: number, enabled = true) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.patternFile(id),
    enabled,
    networkMode: "always",
    queryFn: async (): Promise<Blob> => {
      const ownerId = queryClient.getQueryData<User | null>(queryKeys.currentUser)?.id;
      if (!navigator.onLine) {
        const saved = await cachedIfDisconnected(ownerId, id, (record) => record.pdf);
        if (saved) return saved;
      }
      try {
        return unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}/file", {
            params: { path: { pattern_id: id } },
            parseAs: "blob",
          }),
        );
      } catch (error) {
        if (isConnectionFailure(error)) {
          const saved = await cachedIfDisconnected(ownerId, id, (record) => record.pdf);
          if (saved) return saved;
        }
        throw error;
      }
    },
    // A PDF can be 100 MB. Don't silently refetch; release its in-memory copy
    // when the viewer closes. IndexedDB, not the query cache, owns persistence.
    staleTime: Infinity,
    gcTime: 0,
  });
}

/** Fetch a complete read-only snapshot, even when notes and project lists span many pages. */
async function fetchSnapshotDetails(
  patternId: number,
  signal?: AbortSignal,
): Promise<{ notes: Note[]; projects: Project[] }> {
  const notes: Note[] = [];
  for (let page = 1; ; page += 1) {
    const response = unwrap(
      await api.GET("/api/v1/patterns/{pattern_id}/notes", {
        params: {
          path: { pattern_id: patternId },
          query: { page, page_size: NOTES_PAGE_SIZE, sort: "created_at" },
        },
        signal,
      }),
    );
    notes.push(...response.items);
    if (notes.length >= response.total) break;
    if (response.items.length === 0) throw new Error("Incomplete notes list.");
  }
  const projects: Project[] = [];
  for (let page = 1; ; page += 1) {
    const response = unwrap(
      await api.GET("/api/v1/patterns/{pattern_id}/projects", {
        params: {
          path: { pattern_id: patternId },
          query: { page, page_size: PROJECTS_PAGE_SIZE, sort: "created_at" },
        },
        signal,
      }),
    );
    projects.push(...response.items);
    if (projects.length >= response.total) break;
    if (response.items.length === 0) throw new Error("Incomplete projects list.");
  }
  return { notes, projects };
}

/** Complete read-only snapshot of notes; used to make every page available offline. */
export function useOfflineCopy(
  patternId: number,
  pattern: Pattern | undefined,
  pdf: Blob | undefined,
) {
  const { data: owner } = useCurrentUser();
  return useQuery({
    queryKey: ["offline-copy", owner?.id, patternId],
    networkMode: "always",
    enabled: Boolean(owner && pattern && pdf && typeof indexedDB !== "undefined"),
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      if (!owner || !pattern || !pdf) throw new Error("Pattern is not loaded.");
      if (!navigator.onLine) {
        const cached = await getOfflinePattern(owner.id, patternId);
        if (!cached) throw new Error("This pattern was not fully saved before going offline.");
        return cached.savedAt;
      }
      const generation = offlineWriteGeneration();
      const { notes, projects } = await fetchSnapshotDetails(patternId);
      await saveOfflinePattern(owner.id, pattern, pdf, notes, projects, generation);
      return new Date().toISOString();
    },
  });
}

export interface UploadInput {
  title: string;
  designer: string;
  designerTags: string[];
  /** What the PDF is; the form starts on "pattern". */
  kind: PatternKind;
  /** Her own name for an "other" PDF; blank for none. */
  kindName: string;
  /** One PDF, or photos the server makes into one PDF, a page each in this order. */
  files: File[];
}

export function useUploadPattern() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: UploadInput): Promise<Pattern> =>
      unwrap(
        await api.POST("/api/v1/patterns", {
          body: {
            title: input.title,
            designer: input.designer,
            designer_tags: input.designerTags,
            kind: input.kind,
            kind_name: input.kindName,
            // The OpenAPI schema describes a file as a binary string; at runtime it is a File.
            file: input.files as unknown as string[],
          },
          // Send multipart/form-data; the browser sets the boundary header itself.
          bodySerializer: (body) => {
            const form = new FormData();
            form.append("title", body.title);
            if (body.designer) form.append("designer", body.designer);
            body.designer_tags?.forEach((tag) => {
              form.append("designer_tags", tag);
            });
            form.append("kind", body.kind);
            if (body.kind_name) form.append("kind_name", body.kind_name);
            for (const file of body.file as unknown as File[]) form.append("file", file);
            return form;
          },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
      void queryClient.invalidateQueries({ queryKey: queryKeys.designerTags });
      void queryClient.invalidateQueries({ queryKey: queryKeys.kindNames });
    },
  });
}

/** Change a pattern's title, designer or kind. A field left out stays as it was. */
export function useUpdatePattern(patternId: number) {
  const queryClient = useQueryClient();
  const refreshProjects = useRefreshProjects();
  return useMutation({
    mutationFn: async (body: {
      title?: string;
      designer?: string | null;
      kind?: PatternKind;
      /** Goes with `kind`; only an "other" PDF keeps it. */
      kind_name?: string | null;
    }): Promise<Pattern> =>
      unwrap(
        await api.PATCH("/api/v1/patterns/{pattern_id}", {
          params: { path: { pattern_id: patternId } },
          body,
        }),
      ),
    onSuccess: (pattern) => {
      queryClient.setQueryData(queryKeys.pattern(patternId), pattern);
      // Every list that shows its title, but never its PDF, which has not changed.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.patterns,
        predicate: (query) => query.queryKey[2] !== "file",
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.kindNames });
      refreshProjects();
    },
  });
}

export function useUpdateDesignerTags(patternId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (designerTags: string[]): Promise<Pattern> =>
      unwrap(
        await api.PUT("/api/v1/patterns/{pattern_id}/designer-tags", {
          params: { path: { pattern_id: patternId } },
          body: { designer_tags: designerTags },
        }),
      ),
    onSuccess: (pattern) => {
      queryClient.setQueryData(queryKeys.pattern(patternId), pattern);
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
      void queryClient.invalidateQueries({ queryKey: queryKeys.designerTags });
    },
  });
}

/** A pattern's clips, oldest first. */
export function useClips(patternId: number) {
  return useQuery({
    queryKey: queryKeys.clips(patternId),
    queryFn: async () => {
      const first = unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/clips", {
          params: {
            path: { pattern_id: patternId },
            query: { page: 1, page_size: CLIPS_PAGE_SIZE, sort: "created_at" },
          },
        }),
      );
      const items = [...first.items];
      for (let page = 2; items.length < first.total; page++) {
        const next = unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}/clips", {
            params: {
              path: { pattern_id: patternId },
              query: { page, page_size: CLIPS_PAGE_SIZE, sort: "created_at" },
            },
          }),
        );
        items.push(...next.items);
        if (!next.items.length) break;
      }
      return { ...first, items };
    },
  });
}

/**
 * One clip, read when she follows "Show in PDF" from outside the pattern (backlog
 * item 8). Another sewist's clip, or one from another pattern, answers 404.
 */
export function useClip(patternId: number, clipId: number | null) {
  return useQuery({
    queryKey: queryKeys.clip(patternId, clipId ?? 0),
    queryFn: async () => {
      if (clipId === null) throw new Error("No clip to read.");
      return unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/clips/{clip_id}", {
          params: { path: { pattern_id: patternId, clip_id: clipId } },
        }),
      );
    },
    enabled: clipId !== null,
  });
}

export function useLibraryClips(page: number, q: string, tag: string) {
  return useQuery({
    queryKey: queryKeys.libraryClips(page, q, tag),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/clips", {
          params: { query: { page, page_size: PAGE_SIZE, q, tag, sort: "-created_at" } },
        }),
      ),
  });
}

export function useUpdateClipTags(patternId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ clipId, tags }: { clipId: number; tags: string[] }): Promise<Clip> =>
      unwrap(
        await api.PUT("/api/v1/patterns/{pattern_id}/clips/{clip_id}/tags", {
          params: { path: { pattern_id: patternId, clip_id: clipId } },
          body: { tags },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
    },
  });
}

export function useCreateClip(patternId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (clip: ClipCreate): Promise<Clip> =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/clips", {
          params: { path: { pattern_id: patternId } },
          body: clip,
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.clips(patternId) });
    },
  });
}

export function useRenameClip(patternId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ clipId, title }: { clipId: number; title: string }): Promise<Clip> =>
      unwrap(
        await api.PATCH("/api/v1/patterns/{pattern_id}/clips/{clip_id}", {
          params: { path: { pattern_id: patternId, clip_id: clipId } },
          body: { title },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.clips(patternId) });
    },
  });
}

/** Save description text on the original PDF's clip. */
export function useUpdateClipDescription(patternId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      clipId,
      description,
    }: {
      clipId: number;
      description: string;
    }): Promise<Clip> =>
      unwrap(
        await api.PATCH("/api/v1/patterns/{pattern_id}/clips/{clip_id}/description", {
          params: { path: { pattern_id: patternId, clip_id: clipId } },
          body: { description },
        }),
      ),
    onSuccess: (clip) => {
      queryClient.setQueryData(queryKeys.clip(patternId, clip.id), clip);
      void queryClient.invalidateQueries({ queryKey: queryKeys.clips(patternId) });
      void queryClient.invalidateQueries({ queryKey: ["patterns", "library-clips"] });
    },
  });
}

export function useDeleteClip(patternId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (clipId: number) => {
      const { response, error } = await api.DELETE(
        "/api/v1/patterns/{pattern_id}/clips/{clip_id}",
        { params: { path: { pattern_id: patternId, clip_id: clipId } } },
      );
      if (!response.ok) unwrap({ error, response });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.clips(patternId) });
    },
  });
}

/** The notes for one page of a pattern, oldest first: what the notes sidebar shows. */
export function useNotes(patternId: number, pageNumber: number) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.notesOnPage(patternId, pageNumber),
    networkMode: "always",
    queryFn: async (): Promise<NotePage> => {
      const ownerId = queryClient.getQueryData<User | null>(queryKeys.currentUser)?.id;
      const cachedPage = async (): Promise<NotePage | undefined> => {
        const notes = await cachedIfDisconnected(ownerId, patternId, (record) =>
          record.notes.filter((note) => note.page_number === pageNumber),
        );
        return notes
          ? {
              items: notes.slice(0, NOTES_PAGE_SIZE),
              total: notes.length,
              page: 1,
              page_size: NOTES_PAGE_SIZE,
            }
          : undefined;
      };
      if (!navigator.onLine) {
        const saved = await cachedPage();
        if (saved) return saved;
      }
      try {
        return unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}/notes", {
            params: {
              path: { pattern_id: patternId },
              query: { page_number: pageNumber, page_size: NOTES_PAGE_SIZE, sort: "created_at" },
            },
          }),
        );
      } catch (error) {
        if (isConnectionFailure(error)) {
          const saved = await cachedPage();
          if (saved) return saved;
        }
        throw error;
      }
    },
  });
}

/**
 * Every project of a pattern, oldest first: each time she has made it. Read from the
 * device's offline copy when there is no connection.
 */
export function useProjects(patternId: number) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.projects(patternId),
    networkMode: "always",
    queryFn: async (): Promise<ProjectPage> => {
      const ownerId = queryClient.getQueryData<User | null>(queryKeys.currentUser)?.id;
      const cachedProjects = async (): Promise<ProjectPage | undefined> => {
        const projects = await cachedIfDisconnected(
          ownerId,
          patternId,
          (record) => record.projects ?? [],
        );
        return projects
          ? {
              items: projects.slice(0, PROJECTS_PAGE_SIZE),
              total: projects.length,
              page: 1,
              page_size: PROJECTS_PAGE_SIZE,
            }
          : undefined;
      };
      if (!navigator.onLine) {
        const saved = await cachedProjects();
        if (saved) return saved;
      }
      try {
        return unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}/projects", {
            params: {
              path: { pattern_id: patternId },
              query: { page_size: PROJECTS_PAGE_SIZE, sort: "created_at" },
            },
          }),
        );
      } catch (error) {
        if (isConnectionFailure(error)) {
          const saved = await cachedProjects();
          if (saved) return saved;
        }
        throw error;
      }
    },
  });
}

/** All her projects, oldest first. Projects need a connection; there is no offline copy. */
export function useMyProjects() {
  return useQuery({
    queryKey: queryKeys.myProjects,
    queryFn: async (): Promise<OwnProjectPage> =>
      unwrap(
        await api.GET("/api/v1/projects", {
          params: { query: { page_size: PROJECTS_PAGE_SIZE, sort: "created_at" } },
        }),
      ),
  });
}

/** The patterns filed under one project, in the order they were filed. */
export function useProjectPatterns(projectId: number) {
  return useQuery({
    queryKey: queryKeys.projectPatterns(projectId),
    queryFn: async (): Promise<FiledPatternPage> =>
      unwrap(
        await api.GET("/api/v1/projects/{project_id}/patterns", {
          params: {
            path: { project_id: projectId },
            query: { page_size: PROJECTS_PAGE_SIZE, sort: "created_at" },
          },
        }),
      ),
  });
}

export interface OwnProjectInput {
  name: string;
  /** The folder to start it in; null or left out for the top level. */
  parentId?: number | null;
}

/** Start a project on its own, before any pattern is filed under it. */
export function useCreateOwnProject() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({ parentId = null, ...input }: OwnProjectInput): Promise<OwnProject> =>
      unwrap(await api.POST("/api/v1/projects", { body: { ...input, parent_id: parentId } })),
    onSuccess: () => {
      refresh();
    },
  });
}

/**
 * Any change to her projects or what is filed in them refreshes every projects
 * list, every folder, and each pattern's own list of the projects it is in.
 */
function useRefreshProjects() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
    void queryClient.invalidateQueries({ queryKey: ["offline-copy"] });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.patterns,
      predicate: (query) => query.queryKey[2] === "projects",
    });
  };
}

/** The projects in no folder: the top of her Projects, by name. */
export function useTopProjects() {
  return useQuery({
    queryKey: queryKeys.topProjects,
    queryFn: async (): Promise<OwnProjectPage> =>
      unwrap(
        await api.GET("/api/v1/projects", {
          params: { query: { top_level: true, page_size: PROJECTS_PAGE_SIZE, sort: "name" } },
        }),
      ),
  });
}

/** One project, with the folders above it for the breadcrumb. */
export function useProject(projectId: number) {
  return useQuery({
    queryKey: queryKeys.project(projectId),
    queryFn: async (): Promise<ProjectDetail> =>
      unwrap(
        await api.GET("/api/v1/projects/{project_id}", {
          params: { path: { project_id: projectId } },
        }),
      ),
  });
}

/** The folders directly inside one project, by name. */
export function useSubfolders(projectId: number) {
  return useQuery({
    queryKey: queryKeys.subfolders(projectId),
    queryFn: async (): Promise<OwnProjectPage> =>
      unwrap(
        await api.GET("/api/v1/projects/{project_id}/projects", {
          params: {
            path: { project_id: projectId },
            query: { page_size: PROJECTS_PAGE_SIZE, sort: "name" },
          },
        }),
      ),
  });
}

/** Rename a project. */
export function useUpdateProject() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({
      projectId,
      ...body
    }: {
      projectId: number;
      name?: string;
    }): Promise<ProjectDetail> =>
      unwrap(
        await api.PATCH("/api/v1/projects/{project_id}", {
          params: { path: { project_id: projectId } },
          body,
        }),
      ),
    onSuccess: refresh,
  });
}

/** Change, add or clear the size she is cutting of a pattern in one project. */
export function useUpdateFiledSize() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({
      projectId,
      patternId,
      size,
    }: {
      projectId: number;
      patternId: number;
      size: string;
    }): Promise<FiledPattern> =>
      unwrap(
        await api.PATCH("/api/v1/projects/{project_id}/patterns/{pattern_id}", {
          params: { path: { project_id: projectId, pattern_id: patternId } },
          body: { size },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Save the ordered materials and free-text notes for this pattern in this project. */
export function useUpdateFiledMaterials() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({
      projectId,
      patternId,
      materialNotes,
      materials,
    }: {
      projectId: number;
      patternId: number;
      materialNotes: string;
      materials: { name: string; quantity: string | null; unit: string | null }[];
    }): Promise<FiledPattern> =>
      unwrap(
        await api.PUT("/api/v1/projects/{project_id}/patterns/{pattern_id}/materials", {
          params: { path: { project_id: projectId, pattern_id: patternId } },
          body: { material_notes: materialNotes, materials },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Put a folder inside another, or back at the top level with a null parent. */
export function useMoveProject() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({
      projectId,
      parentId,
    }: {
      projectId: number;
      parentId: number | null;
    }): Promise<ProjectDetail> =>
      unwrap(
        await api.POST("/api/v1/projects/{project_id}/move", {
          params: { path: { project_id: projectId } },
          body: { parent_id: parentId },
        }),
      ),
    onSuccess: refresh,
  });
}

/** File one of her patterns in a project (Drive's "add to folder"). */
export function useFilePattern() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({
      projectId,
      patternId,
      size = "",
    }: {
      projectId: number;
      patternId: number;
      size?: string;
    }): Promise<FiledPattern> =>
      unwrap(
        await api.POST("/api/v1/projects/{project_id}/patterns", {
          params: { path: { project_id: projectId } },
          body: { pattern_id: patternId, size: size.trim() },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Take a pattern out of a project. The pattern stays in her library. */
export function useUnfilePattern() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({ projectId, patternId }: { projectId: number; patternId: number }) => {
      const { response, error } = await api.DELETE(
        "/api/v1/projects/{project_id}/patterns/{pattern_id}",
        { params: { path: { project_id: projectId, pattern_id: patternId } } },
      );
      if (!response.ok) unwrap({ error, response });
    },
    onSuccess: refresh,
  });
}

/**
 * Delete a folder and the folders inside it. Its PDFs stay in her library, but
 * their lists of projects change, so the library is refreshed too.
 */
export function useDeleteProject() {
  const refresh = useRefreshProjects();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (projectId: number): Promise<ProjectDeleteResult> =>
      unwrap(
        await api.POST("/api/v1/projects/{project_id}/delete", {
          params: { path: { project_id: projectId } },
        }),
      ),
    onSuccess: () => {
      refresh();
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
    },
  });
}

/** The folders she deleted in the last 30 days, most recent first. */
export function useDeletedProjects() {
  return useQuery({
    queryKey: queryKeys.deletedProjects,
    queryFn: async (): Promise<OwnProjectPage> =>
      unwrap(
        await api.GET("/api/v1/projects", {
          params: { query: { deleted: true, page_size: PROJECTS_PAGE_SIZE, sort: "-deleted_at" } },
        }),
      ),
  });
}

/** Bring a folder back from Recently Deleted, with the folders deleted with it. */
export function useRestoreProject() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async (projectId: number): Promise<ProjectDetail> =>
      unwrap(
        await api.POST("/api/v1/projects/{project_id}/restore", {
          params: { path: { project_id: projectId } },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Move a pattern from one project to another, keeping its size. */
export function useMoveFiledPattern() {
  const refresh = useRefreshProjects();
  return useMutation({
    mutationFn: async ({
      fromProjectId,
      toProjectId,
      patternId,
    }: {
      fromProjectId: number;
      toProjectId: number;
      patternId: number;
    }): Promise<FiledPattern> =>
      unwrap(
        await api.POST("/api/v1/projects/{project_id}/patterns/{pattern_id}/move", {
          params: { path: { project_id: fromProjectId, pattern_id: patternId } },
          body: { project_id: toProjectId },
        }),
      ),
    onSuccess: refresh,
  });
}

export interface FilingInput {
  patternId: number;
  /** Existing projects to file the pattern under. */
  projectIds: number[];
  /** A new project to start and file it under too; blank for none. */
  newProjectName: string;
  /** The size she cut, the same in every project chosen here; blank for not recorded. */
  size: string;
}

export interface FilingResult {
  filed: FiledPattern[];
  /** Names of the projects it could not be filed under, with why. */
  failed: string[];
}

/**
 * File a newly uploaded pattern under the projects chosen on the upload form.
 * One failed project does not stop the others: the pattern is already saved, and
 * she can file it again from its page.
 */
export function useFileNewPattern() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: FilingInput): Promise<FilingResult> => {
      const targets: { id: number | null; name: string }[] = input.projectIds.map((id) => ({
        id,
        name:
          queryClient
            .getQueryData<OwnProjectPage>(queryKeys.myProjects)
            ?.items.find((p) => p.id === id)?.name ?? "a project",
      }));
      const newName = input.newProjectName.trim();
      if (newName) targets.push({ id: null, name: newName });

      const result: FilingResult = { filed: [], failed: [] };
      for (const target of targets) {
        try {
          const projectId =
            target.id ??
            unwrap(await api.POST("/api/v1/projects", { body: { name: target.name } })).id;
          result.filed.push(
            unwrap(
              await api.POST("/api/v1/projects/{project_id}/patterns", {
                params: { path: { project_id: projectId } },
                body: { pattern_id: input.patternId, size: input.size.trim() },
              }),
            ),
          );
        } catch (error) {
          result.failed.push(`“${target.name}” (${errorMessage(error)})`);
        }
      }
      return result;
    },
    onSettled: (_result, _error, input) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myProjects });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects(input.patternId) });
    },
  });
}

/** Any change to a note refreshes the notes of every page of that pattern. */
function useRefreshNotes(patternId: number) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.notes(patternId) });
    void queryClient.invalidateQueries({ queryKey: ["offline-copy"] });
  };
}

export function useCreateNote(patternId: number) {
  const refresh = useRefreshNotes(patternId);
  return useMutation({
    mutationFn: async ({
      pageNumber,
      body,
      projectId,
    }: {
      pageNumber: number;
      body: string;
      /** Required originating project. The note stays PDF-owned. */
      projectId: number;
    }): Promise<Note> =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/notes", {
          params: { path: { pattern_id: patternId } },
          body: { page_number: pageNumber, body, project_id: projectId },
        }),
      ),
    onSuccess: refresh,
  });
}

export function useEditNote(patternId: number) {
  const refresh = useRefreshNotes(patternId);
  return useMutation({
    mutationFn: async ({ noteId, body }: { noteId: number; body: string }): Promise<Note> =>
      unwrap(
        await api.PATCH("/api/v1/patterns/{pattern_id}/notes/{note_id}", {
          params: { path: { pattern_id: patternId, note_id: noteId } },
          body: { body },
        }),
      ),
    onSuccess: refresh,
  });
}

export function useDeleteNote(patternId: number) {
  const refresh = useRefreshNotes(patternId);
  return useMutation({
    mutationFn: async (noteId: number) => {
      const { response, error } = await api.DELETE(
        "/api/v1/patterns/{pattern_id}/notes/{note_id}",
        { params: { path: { pattern_id: patternId, note_id: noteId } } },
      );
      if (!response.ok) unwrap({ error, response });
    },
    onSuccess: refresh,
  });
}

/** The most lines one request returns (the API's maximum page size). */
export const STROKES_PAGE_SIZE = 100;

/**
 * Every line drawn on one page, in drawing order. A well-marked page can have more
 * than one request's worth, so this keeps asking until it has them all.
 * `enabled` is false until the page comes near the screen, so a long pattern
 * does not ask for every page's lines at once.
 */
export function useStrokes(patternId: number, pageNumber: number, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.strokesOnPage(patternId, pageNumber),
    enabled,
    queryFn: async () => {
      const strokes: Stroke[] = [];
      for (let page = 1; ; page++) {
        const result = unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}/strokes", {
            params: {
              path: { pattern_id: patternId },
              query: {
                page_number: pageNumber,
                page,
                page_size: STROKES_PAGE_SIZE,
                sort: "created_at",
              },
            },
          }),
        );
        strokes.push(...result.items);
        if (result.items.length === 0 || strokes.length >= result.total) return strokes;
      }
    },
  });
}

/** Put a line back into its page's cached list, keeping drawing order. */
function inDrawingOrder(strokes: Stroke[], stroke: Stroke): Stroke[] {
  return [...strokes.filter((s) => s.id !== stroke.id), stroke].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id,
  );
}

/**
 * The three stroke writes update the page's cached lines directly instead of
 * refetching it, so a line never blinks out and back while the page reloads.
 */
function useStrokeCache(patternId: number) {
  const queryClient = useQueryClient();
  return {
    add: (stroke: Stroke) => {
      queryClient.setQueryData<Stroke[]>(
        queryKeys.strokesOnPage(patternId, stroke.page_number),
        (strokes) => inDrawingOrder(strokes ?? [], stroke),
      );
    },
    remove: (stroke: Stroke) => {
      queryClient.setQueryData<Stroke[]>(
        queryKeys.strokesOnPage(patternId, stroke.page_number),
        (strokes) => strokes?.filter((s) => s.id !== stroke.id),
      );
    },
  };
}

/** Atomically replace erased portions with surviving fragments; also powers Undo/Redo. */
export function useBatchEditStrokes(patternId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (edit: {
      erase_ids?: number[];
      restore_ids?: number[];
      create?: StrokeCreate[];
    }) =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/strokes/batch", {
          params: { path: { pattern_id: patternId } },
          body: edit,
        }),
      ),
    onSuccess: ({ erased_ids, restored, created }) => {
      const erased = new Set(erased_ids);
      for (const [key, strokes] of queryClient.getQueriesData<Stroke[]>({
        queryKey: ["patterns", patternId, "strokes"],
      })) {
        if (!strokes) continue;
        const pageNumber = (key[3] as { pageNumber?: number } | undefined)?.pageNumber;
        if (pageNumber === undefined) continue;
        const next = [
          ...strokes.filter((stroke) => !erased.has(stroke.id)),
          ...restored.filter((stroke) => stroke.page_number === pageNumber),
          ...created.filter((stroke) => stroke.page_number === pageNumber),
        ];
        queryClient.setQueryData<Stroke[]>(
          key,
          next
            .filter((stroke, index) => next.findIndex((item) => item.id === stroke.id) === index)
            .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id),
        );
      }
      // Ensure empty or offscreen pages are eventually refreshed too.
      void queryClient.invalidateQueries({
        queryKey: ["patterns", patternId, "strokes"],
        refetchType: "inactive",
      });
    },
  });
}

export function useDrawStroke(patternId: number) {
  const cache = useStrokeCache(patternId);
  return useMutation({
    mutationFn: async (stroke: StrokeCreate): Promise<Stroke> =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/strokes", {
          params: { path: { pattern_id: patternId } },
          body: stroke,
        }),
      ),
    onSuccess: cache.add,
  });
}

/**
 * Erase a line: the eraser, or undoing a line just drawn. The line disappears at
 * once and comes back if the server refuses.
 */
export function useEraseStroke(patternId: number) {
  const cache = useStrokeCache(patternId);
  return useMutation({
    mutationFn: async (stroke: Stroke) => {
      const { response, error } = await api.DELETE(
        "/api/v1/patterns/{pattern_id}/strokes/{stroke_id}",
        { params: { path: { pattern_id: patternId, stroke_id: stroke.id } } },
      );
      if (!response.ok) unwrap({ error, response });
    },
    onMutate: cache.remove,
    onError: (_error, stroke) => {
      cache.add(stroke);
    },
  });
}

/** Bring back an erased line: undoing the eraser. */
export function useRestoreStroke(patternId: number) {
  const cache = useStrokeCache(patternId);
  return useMutation({
    mutationFn: async (stroke: Stroke): Promise<Stroke> =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/strokes/{stroke_id}/restore", {
          params: { path: { pattern_id: patternId, stroke_id: stroke.id } },
        }),
      ),
    onSuccess: cache.add,
  });
}

/**
 * The pattern's whiteboard, with where each moved clip sits. Every pattern has
 * one for now (its Clips view), so this reads the first and only board.
 */
export function useWhiteboard(patternId: number) {
  return useQuery({
    queryKey: queryKeys.whiteboard(patternId),
    queryFn: async (): Promise<Whiteboard> => {
      const boards = unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/whiteboards", {
          params: { path: { pattern_id: patternId }, query: { page_size: 1 } },
        }),
      );
      const [board] = boards.items;
      if (!board) throw new Error("This pattern has no whiteboard.");
      return unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/whiteboards/{whiteboard_id}", {
          params: { path: { pattern_id: patternId, whiteboard_id: board.id } },
        }),
      );
    },
  });
}

/**
 * Save a clip's new spot on the board. The board shows the move straight away
 * and puts the clip back if the save fails.
 */
export function useMoveClip(patternId: number, whiteboardId: number) {
  const queryClient = useQueryClient();
  const key = queryKeys.whiteboard(patternId);
  const mutationKey = ["moveClip", patternId];
  return useMutation({
    mutationKey,
    // A PUT replaces the whole spot, so a move sends the clip's width (null: printed size) too.
    mutationFn: async ({
      clipId,
      x,
      y,
      width,
    }: {
      clipId: number;
      x: number;
      y: number;
      width: number | null;
    }) =>
      unwrap(
        await api.PUT("/api/v1/patterns/{pattern_id}/whiteboards/{whiteboard_id}/items/{clip_id}", {
          params: {
            path: { pattern_id: patternId, whiteboard_id: whiteboardId, clip_id: clipId },
          },
          body: { x, y, width },
        }),
      ),
    onMutate: async ({ clipId, x, y, width }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<Whiteboard>(key);
      if (before) {
        // Moved last means drawn on top, so the clip goes to the end of the list.
        const moved: WhiteboardItem = {
          clip_id: clipId,
          x,
          y,
          width,
          moved_at: new Date().toISOString(),
        };
        queryClient.setQueryData<Whiteboard>(key, {
          ...before,
          items: [...before.items.filter((item) => item.clip_id !== clipId), moved],
        });
      }
      return { before };
    },
    onError: (_error, _move, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
    },
    onSettled: () => {
      // Reload the board only once the last of several quick moves has saved. A reload
      // started after an earlier one can come back before a later one is saved, and would
      // put the clip back where it was a move ago.
      if (queryClient.isMutating({ mutationKey }) === 1) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/**
 * Take a clip off the board, back to the sidebar. The clip itself is kept. The
 * board drops it straight away and puts it back if the save fails.
 */
export function useRemoveFromBoard(patternId: number, whiteboardId: number) {
  const queryClient = useQueryClient();
  const key = queryKeys.whiteboard(patternId);
  return useMutation({
    mutationFn: async (clipId: number) => {
      const { response, error } = await api.DELETE(
        "/api/v1/patterns/{pattern_id}/whiteboards/{whiteboard_id}/items/{clip_id}",
        {
          params: {
            path: { pattern_id: patternId, whiteboard_id: whiteboardId, clip_id: clipId },
          },
        },
      );
      if (!response.ok) unwrap({ error, response });
    },
    onMutate: async (clipId) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<Whiteboard>(key);
      if (before) {
        queryClient.setQueryData<Whiteboard>(key, {
          ...before,
          items: before.items.filter((item) => item.clip_id !== clipId),
        });
      }
      return { before };
    },
    onError: (_error, _clipId, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
}

export type LibrarySyncStatus =
  | { state: "idle" }
  | { state: "syncing"; completed: number; total: number }
  | { state: "ready"; total: number }
  | { state: "partial"; completed: number; total: number };

/** Only the library shell starts this; PDF reader route always takes priority. */
export function useAutomaticOfflineLibrary(
  userId: number | undefined,
  canRun: boolean,
  navigationKey: string = "",
): LibrarySyncStatus {
  const [status, setStatus] = useState<LibrarySyncStatus>({ state: "idle" });
  useEffect(() => {
    if (!canRun || userId === undefined || typeof indexedDB === "undefined") return;
    const controller = new AbortController();
    const generation = offlineWriteGeneration();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    async function yieldToReader(): Promise<void> {
      if (document.visibilityState === "hidden") {
        await new Promise<void>((resolve) => {
          const wake = () => {
            document.removeEventListener("visibilitychange", wake);
            controller.signal.removeEventListener("abort", wake);
            resolve();
          };
          document.addEventListener("visibilitychange", wake, { once: true });
          controller.signal.addEventListener("abort", wake, { once: true });
        });
      }
      await new Promise<void>((resolve) => {
        if (typeof window.requestIdleCallback === "function") {
          window.requestIdleCallback(
            () => {
              resolve();
            },
            { timeout: 600 },
          );
        } else {
          window.setTimeout(resolve, 250);
        }
      });
      if (cancelled || controller.signal.aborted || generation !== offlineWriteGeneration()) {
        throw new DOMException("Sync cancelled", "AbortError");
      }
    }

    async function syncOnce(): Promise<void> {
      if (userId === undefined) return;
      await yieldToReader();
      // Do not accept an offline/provisional identity as proof of authorization.
      const verified = unwrap(await api.GET("/api/v1/users/me", { signal: controller.signal }));
      if (verified.id !== userId) return;

      const all: Pattern[] = [];
      for (let page = 1; ; page += 1) {
        const response = unwrap(
          await api.GET("/api/v1/patterns", {
            params: { query: { page, page_size: 100, sort: "-created_at" } },
            signal: controller.signal,
          }),
        );
        all.push(...response.items);
        if (all.length >= response.total) break;
        if (!response.items.length) throw new Error("Incomplete library listing.");
        await yieldToReader();
      }
      // Prune only after fetching the *entire* authorized catalog successfully.
      await pruneOfflinePatterns(userId, new Set(all.map((pattern) => pattern.id)), generation);
      let completed = 0;
      setStatus({ state: "syncing", completed, total: all.length });
      for (const pattern of all) {
        await yieldToReader();
        const cached = await getOfflinePattern(userId, pattern.id);
        // Files are immutable in today's upload API. A server change of file_key
        // changes file_revision; metadata-only edits don't redownload the PDF.
        const matchingPdf = Boolean(
          cached &&
          pattern.file_revision &&
          cached.fileRevision === pattern.file_revision &&
          cached.pdf.size === pattern.file_size_bytes,
        );
        let pdf: Blob;
        try {
          pdf =
            matchingPdf && cached
              ? cached.pdf
              : unwrap(
                  await api.GET("/api/v1/patterns/{pattern_id}/file", {
                    params: { path: { pattern_id: pattern.id } },
                    parseAs: "blob",
                    signal: controller.signal,
                  }),
                );
          if (pdf.size !== pattern.file_size_bytes) throw new Error("Incomplete PDF download.");
          await yieldToReader();
          const { notes, projects } = await fetchSnapshotDetails(pattern.id, controller.signal);
          if (generation !== offlineWriteGeneration() || cancelled) return;
          await saveOfflinePattern(userId, pattern, pdf, notes, projects, generation);
          completed += 1;
        } catch (error) {
          if (controller.signal.aborted || cancelled) return;
          // QuotaExceededError, server errors and individual PDFs leave the old
          // full snapshots intact; never claim that the library is ready.
          if (error instanceof ApiError && [401, 403].includes(error.status)) return;
        }
        setStatus({ state: "syncing", completed, total: all.length });
      }
      setStatus(
        completed === all.length
          ? { state: "ready", total: all.length }
          : { state: "partial", completed, total: all.length },
      );
    }

    function schedule(delay: number): void {
      timeout = setTimeout(() => {
        if (cancelled || !navigator.onLine) return;
        void syncOnce()
          .catch(() => {
            if (!cancelled && !controller.signal.aborted) {
              setStatus({ state: "partial", completed: 0, total: 0 });
            }
          })
          .finally(() => {
            if (!cancelled && !controller.signal.aborted) schedule(5 * 60 * 1000);
          });
      }, delay);
    }
    schedule(1200);
    return () => {
      cancelled = true;
      controller.abort();
      if (timeout !== undefined) clearTimeout(timeout);
    };
  }, [userId, canRun, navigationKey]);
  return canRun ? status : { state: "idle" };
}
