/**
 * Every server read and write the UI makes, as TanStack Query hooks.
 * Components never call fetch or the API client directly.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, unwrap, type Pattern, type User } from "./client";

export const queryKeys = {
  currentUser: ["current-user"] as const,
  patterns: ["patterns"] as const,
  patternPage: (page: number) => ["patterns", { page }] as const,
  pattern: (id: number) => ["patterns", id] as const,
  patternFile: (id: number) => ["patterns", id, "file"] as const,
};

export const PAGE_SIZE = 25;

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
      queryClient.setQueryData(queryKeys.currentUser, null);
    },
  });
}

export function usePatterns(page: number) {
  return useQuery({
    queryKey: queryKeys.patternPage(page),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/patterns", {
          params: { query: { page, page_size: PAGE_SIZE, sort: "-created_at" } },
        }),
      ),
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

/** The pattern's PDF file itself. */
export function usePatternFile(id: number) {
  return useQuery({
    queryKey: queryKeys.patternFile(id),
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
            // The OpenAPI schema describes a file as a binary string; at runtime it is a File.
            file: input.file as unknown as string,
          },
          // Send multipart/form-data; the browser sets the boundary header itself.
          bodySerializer: (body) => {
            const form = new FormData();
            form.append("title", body.title);
            if (body.designer) form.append("designer", body.designer);
            form.append("file", body.file as unknown as File);
            return form;
          },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
    },
  });
}
