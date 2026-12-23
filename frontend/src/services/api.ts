import type {
  ExportFormat,
  ExportMode,
  ExportQuality,
  ExportResponse,
  JobInfo,
  Mp3Bitrate,
  SeparationModelSpec,
  Spatial8DConfig,
  StorageStats,
  StudioTrack,
  TrackEffectsConfig,
  UploadResult,
} from "../types/studio";

const SETTINGS_API_KEY = "ai_audio_studio_api_base_url";
const CHUNK_THRESHOLD_BYTES = 4 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 2 * 1024 * 1024;

export function getApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(SETTINGS_API_KEY);
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, "");
  } catch {
    // ignore storage access issues
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (envUrl && envUrl.trim()) return envUrl.trim().replace(/\/+$/, "");
  // Empty string uses Vite dev proxy (/api) or same-origin deployment
  return "";
}

export function setApiBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, "");
  if (!cleaned) {
    localStorage.removeItem(SETTINGS_API_KEY);
  } else {
    localStorage.setItem(SETTINGS_API_KEY, cleaned);
  }
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = getApiBaseUrl();
  if (!base) return pathOrUrl;
  return `${base}${pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`}`;
}

export class ApiClientError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
  }
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(resolveApiUrl(path), init);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network connection failed";
    throw new ApiClientError(`Backend unreachable (${msg}). Check server URL in Settings.`, 0);
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data && typeof data.detail === "string") detail = data.detail;
    } catch {
      // fallback to status text
    }
    throw new ApiClientError(detail, res.status);
  }

  return (await res.json()) as T;
}

export const studioApi = {
  async health(): Promise<{
    status: string;
    ffmpeg_ready: boolean;
    models_count: number;
    supported_input_formats: string[];
    supported_export_formats: string[];
    supported_mp3_bitrates: number[];
  }> {
    return fetchJson("/api/health");
  },

  async listModels(): Promise<SeparationModelSpec[]> {
    const data = await fetchJson<{ models: SeparationModelSpec[] }>("/api/models");
    return data.models;
  },

  async getStorageStats(): Promise<StorageStats> {
    return fetchJson("/api/storage/stats");
  },

  async uploadAudio(
    file: File,
    projectId: string,
    onProgress?: (pct: number) => void
  ): Promise<UploadResult> {
    if (file.size <= CHUNK_THRESHOLD_BYTES) {
      onProgress?.(25);
      const fd = new FormData();
      fd.append("project_id", projectId);
      fd.append("file", file, file.name);
      const res = await fetchJson<UploadResult>("/api/upload", {
        method: "POST",
        body: fd,
      });
      onProgress?.(100);
      return res;
    }

    // Chunked upload for large audio files
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE_BYTES);
    const uploadId = `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    let finalResult: UploadResult | null = null;

    for (let idx = 0; idx < totalChunks; idx++) {
      const start = idx * CHUNK_SIZE_BYTES;
      const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
      const chunk = file.slice(start, end);
      const fd = new FormData();
      fd.append("project_id", projectId);
      fd.append("upload_id", uploadId);
      fd.append("chunk_index", String(idx));
      fd.append("total_chunks", String(totalChunks));
      fd.append("original_filename", file.name);
      fd.append("file", chunk, `${file.name}.part`);

      const resp = await fetchJson<UploadResult & { status: string }>("/api/upload", {
        method: "POST",
        body: fd,
      });
      onProgress?.(Math.round(((idx + 1) / totalChunks) * 100));
      if (resp.status === "uploaded") {
        finalResult = resp;
      }
    }

    if (!finalResult) {
      throw new ApiClientError("Chunked upload completed without final assembly response.", 500);
    }
    return finalResult;
  },

  async startSeparation(params: {
    file_id: string;
    project_id: string;
    model: string;
    output_format: "wav" | "flac" | "mp3";
    shifts?: number;
  }): Promise<JobInfo> {
    return fetchJson("/api/separate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  async getJob(jobId: string): Promise<JobInfo> {
    return fetchJson(`/api/jobs/${encodeURIComponent(jobId)}`);
  },

  async listJobs(projectId?: string): Promise<JobInfo[]> {
    const q = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
    const data = await fetchJson<{ jobs: JobInfo[] }>(`/api/jobs${q}`);
    return data.jobs;
  },

  async cancelJob(jobId: string): Promise<JobInfo> {
    return fetchJson(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    });
  },

  async getStems(jobId: string): Promise<JobInfo["result"]> {
    return fetchJson(`/api/stems/${encodeURIComponent(jobId)}`);
  },

  async exportProject(params: {
    projectId: string;
    title: string;
    mode: ExportMode;
    tracks: StudioTrack[];
    masterVolume: number;
    masterEffects: TrackEffectsConfig;
    spatial8D: Spatial8DConfig;
    format: ExportFormat;
    quality: ExportQuality;
    mp3BitrateKbps?: Mp3Bitrate;
    sampleRate: 44100 | 48000;
    asyncJob?: boolean;
  }): Promise<ExportResponse | JobInfo> {
    const payload = {
      project_id: params.projectId,
      title: params.title,
      mode: params.mode,
      tracks: params.tracks.map((t) => ({
        track_id: t.id,
        name: t.name,
        stem_category: t.stemCategory,
        file_id: t.fileId ?? null,
        job_id: t.jobId ?? null,
        stem_name: t.stemName ?? null,
        offset_sec: t.offsetSec,
        trim_start_sec: t.trimStartSec,
        trim_end_sec: t.trimEndSec,
        volume: t.volume,
        pan: t.pan,
        solo: t.solo,
        muted: t.muted,
        selected: t.selected,
        crossfade_in_sec: t.crossfadeInSec,
        crossfade_out_sec: t.crossfadeOutSec,
        effects: t.effects,
      })),
      master_volume: params.masterVolume,
      master_effects: params.masterEffects,
      spatial_8d: params.spatial8D,
      format: params.format,
      quality: params.quality,
      mp3_bitrate_kbps: params.format === "mp3" ? params.mp3BitrateKbps ?? null : null,
      sample_rate: params.sampleRate,
      async_job: params.asyncJob ?? false,
    };

    return fetchJson("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  async convertAudio(params: {
    fileId: string;
    projectId: string;
    format: ExportFormat;
    quality: ExportQuality;
    mp3BitrateKbps?: Mp3Bitrate;
    sampleRate: 44100 | 48000;
    effects?: TrackEffectsConfig;
    spatial8D?: Spatial8DConfig;
  }): Promise<ExportResponse> {
    return fetchJson("/api/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file_id: params.fileId,
        project_id: params.projectId,
        format: params.format,
        quality: params.quality,
        mp3_bitrate_kbps: params.format === "mp3" ? params.mp3BitrateKbps ?? null : null,
        sample_rate: params.sampleRate,
        effects: params.effects ?? null,
        spatial_8d: params.spatial8D ?? null,
      }),
    });
  },

  async deleteProjectBackend(projectId: string): Promise<{ status: string; deleted_files: number; freed_bytes: number }> {
    return fetchJson(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: "DELETE",
    });
  },
};
