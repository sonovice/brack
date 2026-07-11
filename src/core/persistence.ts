import { openDB } from "idb";
import type { Patch } from "./patch";

const DATABASE = "browser-rack";
const AUTOSAVE_KEY = "autosave";

const database = () => openDB(DATABASE, 1, {
  upgrade(db) {
    if (!db.objectStoreNames.contains("patches")) db.createObjectStore("patches");
  },
});

export async function saveAutosave(patch: Patch): Promise<void> {
  const db = await database();
  const tx = db.transaction("patches", "readwrite");
  await tx.store.put(structuredClone(patch), AUTOSAVE_KEY);
  await tx.done;
}

export async function loadAutosave(): Promise<Patch | undefined> {
  return (await database()).get("patches", AUTOSAVE_KEY);
}

export async function clearAutosave(): Promise<void> {
  await (await database()).delete("patches", AUTOSAVE_KEY);
}

