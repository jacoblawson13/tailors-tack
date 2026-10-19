/**
 * Every server read and write the UI makes, as TanStack Query hooks.
 * Components never call fetch or the API client directly.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import {
  api,
  ApiError,
  unwrap,
  type Clip,
  type ClipCreate,
  type DesignerTagPage,
  type Note,
  type Pattern,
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
  patternFile: (id: number) => ["patterns", id, "file"] as const,
  clips: (patternId: number) => ["patterns", patternId, "clips"] as const,
  whiteboard: (patternId: number) => ["patterns", patternId, "whiteboard"] as const,
  notes: (patternId: number) => ["patterns", patternId, "notes"] as const,
  notesOnPage: (patternId: number, pageNumber: number) =>
    ["patterns", patternId, "notes", { pageNumber }] as const,
  strokesOnPage: (patternId: number, pageNumber: number) =>
    ["patterns", patternId, "strokes", { pageNumber }] as const,
};

/** The most clips one request returns (the API's maximum page size). */
export const CLIPS_PAGE_SIZE = 100;

export const PAGE_SIZE = 25;

/** The most notes the sidebar reads for one page (the API's maximum page size). */
export const NOTES_PAGE_SIZE = 100;

/** The signed-in user, or null if nobody is signed in. Not signed in is not an error. */
export function useCurrentUser() {
  return useQuery({
    queryKey: queryKeys.currentUser,
    queryFn: async (): Promise<User | null> => {
      const result = await api.GET("/api/v1/users/me");
      if (result.response.status === 401) return null;
      return unwrap(result);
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
    onSuccess: (user) => {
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
    onSuccess: (user) => {
      queryClient.setQueryData(queryKeys.currentUser, user);
    },
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async () => {
      const { response } = await api.DELETE("/api/v1/sessions/current");
      if (!response.ok) {
        throw new ApiError(response.status, "sign_out_failed", "Could not sign out. Try again.");
      }
    },
    onSuccess: () => {
      // Forget everything that belonged to the signed-in user.
      queryClient.removeQueries({ queryKey: queryKeys.patterns });
      queryClient.removeQueries({ queryKey: queryKeys.designerTags });
      queryClient.setQueryData(queryKeys.currentUser, null);
      // Hook callbacks still run if the auth guard unmounts the sign-out button.
      void navigate("/sign-in", { replace: true, flushSync: true });
    },
  });
}

export function usePatterns(page: number, q = "") {
  return useQuery({
    queryKey: queryKeys.patternPage(page, q),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/patterns", {
          params: { query: { page, q, page_size: PAGE_SIZE, sort: "-created_at" } },
        }),
      ),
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

export function usePattern(id: number) {
  return useQuery({
    queryKey: queryKeys.pattern(id),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}", { params: { path: { pattern_id: id } } }),
      ),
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
  return useQuery({
    queryKey: queryKeys.patternFile(id),
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/file", {
          params: { path: { pattern_id: id } },
          parseAs: "blob",
        }),
      ),
    // A PDF can be 100 MB. Never refetch it behind her back, and drop it from
    // memory as soon as she leaves the pattern.
    staleTime: Infinity,
    gcTime: 0,
  });
}

export interface UploadInput {
  title: string;
  designer: string;
  designerTags: string[];
  file: File;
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
            // The OpenAPI schema describes a file as a binary string; at runtime it is a File.
            file: input.file as unknown as string,
          },
          // Send multipart/form-data; the browser sets the boundary header itself.
          bodySerializer: (body) => {
            const form = new FormData();
            form.append("title", body.title);
            if (body.designer) form.append("designer", body.designer);
            body.designer_tags?.forEach((tag) => {
              form.append("designer_tags", tag);
            });
            form.append("file", body.file as unknown as File);
            return form;
          },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
      void queryClient.invalidateQueries({ queryKey: queryKeys.designerTags });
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
  return useQuery({
    queryKey: queryKeys.notesOnPage(patternId, pageNumber),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}/notes", {
          params: {
            path: { pattern_id: patternId },
            query: { page_number: pageNumber, page_size: NOTES_PAGE_SIZE, sort: "created_at" },
          },
        }),
      ),
  });
}

/** Any change to a note refreshes the notes of every page of that pattern. */
function useRefreshNotes(patternId: number) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.notes(patternId) });
}

export function useCreateNote(patternId: number) {
  const refresh = useRefreshNotes(patternId);
  return useMutation({
    mutationFn: async ({ pageNumber, body }: { pageNumber: number; body: string }): Promise<Note> =>
      unwrap(
        await api.POST("/api/v1/patterns/{pattern_id}/notes", {
          params: { path: { pattern_id: patternId } },
          body: { page_number: pageNumber, body },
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
