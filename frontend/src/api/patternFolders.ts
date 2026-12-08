/**
 * Pattern folders (Sprint 5): "Fall Dress" holding its pattern, instructions and
 * projector file. Every read and write of folders, as TanStack Query hooks.
 *
 * Folder queries live under the `patterns` key, so any change to her files (an
 * upload, a delete, a restore) also refreshes the folders that hold them.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, unwrap, type PatternFolder, type PatternFolderPage } from "./client";
import { queryKeys } from "./queries";

/** The most folders the library shows at once (the API's maximum page size). */
export const FOLDERS_PAGE_SIZE = 100;

export function usePatternFolders(q = "") {
  return useQuery({
    queryKey: queryKeys.patternFolders(q),
    queryFn: async (): Promise<PatternFolderPage> =>
      unwrap(
        await api.GET("/api/v1/pattern-groups", {
          params: { query: { q, page_size: FOLDERS_PAGE_SIZE, sort: "name" } },
        }),
      ),
  });
}

export function usePatternFolder(folderId: number) {
  return useQuery({
    queryKey: queryKeys.patternFolder(folderId),
    queryFn: async (): Promise<PatternFolder> =>
      unwrap(
        await api.GET("/api/v1/pattern-groups/{group_id}", {
          params: { path: { group_id: folderId } },
        }),
      ),
  });
}

/** A 204 reply has no body: only a failed one has something to throw. */
function noContent(result: { error?: unknown; response: Response }): void {
  if (!result.response.ok) unwrap({ error: result.error, response: result.response });
}

/** Her files and folders changed: refresh the library and every project. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
    void queryClient.invalidateQueries({ queryKey: queryKeys.myProjects });
  };
}

/** Group files she already has: into a new folder by name, or an existing one by id. */
export function useGroupIntoFolder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: {
      patternIds: number[];
      folder: { id: number } | { newName: string };
    }): Promise<PatternFolder> =>
      "id" in input.folder
        ? unwrap(
            await api.POST("/api/v1/pattern-groups/{group_id}/files", {
              params: { path: { group_id: input.folder.id } },
              body: { pattern_ids: input.patternIds },
            }),
          )
        : unwrap(
            await api.POST("/api/v1/pattern-groups", {
              body: { name: input.folder.newName, pattern_ids: input.patternIds },
            }),
          ),
    onSuccess: refresh,
  });
}

export function useRemoveFromFolder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { folderId: number; patternId: number }) => {
      noContent(
        await api.DELETE("/api/v1/pattern-groups/{group_id}/files/{pattern_id}", {
          params: { path: { group_id: input.folderId, pattern_id: input.patternId } },
        }),
      );
    },
    onSuccess: refresh,
  });
}

export function useRenameFolder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { folderId: number; name: string }): Promise<PatternFolder> =>
      unwrap(
        await api.PATCH("/api/v1/pattern-groups/{group_id}", {
          params: { path: { group_id: input.folderId } },
          body: { name: input.name },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Remove the folder; its files stay, each on its own. */
export function useUngroupFolder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (folderId: number) => {
      noContent(
        await api.POST("/api/v1/pattern-groups/{group_id}/ungroup", {
          params: { path: { group_id: folderId } },
        }),
      );
    },
    onSuccess: refresh,
  });
}

/** Move every file in the folder to Recently Deleted. */
export function useDeleteFolder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (folderId: number) =>
      unwrap(
        await api.POST("/api/v1/pattern-groups/{group_id}/delete", {
          params: { path: { group_id: folderId } },
        }),
      ),
    onSuccess: refresh,
  });
}

/**
 * Add a folder to a project: each of its files not already there is filed. A folder
 * already wholly in the project counts as added.
 */
export function useAddFolderToProject() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { projectId: number; folderId: number; size?: string }) => {
      await addFolder(input.projectId, input.folderId, input.size);
    },
    onSettled: refresh,
  });
}

async function addFolder(projectId: number, folderId: number, size?: string) {
  try {
    unwrap(
      await api.POST("/api/v1/projects/{project_id}/pattern-groups", {
        params: { path: { project_id: projectId } },
        body: { group_id: folderId, size: size ?? null },
      }),
    );
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "group_already_in_project") throw error;
  }
}

/** Take a folder out of a project. Its files stay in her library. */
export function useRemoveFolderFromProject() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { projectId: number; folderId: number }) => {
      noContent(
        await api.DELETE("/api/v1/projects/{project_id}/pattern-groups/{group_id}", {
          params: { path: { project_id: input.projectId, group_id: input.folderId } },
        }),
      );
    },
    onSuccess: refresh,
  });
}
