"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Client-side presentation preferences.
 *
 * They live in `localStorage` only — the server never needs them. The
 * `data-*` attributes on <html> are what the CSS reacts to, so changing a
 * preference never forces a React re-render of the whole tree.
 */
export interface UiPreferences {
  sound: boolean;
  motion: "full" | "reduced";
  scanlines: boolean;
}

export const DEFAULT_PREFERENCES: UiPreferences = {
  sound: true,
  motion: "full",
  scanlines: true,
};

const STORAGE_KEY = "pear.ui.preferences";

let cached: UiPreferences = DEFAULT_PREFERENCES;
let hydrated = false;
const listeners = new Set<() => void>();

function isPreferences(value: unknown): value is Partial<UiPreferences> {
  return typeof value === "object" && value !== null;
}

function load(): UiPreferences {
  if (typeof window === "undefined") {
    return DEFAULT_PREFERENCES;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PREFERENCES;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPreferences(parsed)) {
      return DEFAULT_PREFERENCES;
    }

    return {
      sound: typeof parsed.sound === "boolean" ? parsed.sound : DEFAULT_PREFERENCES.sound,
      motion: parsed.motion === "reduced" ? "reduced" : "full",
      scanlines:
        typeof parsed.scanlines === "boolean" ? parsed.scanlines : DEFAULT_PREFERENCES.scanlines,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function apply(preferences: UiPreferences): void {
  if (typeof document === "undefined") {
    return;
  }

  document.documentElement.dataset.motion = preferences.motion;
  document.documentElement.dataset.scanlines = preferences.scanlines ? "on" : "off";
}

/** Current preferences; safe to call during render because the result is cached. */
export function getPreferences(): UiPreferences {
  if (!hydrated && typeof window !== "undefined") {
    cached = load();
    hydrated = true;
  }
  return cached;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function setPreferences(patch: Partial<UiPreferences>): UiPreferences {
  const next: UiPreferences = { ...getPreferences(), ...patch };
  cached = next;
  hydrated = true;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode or a full quota — preferences stay in memory.
    }
  }

  apply(next);
  emit();
  return next;
}

export function usePreferences(): UiPreferences {
  const preferences = useSyncExternalStore(subscribe, getPreferences, () => DEFAULT_PREFERENCES);

  useEffect(() => {
    apply(preferences);
  }, [preferences]);

  useEffect(() => {
    function onStorage(event: StorageEvent): void {
      if (event.key !== STORAGE_KEY) {
        return;
      }
      cached = load();
      apply(cached);
      emit();
    }

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return preferences;
}
