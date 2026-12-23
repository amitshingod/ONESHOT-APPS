export type WorkspaceSection =
  | "dashboard"
  | "separator"
  | "studio"
  | "multitrack"
  | "spatial8d"
  | "effects"
  | "export"
  | "projects"
  | "settings";

export type StemCategory =
  | "vocals"
  | "drums"
  | "bass"
  | "guitar"
  | "piano"
  | "other"
  | "melody"
  | "background"
  | "custom";

export interface AudioMetadata {
  duration_sec: number;
  sample_rate: number;
  channels: number;
  codec: string;
  bitrate_kbps: number | null;
  size_bytes: number;
  format: string;
}

export interface TrackEffectsConfig {
  eq_low_db: number;
  eq_mid_db: number;
  eq_high_db: number;
  bass_boost_db: number;
  treble_db: number;
  compressor_enabled: boolean;
  compressor_threshold_db: number;
  compressor_ratio: number;
  reverb_mix: number;
  echo_mix: number;
  echo_delay_ms: number;
  noise_reduction_amount: number;
  pitch_semitones: number;
  speed_rate: number;
  fade_in_sec: number;
  fade_out_sec: number;
  stereo_width: number;
  normalize_enabled: boolean;
}

export const DEFAULT_TRACK_EFFECTS: TrackEffectsConfig = {
  eq_low_db: 0,
  eq_mid_db: 0,
  eq_high_db: 0,
  bass_boost_db: 0,
  treble_db: 0,
  compressor_enabled: false,
  compressor_threshold_db: -18,
  compressor_ratio: 4,
  reverb_mix: 0,
  echo_mix: 0,
  echo_delay_ms: 260,
  noise_reduction_amount: 0,
  pitch_semitones: 0,
  speed_rate: 1,
  fade_in_sec: 0,
  fade_out_sec: 0,
  stereo_width: 1,
  normalize_enabled: false,
};

export type Spatial8DPattern = "circular" | "left_to_right" | "right_to_left";
export type Spatial8DTarget = "mix" | "selected" | "vocals" | "bass" | "drums";

export interface Spatial8DConfig {
  enabled: boolean;
  pattern: Spatial8DPattern;
  speed_hz: number;
  width: number;
  depth: number;
  reverb_mix: number;
  echo_mix: number;
  target: Spatial8DTarget;
}

export const DEFAULT_SPATIAL_8D: Spatial8DConfig = {
  enabled: false,
  pattern: "circular",
  speed_hz: 0.14,
  width: 1.25,
  depth: 0.45,
  reverb_mix: 0.22,
  echo_mix: 0.1,
  target: "mix",
};

export interface StudioTrack {
  id: string;
  name: string;
  stemCategory: StemCategory;
  color: string;
  fileId?: string;
  jobId?: string;
  stemName?: string;
  localBlobKey?: string;
  sourceUrl?: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
  format: string;
  sizeBytes: number;
  peaks: number[];
  offsetSec: number;
  trimStartSec: number;
  trimEndSec: number;
  volume: number;
  pan: number;
  solo: boolean;
  muted: boolean;
  selected: boolean;
  crossfadeInSec: number;
  crossfadeOutSec: number;
  effects: TrackEffectsConfig;
}

export interface StudioProject {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  bpm: number;
  masterVolume: number;
  masterEffects: TrackEffectsConfig;
  spatial8D: Spatial8DConfig;
  tracks: StudioTrack[];
  separationJobIds: string[];
  notes?: string;
}

export interface SeparationModelSpec {
  id: string;
  name: string;
  engine: string;
  demucs_model: string;
  description: string;
  stems: string[];
  native_stems: string[];
  derived_stems: string[];
  derived_note: string;
  two_stems: string | null;
  shifts: number;
  speed_tier: string;
}

export interface StemResult {
  name: string;
  label: string;
  file_id: string;
  filename: string;
  format: string;
  size_bytes: number;
  duration_sec: number;
  sample_rate: number;
  channels: number;
  peak_dbfs: number;
  rms_dbfs: number;
  verified: boolean;
  derived: boolean;
  derivation_note: string | null;
  peaks: number[];
  stream_url: string;
  download_url: string;
}

export interface JobInfo {
  job_id: string;
  type: "separate" | "export";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: number;
  stage: string;
  message: string;
  project_id: string;
  model?: string | null;
  logs: string[];
  created_at: string;
  updated_at: string;
  result?: {
    job_id?: string;
    model?: string;
    model_name?: string;
    derived_note?: string;
    stems?: StemResult[];
    zip_url?: string;
    zip_size_bytes?: number;
    export_id?: string;
    filename?: string;
    format?: string;
    quality?: string;
    bitrate_kbps?: number | null;
    sample_rate?: number;
    duration_sec?: number;
    size_bytes?: number;
    download_url?: string;
    notice?: string | null;
  } | null;
  error?: string | null;
}

export interface UploadResult {
  status: string;
  file_id: string;
  project_id: string;
  filename: string;
  metadata: AudioMetadata;
  peaks: number[];
  stream_url: string;
}

export interface StorageStats {
  storage_mode: string;
  uploads_bytes: number;
  uploads_count: number;
  stems_bytes: number;
  stems_count: number;
  exports_bytes: number;
  exports_count: number;
  total_used_bytes: number;
  disk_free_bytes: number;
  disk_total_bytes: number;
  max_upload_mb: number;
  retention_hours: number;
}

export interface ExportResponse {
  export_id: string;
  filename: string;
  format: string;
  quality: string;
  bitrate_kbps: number | null;
  sample_rate: number;
  duration_sec: number;
  size_bytes: number;
  download_url: string;
  notice?: string | null;
}

export type ExportFormat = "mp3" | "wav" | "flac" | "aac";
export type ExportQuality = "low" | "standard" | "high" | "maximum";
export type Mp3Bitrate = 128 | 192 | 256 | 320;
export type ExportMode =
  | "original"
  | "stem"
  | "selected_tracks"
  | "complete_mix"
  | "8d_mix"
  | "zip_package";
