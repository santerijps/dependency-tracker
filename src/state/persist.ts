import type { Workspace } from "../model/types";
import { upgradeWorkspace } from "../model/upgrade";

const DB_NAME = "dependency-tracker";
const DB_VERSION = 1;
const PREFIX = "dependency-tracker:";

/** Shown in the workspace menu without loading whole workspaces. */
export interface WorkspaceMeta {
	id: string;
	name: string;
	nodeCount: number;
	updatedAt: number;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

function done(tx: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
	});
}

let dbPromise: Promise<IDBDatabase> | undefined;

function db(): Promise<IDBDatabase> {
	dbPromise ??= new Promise((resolve, reject) => {
		if (typeof indexedDB === "undefined") {
			reject(new Error("IndexedDB is not available"));
			return;
		}
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const d = req.result;
			if (!d.objectStoreNames.contains("workspaces"))
				d.createObjectStore("workspaces", { keyPath: "id" });
			if (!d.objectStoreNames.contains("meta"))
				d.createObjectStore("meta", { keyPath: "id" });
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
		req.onblocked = () => reject(new Error("Storage is blocked"));
	});
	return dbPromise;
}

export async function listWorkspaces(): Promise<WorkspaceMeta[]> {
	const d = await db();
	const all = await request<WorkspaceMeta[]>(
		d.transaction("meta").objectStore("meta").getAll(),
	);
	return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadWorkspace(
	id: string,
): Promise<Workspace | undefined> {
	const d = await db();
	const saved = await request<
		Parameters<typeof upgradeWorkspace>[0] | undefined
	>(d.transaction("workspaces").objectStore("workspaces").get(id));
	return saved && upgradeWorkspace(saved);
}

export function metaOf(ws: Workspace): WorkspaceMeta {
	return {
		id: ws.id,
		name: ws.name,
		nodeCount: Object.keys(ws.nodes).length,
		updatedAt: Date.now(),
	};
}

export async function saveWorkspace(ws: Workspace): Promise<void> {
	const d = await db();
	const tx = d.transaction(["workspaces", "meta"], "readwrite");
	tx.objectStore("workspaces").put(ws);
	tx.objectStore("meta").put(metaOf(ws));
	await done(tx);
}

export async function deleteWorkspace(id: string): Promise<void> {
	const d = await db();
	const tx = d.transaction(["workspaces", "meta"], "readwrite");
	tx.objectStore("workspaces").delete(id);
	tx.objectStore("meta").delete(id);
	await done(tx);
}

/* ---------- small settings in localStorage ---------- */

export function readSetting<T>(key: string, fallback: T): T {
	try {
		const raw = localStorage.getItem(PREFIX + key);
		return raw === null ? fallback : (JSON.parse(raw) as T);
	} catch {
		return fallback;
	}
}

export function writeSetting(key: string, value: unknown): void {
	try {
		if (value === undefined) localStorage.removeItem(PREFIX + key);
		else localStorage.setItem(PREFIX + key, JSON.stringify(value));
	} catch {
		// Settings are a convenience; losing them is fine.
	}
}
