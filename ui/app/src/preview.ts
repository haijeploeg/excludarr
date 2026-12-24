import { useSyncExternalStore } from "react";
import { api, type Json } from "./api";

// One library preview is shared by Overview, Library and the sidebar count: evaluating every
// rule calls Radarr, Sonarr and JustWatch, so pages must not each trigger their own.
let cache: { revision: string; data: Json } | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Evaluate all rules for this config revision; reuses the stored result unless forced. */
export function loadPreview(revision: string, force = false): Promise<void> {
  if (!force && cache?.revision === revision) return Promise.resolve();
  inflight ??= (async () => {
    try {
      const data = await api("/preview", {});
      cache = { revision, data };
      listeners.forEach((notify) => notify());
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Forget the stored evaluation after a run changed the library. */
export function clearPreview() {
  cache = null;
  listeners.forEach((notify) => notify());
}

export function usePreview(revision: string): Json | null {
  const stored = useSyncExternalStore(subscribe, () => cache);
  return stored?.revision === revision ? stored.data : null;
}
