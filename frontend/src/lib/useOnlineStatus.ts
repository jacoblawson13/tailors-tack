import { useSyncExternalStore } from "react";

/**
 * `navigator.onLine` reports the device's network status, not whether the API is healthy.
 * The browser fires online/offline events when the device's connectivity changes.
 * useSyncExternalStore also reads the current status when a tab returns to the foreground.
 */
function subscribeToConnectionChanges(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getOnlineSnapshot(): boolean {
  return navigator.onLine;
}

/** Whether the browser currently reports an active network connection. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeToConnectionChanges, getOnlineSnapshot, () => true);
}
