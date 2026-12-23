"""Pydantic schemas for AI Audio Studio backend APIs."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class AudioMetadata(BaseModel):
    duration_sec: float
    sample_rate: int
    channels: int
    codec: str
    bitrate_kbps: Optional[int] = None
    size_bytes: int
    format: str


class UploadResponse(BaseModel):
    status: str = "uploaded"
    file_id: str
    project_id: str
    filename: str
    metadata: AudioMetadata
    peaks: List[float]
    stream_url: str


class ChunkUploadResponse(BaseModel):
    status: Literal["chunk_received", "uploaded"]
    upload_id: str
    chunk_index: int
    total_chunks: int
    file_id: Optional[str] = None
    project_id: Optional[str] = None
    filename: Optional[str] = None
    metadata: Optional[AudioMetadata] = None
    peaks: Optional[List[float]] = None
    stream_url: Optional[str] = None


class SeparateRequest(BaseModel):
    file_id: str = Field(..., min_length=4, max_length=64)
    project_id: str = Field(default="default", min_length=1, max_length=64)
    model: str = Field(default="htdemucs")
    output_format: Literal["wav", "flac", "mp3"] = "wav"
    shifts: int = Field(default=1, ge=1, le=2)


class StemDescriptor(BaseModel):
    name: str
    label: str
    file_id: str
    filename: str
    format: str
    size_bytes: int
    duration_sec: float
    sample_rate: int
    channels: int
    peak_dbfs: float
    rms_dbfs: float
    verified: bool
    derived: bool = False
    derivation_note: Optional[str] = None
    peaks: List[float]
    stream_url: str
    download_url: str


class TrackEffectsConfig(BaseModel):
    eq_low_db: float = Field(default=0.0, ge=-15.0, le=15.0)
    eq_mid_db: float = Field(default=0.0, ge=-15.0, le=15.0)
    eq_high_db: float = Field(default=0.0, ge=-15.0, le=15.0)
    bass_boost_db: float = Field(default=0.0, ge=0.0, le=15.0)
    treble_db: float = Field(default=0.0, ge=-12.0, le=12.0)
    compressor_enabled: bool = False
    compressor_threshold_db: float = Field(default=-18.0, ge=-40.0, le=-2.0)
    compressor_ratio: float = Field(default=4.0, ge=1.0, le=12.0)
    reverb_mix: float = Field(default=0.0, ge=0.0, le=1.0)
    echo_mix: float = Field(default=0.0, ge=0.0, le=1.0)
    echo_delay_ms: float = Field(default=260.0, ge=50.0, le=900.0)
    noise_reduction_amount: float = Field(default=0.0, ge=0.0, le=1.0)
    pitch_semitones: float = Field(default=0.0, ge=-12.0, le=12.0)
    speed_rate: float = Field(default=1.0, ge=0.5, le=2.0)
    fade_in_sec: float = Field(default=0.0, ge=0.0, le=30.0)
    fade_out_sec: float = Field(default=0.0, ge=0.0, le=30.0)
    stereo_width: float = Field(default=1.0, ge=0.0, le=2.0)
    normalize_enabled: bool = False


class TrackMixItem(BaseModel):
    track_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(default="Track", max_length=120)
    stem_category: Optional[str] = None
    file_id: Optional[str] = None
    job_id: Optional[str] = None
    stem_name: Optional[str] = None
    offset_sec: float = Field(default=0.0, ge=0.0, le=3600.0)
    trim_start_sec: float = Field(default=0.0, ge=0.0, le=3600.0)
    trim_end_sec: Optional[float] = Field(default=None, ge=0.0, le=3600.0)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    pan: float = Field(default=0.0, ge=-1.0, le=1.0)
    solo: bool = False
    muted: bool = False
    selected: bool = True
    crossfade_in_sec: float = Field(default=0.0, ge=0.0, le=15.0)
    crossfade_out_sec: float = Field(default=0.0, ge=0.0, le=15.0)
    effects: TrackEffectsConfig = Field(default_factory=TrackEffectsConfig)


class Spatial8DConfig(BaseModel):
    enabled: bool = False
    pattern: Literal["circular", "left_to_right", "right_to_left"] = "circular"
    speed_hz: float = Field(default=0.14, ge=0.03, le=1.5)
    width: float = Field(default=1.25, ge=0.5, le=2.0)
    depth: float = Field(default=0.45, ge=0.0, le=1.0)
    reverb_mix: float = Field(default=0.22, ge=0.0, le=0.85)
    echo_mix: float = Field(default=0.1, ge=0.0, le=0.75)
    target: Literal["mix", "selected", "vocals", "bass", "drums"] = "mix"


class ExportRequest(BaseModel):
    project_id: str = Field(default="default", min_length=1, max_length=64)
    title: str = Field(default="studio_mix", max_length=120)
    mode: Literal[
        "original",
        "stem",
        "selected_tracks",
        "complete_mix",
        "8d_mix",
        "zip_package",
    ] = "complete_mix"
    tracks: List[TrackMixItem] = Field(default_factory=list)
    master_volume: float = Field(default=1.0, ge=0.0, le=2.0)
    master_effects: TrackEffectsConfig = Field(default_factory=TrackEffectsConfig)
    spatial_8d: Spatial8DConfig = Field(default_factory=Spatial8DConfig)
    format: Literal["mp3", "wav", "flac", "aac"] = "mp3"
    quality: Literal["low", "standard", "high", "maximum"] = "high"
    mp3_bitrate_kbps: Optional[Literal[128, 192, 256, 320]] = None
    sample_rate: Literal[44100, 48000] = 44100
    async_job: bool = False


class ExportResult(BaseModel):
    export_id: str
    filename: str
    format: str
    quality: str
    bitrate_kbps: Optional[int] = None
    sample_rate: int
    duration_sec: float
    size_bytes: int
    download_url: str
    notice: Optional[str] = None


class ConvertRequest(BaseModel):
    file_id: str = Field(..., min_length=4, max_length=64)
    project_id: str = Field(default="default", min_length=1, max_length=64)
    format: Literal["mp3", "wav", "flac", "aac"] = "mp3"
    quality: Literal["low", "standard", "high", "maximum"] = "high"
    mp3_bitrate_kbps: Optional[Literal[128, 192, 256, 320]] = None
    sample_rate: Literal[44100, 48000] = 44100
    effects: Optional[TrackEffectsConfig] = None
    spatial_8d: Optional[Spatial8DConfig] = None


class JobResponse(BaseModel):
    job_id: str
    type: Literal["separate", "export"]
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    progress: float = 0.0
    stage: str = "queued"
    message: str = ""
    project_id: str
    model: Optional[str] = None
    logs: List[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
