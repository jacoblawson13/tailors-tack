import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";

import type { MenuItem } from "../components/ActionMenu";
import {
  listOfflineChoices,
  listOfflinePatterns,
  listOfflineProjects,
} from "../lib/offlineStorage";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import {
  chooseOffline,
  getDownloadProgress,
  requestOfflineSync,
  subscribeToDownloads,
} from "./offlineDownloads";
import { useCurrentUser } from "./queries";

/** Where one file or project stands on this device. */
export type OfflineState =
  /** Not chosen: nothing is kept on this device. */
  | "none"
  /** Chosen, waiting for its turn or for a connection. */
  | "waiting"
  /** Its bytes are arriving now; `fraction` says how far along. */
  | "downloading"
  /** Every byte is on this device. */
  | "downloaded"
  /** Chosen, but the last try failed; it will try again on the next pass. */
  | "failed";

export interface OfflineStatus {
  state: OfflineState;
  /** From 0 to 1; 1 once downloaded. */
  fraction: number;
  /** She turned "Make available offline" on for this exact item. */
  chosen: boolean;
  /** Kept because a project it is in was chosen; its own menu can't remove it. */
  inChosenProject: boolean;
}

const NONE: OfflineStatus = { state: "none", fraction: 0, chosen: false, inChosenProject: false };

/** Re-renders whenever a download moves on, finishes, or a copy is removed. */
export function useDownloadProgress() {
  return useSyncExternalStore(subscribeToDownloads, getDownloadProgress, getDownloadProgress);
}

/**
 * What is chosen and saved on this device, and the ⋯ menu item that turns
 * "Make available offline" on or off for a project or a file.
 */
export function useOfflineDownloads() {
  const { data: user } = useCurrentUser();
  const ownerId = user?.id;
  const online = useOnlineStatus();
  const progress = useDownloadProgress();
  const supported = typeof indexedDB !== "undefined";
  const saved = useQuery({
    queryKey: ["offline-downloads", ownerId, progress.revision],
    networkMode: "always",
    enabled: ownerId !== undefined && supported,
    staleTime: Infinity,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      if (ownerId === undefined) throw new Error("Sign in first.");
      const [choices, patterns, projects] = await Promise.all([
        listOfflineChoices(ownerId),
        listOfflinePatterns(ownerId),
        listOfflineProjects(ownerId),
      ]);
      return {
        files: new Set(choices.filter((c) => c.kind === "file").map((c) => c.itemId)),
        projects: new Set(choices.filter((c) => c.kind === "project").map((c) => c.itemId)),
        savedFiles: new Set(patterns.map((p) => p.id)),
        savedProjects: new Map(projects.map((p) => [p.projectId, p])),
      };
    },
  });
  const data = saved.data;

  const fileFraction = (id: number) =>
    data?.savedFiles.has(id) ? 1 : (progress.files.get(id) ?? 0);

  const fileInProject = (id: number) =>
    data
      ? [...data.savedProjects.values()].some((p) => p.files.some((f) => f.pattern_id === id))
      : false;

  const settle = (wanted: boolean, done: boolean, fraction: number, failed: boolean) => {
    if (!wanted) return "none" as const;
    if (done) return "downloaded" as const;
    if (failed) return "failed" as const;
    return fraction > 0 || progress.running ? ("downloading" as const) : ("waiting" as const);
  };

  const fileStatus = (id: number): OfflineStatus => {
    if (!data) return NONE;
    const chosen = data.files.has(id);
    const inChosenProject = fileInProject(id);
    const fraction = fileFraction(id);
    const done = data.savedFiles.has(id);
    return {
      state: settle(chosen || inChosenProject, done, fraction, progress.failed.has(id)),
      fraction,
      chosen,
      inChosenProject,
    };
  };

  /** Every file in a project and the folders inside it, as last downloaded. */
  const filesUnder = (projectId: number): number[] | null => {
    if (!data?.savedProjects.has(projectId)) return null;
    const ids = new Set<number>();
    const queue = [projectId];
    const seen = new Set<number>();
    while (queue.length) {
      const next = queue.shift();
      if (next === undefined || seen.has(next)) continue;
      seen.add(next);
      const record = data.savedProjects.get(next);
      if (!record) return null; // A folder inside is still being read.
      for (const file of record.files) ids.add(file.pattern_id);
      queue.push(...record.folders.map((folder) => folder.id));
    }
    return [...ids];
  };

  const projectStatus = (id: number): OfflineStatus => {
    if (!data) return NONE;
    const chosen = data.projects.has(id);
    const record = data.savedProjects.get(id);
    const inChosenProject = Boolean(record && record.chosenId !== id);
    const files = filesUnder(id);
    const wanted = chosen || inChosenProject;
    if (!wanted) return NONE;
    if (!files) {
      return {
        state: progress.running ? "downloading" : "waiting",
        fraction: 0,
        chosen,
        inChosenProject,
      };
    }
    const fraction = files.length
      ? files.reduce((sum, file) => sum + fileFraction(file), 0) / files.length
      : 1;
    const done = files.every((file) => data.savedFiles.has(file));
    const failed = files.some((file) => progress.failed.has(file));
    return { state: settle(true, done, fraction, failed), fraction, chosen, inChosenProject };
  };

  /**
   * The ⋯ menu item, or null when there is nothing to offer: no offline storage,
   * not signed in, kept by a project, or offline (the choice is saved on her
   * account, so changing it needs a connection).
   */
  const menuItem = (kind: "project" | "file", id: number): MenuItem | null => {
    if (!supported || ownerId === undefined || !data || !online) return null;
    const status = kind === "file" ? fileStatus(id) : projectStatus(id);
    if (status.chosen) {
      return {
        label: "Remove download",
        onSelect: () => void chooseOffline(ownerId, { kind, itemId: id }, false),
      };
    }
    if (status.inChosenProject) return null;
    return {
      label: "Make available offline",
      onSelect: () => void chooseOffline(ownerId, { kind, itemId: id }, true),
    };
  };

  return { fileStatus, projectStatus, menuItem, savedProjects: data?.savedProjects };
}

/**
 * Keep chosen downloads up to date: once the account is verified online, again
 * each time the connection comes back, and after anything she edits that a
 * download holds a copy of.
 */
export function useKeepDownloadsFresh(ownerId: number | undefined, canRun: boolean) {
  const online = useOnlineStatus();
  useEffect(() => {
    if (canRun && ownerId !== undefined && online) void requestOfflineSync(ownerId);
  }, [ownerId, canRun, online]);
}
