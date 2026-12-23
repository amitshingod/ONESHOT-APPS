import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  DEFAULT_SPATIAL_8D,
  DEFAULT_TRACK_EFFECTS,
  type StudioProject,
} from "../types/studio";

interface AudioBlobRecord {
  key: string;
  projectId: string;
  filename: string;
  mimeType: string;
  blob: Blob;
  sizeBytes: number;
  createdAt: string;
}

interface StudioDBSchema extends DBSchema {
  projects: {
    key: string;
    value: StudioProject;
    indexes: { "by-updated": string };
  };
  audioBlobs: {
    key: string;
    value: AudioBlobRecord;
    indexes: { "by-project": string };
  };
  settings: {
    key: string;
    value: { key: string; value: unknown };
  };
}

const DB_NAME = "ai_audio_studio_db";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<StudioDBSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<StudioDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<StudioDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("projects")) {
          const projStore = db.createObjectStore("projects", { keyPath: "id" });
          projStore.createIndex("by-updated", "updatedAt");
        }
        if (!db.objectStoreNames.contains("audioBlobs")) {
          const blobStore = db.createObjectStore("audioBlobs", { keyPath: "key" });
          blobStore.createIndex("by-project", "projectId");
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
      },
    });
  }
  return dbPromise;
}

export function createEmptyProject(name = "Untitled Studio Session"): StudioProject {
  const now = new Date().toISOString();
  const rand = Math.random().toString(36).slice(2, 8);
  return {
    id: `proj_${Date.now().toString(36)}_${rand}`,
    name: name.trim() || "Untitled Studio Session",
    createdAt: now,
    updatedAt: now,
    bpm: 120,
    masterVolume: 1.0,
    masterEffects: { ...DEFAULT_TRACK_EFFECTS },
    spatial8D: { ...DEFAULT_SPATIAL_8D },
    tracks: [],
    separationJobIds: [],
  };
}

export async function listProjects(): Promise<StudioProject[]> {
  const db = await getDb();
  const items = await db.getAll("projects");
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(projectId: string): Promise<StudioProject | undefined> {
  const db = await getDb();
  return db.get("projects", projectId);
}

export async function saveProject(project: StudioProject): Promise<StudioProject> {
  const db = await getDb();
  const updated: StudioProject = {
    ...project,
    updatedAt: new Date().toISOString(),
  };
  await db.put("projects", updated);
  return updated;
}

export async function renameProject(projectId: string, newName: string): Promise<StudioProject | null> {
  const existing = await getProject(projectId);
  if (!existing) return null;
  const updated = {
    ...existing,
    name: newName.trim() || existing.name,
    updatedAt: new Date().toISOString(),
  };
  return saveProject(updated);
}

export async function duplicateProject(projectId: string): Promise<StudioProject | null> {
  const existing = await getProject(projectId);
  if (!existing) return null;
  const now = new Date().toISOString();
  const newId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const cloned: StudioProject = {
    ...structuredClone(existing),
    id: newId,
    name: `${existing.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
    tracks: existing.tracks.map((tr) => ({
      ...structuredClone(tr),
      id: `trk_${Math.random().toString(36).slice(2, 10)}`,
    })),
  };
  return saveProject(cloned);
}

export async function deleteProject(projectId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["projects", "audioBlobs"], "readwrite");
  await tx.objectStore("projects").delete(projectId);
  const blobIndex = tx.objectStore("audioBlobs").index("by-project");
  const keys = await blobIndex.getAllKeys(projectId);
  for (const key of keys) {
    await tx.objectStore("audioBlobs").delete(key);
  }
  await tx.done;
}

export async function saveLocalAudioBlob(
  key: string,
  projectId: string,
  filename: string,
  blob: Blob
): Promise<void> {
  const db = await getDb();
  await db.put("audioBlobs", {
    key,
    projectId,
    filename,
    mimeType: blob.type || "audio/wav",
    blob,
    sizeBytes: blob.size,
    createdAt: new Date().toISOString(),
  });
}

export async function getLocalAudioBlob(key: string): Promise<Blob | null> {
  const db = await getDb();
  const rec = await db.get("audioBlobs", key);
  return rec ? rec.blob : null;
}

export function serializeProjectSettings(project: StudioProject): string {
  const exportPayload = {
    schema: "ai-audio-studio/project-settings/v1",
    exportedAt: new Date().toISOString(),
    project: {
      name: project.name,
      bpm: project.bpm,
      masterVolume: project.masterVolume,
      masterEffects: project.masterEffects,
      spatial8D: project.spatial8D,
      tracks: project.tracks.map((t) => ({
        ...t,
        // Strip transient blob keys so arrangement & DSP settings remain lightweight and portable
        localBlobKey: undefined,
      })),
      notes: project.notes ?? "",
    },
  };
  return JSON.stringify(exportPayload, null, 2);
}

export function parseImportedProjectSettings(jsonText: string): StudioProject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid JSON file: could not parse project settings.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid project settings structure.");
  }

  const root = parsed as Record<string, unknown>;
  const rawProject = (root.project && typeof root.project === "object" ? root.project : root) as Record<
    string,
    unknown
  >;

  if (typeof rawProject.name !== "string" || !Array.isArray(rawProject.tracks)) {
    throw new Error("Settings JSON is missing required 'name' or 'tracks' fields.");
  }

  const base = createEmptyProject(rawProject.name);
  return {
    ...base,
    bpm: typeof rawProject.bpm === "number" ? rawProject.bpm : base.bpm,
    masterVolume: typeof rawProject.masterVolume === "number" ? rawProject.masterVolume : 1.0,
    masterEffects:
      rawProject.masterEffects && typeof rawProject.masterEffects === "object"
        ? { ...DEFAULT_TRACK_EFFECTS, ...(rawProject.masterEffects as Partial<typeof DEFAULT_TRACK_EFFECTS>) }
        : { ...DEFAULT_TRACK_EFFECTS },
    spatial8D:
      rawProject.spatial8D && typeof rawProject.spatial8D === "object"
        ? { ...DEFAULT_SPATIAL_8D, ...(rawProject.spatial8D as Partial<typeof DEFAULT_SPATIAL_8D>) }
        : { ...DEFAULT_SPATIAL_8D },
    tracks: rawProject.tracks.map((item: Record<string, unknown>, idx: number) => ({
      id: typeof item.id === "string" ? item.id : `trk_imp_${idx}_${Date.now().toString(36)}`,
      name: typeof item.name === "string" ? item.name : `Track ${idx + 1}`,
      stemCategory: (typeof item.stemCategory === "string" ? item.stemCategory : "custom") as StudioProject["tracks"][0]["stemCategory"],
      color: typeof item.color === "string" ? item.color : "#3B9EFF",
      fileId: typeof item.fileId === "string" ? item.fileId : undefined,
      jobId: typeof item.jobId === "string" ? item.jobId : undefined,
      stemName: typeof item.stemName === "string" ? item.stemName : undefined,
      sourceUrl: typeof item.sourceUrl === "string" ? item.sourceUrl : undefined,
      durationSec: typeof item.durationSec === "number" ? item.durationSec : 0,
      sampleRate: typeof item.sampleRate === "number" ? item.sampleRate : 44100,
      channels: typeof item.channels === "number" ? item.channels : 2,
      format: typeof item.format === "string" ? item.format : "wav",
      sizeBytes: typeof item.sizeBytes === "number" ? item.sizeBytes : 0,
      peaks: Array.isArray(item.peaks) ? (item.peaks as number[]) : [],
      offsetSec: typeof item.offsetSec === "number" ? item.offsetSec : 0,
      trimStartSec: typeof item.trimStartSec === "number" ? item.trimStartSec : 0,
      trimEndSec: typeof item.trimEndSec === "number" ? item.trimEndSec : 0,
      volume: typeof item.volume === "number" ? item.volume : 1,
      pan: typeof item.pan === "number" ? item.pan : 0,
      solo: Boolean(item.solo),
      muted: Boolean(item.muted),
      selected: item.selected !== undefined ? Boolean(item.selected) : true,
      crossfadeInSec: typeof item.crossfadeInSec === "number" ? item.crossfadeInSec : 0,
      crossfadeOutSec: typeof item.crossfadeOutSec === "number" ? item.crossfadeOutSec : 0,
      effects:
        item.effects && typeof item.effects === "object"
          ? { ...DEFAULT_TRACK_EFFECTS, ...(item.effects as Partial<typeof DEFAULT_TRACK_EFFECTS>) }
          : { ...DEFAULT_TRACK_EFFECTS },
    })),
    notes: typeof rawProject.notes === "string" ? rawProject.notes : "",
  };
}

export interface LocalStorageQuotaInfo {
  usageBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  percentUsed: number;
  lowStorageWarning: boolean;
  localBlobBytes: number;
  projectCount: number;
}

export async function getLocalStorageQuota(): Promise<LocalStorageQuotaInfo> {
  const db = await getDb();
  const projects = await db.getAll("projects");
  const blobs = await db.getAll("audioBlobs");
  const localBlobBytes = blobs.reduce((acc, b) => acc + (b.sizeBytes || 0), 0);

  let usageBytes = localBlobBytes;
  let quotaBytes = 512 * 1024 * 1024;
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === "number") usageBytes = est.usage;
      if (typeof est.quota === "number" && est.quota > 0) quotaBytes = est.quota;
    }
  } catch {
    // fallback to computed IndexedDB estimate
  }

  const remainingBytes = Math.max(0, quotaBytes - usageBytes);
  const percentUsed = quotaBytes > 0 ? Math.min(100, (usageBytes / quotaBytes) * 100) : 0;
  const lowStorageWarning = remainingBytes < 150 * 1024 * 1024 || percentUsed > 85;

  return {
    usageBytes,
    quotaBytes,
    remainingBytes,
    percentUsed: Math.round(percentUsed * 10) / 10,
    lowStorageWarning,
    localBlobBytes,
    projectCount: projects.length,
  };
}
