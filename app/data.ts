// The library of saved drawings. A drawing is a name and the source of its draw
// function.

import { examples } from "./examples";

/** One named draw program in the library. */
export type Drawing = {
  readonly name: string;
  readonly source: string;
};

/** The saved library: every drawing, and which one is open. */
export type Library = {
  readonly drawings: ReadonlyArray<Drawing>;
  readonly currentName: string;
};

const STORAGE_KEY = "animator-library";

/** Sentinel <option> value that means "create a new drawing". */
export const NEW_DRAWING_VALUE = "__new__";

/** Starter source for a newly created drawing. */
export const NEW_DRAWING_SOURCE =
  "fn draw(shape_slider: Int) -> List(Path) {\n  []\n}\n";

// ── localStorage ──────────────────────────────────────────────────────────────

// localStorage can throw: when the browser blocks it for this site, or (on a
// write) when the site is out of space.

/** The string stored in localStorage under key, or null if there isn't one. */
export function storageGet(key: string): string | null {
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Store value in localStorage under key, replacing anything already there. If that
 * isn't possible, this logs the reason to the browser console.
 */
export function storageSet(key: string, value: string): void {
  try {
    globalThis.localStorage.setItem(key, value);
  } catch (error) {
    console.error(`Couldn't save: ${(error as Error).message}`);
  }
}

/** The default library: the built-in examples, with the first one open. */
export function defaultLibrary(): Library {
  const drawings = examples.map((e) => ({
    name: e.name,
    source: e.source,
  }));
  return { drawings, currentName: drawings[0]!.name };
}

/**
 * Restore the library from localStorage, or start from the examples when nothing
 * is saved (or the saved data is unreadable).
 */
export function loadLibrary(): Library {
  const raw = storageGet(STORAGE_KEY);
  if (raw === null) return defaultLibrary();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isLibrary(parsed)) return defaultLibrary();
    return parsed;
  } catch {
    return defaultLibrary();
  }
}

/** Persist the library so a reload keeps the drawings and the open selection. */
export function saveLibrary(library: Library): void {
  storageSet(STORAGE_KEY, JSON.stringify(library));
}

/** The drawing currently open in the library, or the first one if the name is missing. */
export function currentDrawing(library: Library): Drawing {
  return (
    library.drawings.find((d) => d.name === library.currentName) ??
    library.drawings[0]!
  );
}

function isLibrary(value: unknown): value is Library {
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (typeof record.currentName !== "string") return false;
  if (!Array.isArray(record.drawings) || record.drawings.length === 0) {
    return false;
  }
  for (const item of record.drawings) {
    if (item === null || typeof item !== "object") return false;
    const drawing = item as Record<string, unknown>;
    if (typeof drawing.name !== "string" || typeof drawing.source !== "string") {
      return false;
    }
  }
  return record.drawings.some(
    (d) => (d as Drawing).name === record.currentName,
  );
}

// ── The new-drawing prompt ────────────────────────────────────────────────────

/**
 * Prompt the user to name a new drawing; "" (empty string) means they cancelled or
 * left it blank.
 */
export function promptDrawingName(): string {
  return window.prompt("Name for the new drawing:") ?? "";
}
