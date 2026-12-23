"""Secure filesystem & optional object storage management, audio probing, and waveform overview generation."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

from .config import (
    MAX_DURATION_SEC,
    MAX_UPLOAD_BYTES,
    OBJECT_STORAGE_MODE,
    S3_BUCKET,
    S3_ENDPOINT_URL,
    S3_REGION,
    STORAGE_DIR,
    SUPPORTED_INPUT_EXTENSIONS,
    TEMP_RETENTION_HOURS,
)
from .models import AudioMetadata

SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
SAFE_STEM_RE = re.compile(r"^[a-zA-Z0-9_-]{1,32}$")


class StorageError(Exception):
    """Domain error for invalid paths, uploads, or unsupported media."""


def validate_safe_id(value: str, label: str = "identifier") -> str:
    if not value or not SAFE_ID_RE.match(value):
        raise StorageError(f"Invalid {label}: must contain 1-64 alphanumeric, dash, or underscore characters.")
    return value


def sanitize_filename(name: str) -> str:
    base = Path(name).name
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "_", base).strip("._")
    return cleaned[:100] or "audio"


def ensure_storage_dirs() -> Dict[str, Path]:
    dirs = {
        "root": STORAGE_DIR,
        "uploads": STORAGE_DIR / "uploads",
        "chunks": STORAGE_DIR / "chunks",
        "stems": STORAGE_DIR / "stems",
        "exports": STORAGE_DIR / "exports",
        "index": STORAGE_DIR / "index",
    }
    for path in dirs.values():
        path.mkdir(parents=True, exist_ok=True)
    return dirs


def _assert_within_storage(path: Path) -> Path:
    resolved = path.resolve()
    root_resolved = STORAGE_DIR.resolve()
    if root_resolved not in resolved.parents and resolved != root_resolved:
        raise StorageError("Access outside temporary storage root is forbidden.")
    return resolved


@dataclass
class FileRecord:
    file_id: str
    project_id: str
    filename: str
    relative_path: str
    metadata: AudioMetadata
    peaks: List[float]
    created_at: float

    def abs_path(self) -> Path:
        return _assert_within_storage(STORAGE_DIR / self.relative_path)


class ObjectStorageAdapter:
    """Adapter interface allowing local disk or optional S3-compatible backing."""

    def mode(self) -> str:
        return "local"

    def persist_artifact(self, local_path: Path, key: str) -> str:
        return str(_assert_within_storage(local_path))


class S3ObjectStorageAdapter(ObjectStorageAdapter):
    """Optional S3-compatible adapter configured via env vars."""

    def __init__(self, bucket: str, region: str, endpoint_url: str) -> None:
        if not bucket:
            raise StorageError("OBJECT_STORAGE_MODE=s3 requires S3_BUCKET to be configured.")
        self.bucket = bucket
        self.region = region
        self.endpoint_url = endpoint_url

    def mode(self) -> str:
        return "s3"

    def persist_artifact(self, local_path: Path, key: str) -> str:
        # Keeps local cache path while returning deterministic s3 URI for external sync workers
        return f"s3://{self.bucket}/{key}"


def get_object_storage_adapter() -> ObjectStorageAdapter:
    if OBJECT_STORAGE_MODE == "s3" and S3_BUCKET:
        return S3ObjectStorageAdapter(S3_BUCKET, S3_REGION, S3_ENDPOINT_URL)
    return ObjectStorageAdapter()


def register_file_record(
    file_id: str,
    project_id: str,
    filename: str,
    abs_path: Path,
    metadata: AudioMetadata,
    peaks: List[float],
) -> FileRecord:
    dirs = ensure_storage_dirs()
    safe_fid = validate_safe_id(file_id, "file_id")
    safe_pid = validate_safe_id(project_id, "project_id")
    verified_path = _assert_within_storage(abs_path)
    rel_path = str(verified_path.relative_to(STORAGE_DIR.resolve()))
    payload = {
        "file_id": safe_fid,
        "project_id": safe_pid,
        "filename": filename,
        "relative_path": rel_path,
        "metadata": metadata.model_dump(),
        "peaks": peaks,
        "created_at": time.time(),
    }
    index_file = _assert_within_storage(dirs["index"] / f"{safe_fid}.json")
    index_file.write_text(json.dumps(payload), encoding="utf-8")
    return FileRecord(
        file_id=safe_fid,
        project_id=safe_pid,
        filename=filename,
        relative_path=rel_path,
        metadata=metadata,
        peaks=peaks,
        created_at=payload["created_at"],
    )


def get_file_record(file_id: str) -> FileRecord:
    dirs = ensure_storage_dirs()
    safe_fid = validate_safe_id(file_id, "file_id")
    index_file = _assert_within_storage(dirs["index"] / f"{safe_fid}.json")
    if not index_file.exists():
        raise FileNotFoundError(f"Audio file '{safe_fid}' not found.")
    data = json.loads(index_file.read_text(encoding="utf-8"))
    record = FileRecord(
        file_id=data["file_id"],
        project_id=data["project_id"],
        filename=data["filename"],
        relative_path=data["relative_path"],
        metadata=AudioMetadata(**data["metadata"]),
        peaks=data.get("peaks", []),
        created_at=float(data.get("created_at", 0.0)),
    )
    if not record.abs_path().exists():
        raise FileNotFoundError(f"Backing file for '{safe_fid}' no longer exists on disk.")
    return record


def probe_audio_file(file_path: Path, display_ext: Optional[str] = None) -> AudioMetadata:
    """Validate file as genuine decodable audio via ffprobe."""
    resolved = _assert_within_storage(file_path)
    if not resolved.exists():
        raise StorageError("Uploaded file missing on disk.")
    size_bytes = resolved.stat().st_size
    if size_bytes <= 0:
        raise StorageError("Uploaded file is empty (0 bytes).")
    if size_bytes > MAX_UPLOAD_BYTES:
        raise StorageError(f"File exceeds maximum allowed upload limit of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")

    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(resolved),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if proc.returncode != 0:
        raise StorageError("Invalid or unsupported audio file: media stream could not be decoded.")

    try:
        info = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise StorageError("Failed to inspect audio metadata.") from exc

    streams = info.get("streams", [])
    audio_streams = [s for s in streams if s.get("codec_type") == "audio"]
    if not audio_streams:
        raise StorageError("No valid audio stream found in uploaded file.")

    astream = audio_streams[0]
    fmt_info = info.get("format", {})

    duration_raw = astream.get("duration") or fmt_info.get("duration")
    try:
        duration_sec = float(duration_raw)
    except (TypeError, ValueError):
        duration_sec = 0.0

    # Fallback duration check via ffmpeg null decode if container omitted header duration (e.g., some webm)
    if duration_sec <= 0.0:
        probe_dur_cmd = [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(resolved),
            "-f",
            "null",
            "-",
        ]
        # Let's probe with ffprobe packets count/duration or decode size
        pcm_cmd = [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(resolved),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "8000",
            "-f",
            "s16le",
            "pipe:1",
        ]
        pcm_proc = subprocess.run(pcm_cmd, capture_output=True, timeout=45)
        if pcm_proc.returncode == 0 and len(pcm_proc.stdout) > 0:
            duration_sec = len(pcm_proc.stdout) / (2.0 * 8000.0)

    if duration_sec <= 0.01:
        raise StorageError("Audio duration is zero or invalid.")
    if duration_sec > MAX_DURATION_SEC:
        raise StorageError(f"Audio duration ({duration_sec:.1f}s) exceeds limit ({MAX_DURATION_SEC:.0f}s).")

    sample_rate = int(astream.get("sample_rate") or 44100)
    channels = int(astream.get("channels") or 2)
    codec = str(astream.get("codec_name") or "unknown")

    bitrate_raw = astream.get("bit_rate") or fmt_info.get("bit_rate")
    bitrate_kbps: Optional[int] = None
    if bitrate_raw:
        try:
            bitrate_kbps = max(1, int(round(int(bitrate_raw) / 1000)))
        except (TypeError, ValueError):
            bitrate_kbps = None

    ext = (display_ext or resolved.suffix).lstrip(".").lower() or str(fmt_info.get("format_name", "audio")).split(",")[0]

    return AudioMetadata(
        duration_sec=round(duration_sec, 4),
        sample_rate=sample_rate,
        channels=channels,
        codec=codec,
        bitrate_kbps=bitrate_kbps,
        size_bytes=size_bytes,
        format=ext,
    )


def compute_waveform_peaks(file_path: Path, num_points: int = 320) -> List[float]:
    """Extract normalized peak amplitude envelope via ffmpeg PCM downsample."""
    resolved = _assert_within_storage(file_path)
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(resolved),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "4000",
        "-f",
        "f32le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, timeout=45)
    if proc.returncode != 0 or not proc.stdout:
        return [0.0] * num_points

    samples = np.frombuffer(proc.stdout, dtype=np.float32)
    if samples.size == 0:
        return [0.0] * num_points

    samples = np.abs(samples)
    if samples.size < num_points:
        peaks = np.interp(np.linspace(0, samples.size - 1, num_points), np.arange(samples.size), samples)
    else:
        chunks = np.array_split(samples, num_points)
        peaks = np.array([float(np.max(chunk)) if chunk.size else 0.0 for chunk in chunks], dtype=np.float32)

    max_val = float(np.max(peaks)) if peaks.size else 1.0
    if max_val > 1e-6:
        peaks = peaks / max_val
    return [round(float(min(1.0, max(0.0, p))), 4) for p in peaks]


def validate_upload_extension(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_INPUT_EXTENSIONS:
        allowed = ", ".join(sorted(SUPPORTED_INPUT_EXTENSIONS))
        raise StorageError(f"Unsupported file extension '{ext or 'none'}'. Supported: {allowed}")
    return ext


def new_upload_target(project_id: str, ext: str) -> Tuple[str, Path]:
    dirs = ensure_storage_dirs()
    safe_pid = validate_safe_id(project_id, "project_id")
    file_id = f"aud_{uuid.uuid4().hex[:16]}"
    proj_dir = _assert_within_storage(dirs["uploads"] / safe_pid)
    proj_dir.mkdir(parents=True, exist_ok=True)
    target = _assert_within_storage(proj_dir / f"{file_id}{ext}")
    return file_id, target


def delete_project_storage(project_id: str) -> Dict[str, int]:
    dirs = ensure_storage_dirs()
    safe_pid = validate_safe_id(project_id, "project_id")
    deleted_files = 0
    freed_bytes = 0

    def _remove_tree(tree: Path) -> None:
        nonlocal deleted_files, freed_bytes
        if not tree.exists():
            return
        for item in tree.rglob("*"):
            if item.is_file():
                deleted_files += 1
                freed_bytes += item.stat().st_size
        shutil.rmtree(tree, ignore_errors=True)

    _remove_tree(_assert_within_storage(dirs["uploads"] / safe_pid))
    _remove_tree(_assert_within_storage(dirs["stems"] / safe_pid))
    _remove_tree(_assert_within_storage(dirs["exports"] / safe_pid))
    _remove_tree(_assert_within_storage(dirs["chunks"] / safe_pid))

    # Clean index records matching project_id
    for idx_file in dirs["index"].glob("*.json"):
        try:
            data = json.loads(idx_file.read_text(encoding="utf-8"))
            if data.get("project_id") == safe_pid:
                freed_bytes += idx_file.stat().st_size
                idx_file.unlink(missing_ok=True)
                deleted_files += 1
        except Exception:
            continue

    return {"deleted_files": deleted_files, "freed_bytes": freed_bytes}


def cleanup_expired_storage(retention_hours: float = TEMP_RETENTION_HOURS) -> Dict[str, int]:
    dirs = ensure_storage_dirs()
    cutoff = time.time() - (retention_hours * 3600.0)
    removed = 0
    freed = 0

    for idx_file in dirs["index"].glob("*.json"):
        try:
            data = json.loads(idx_file.read_text(encoding="utf-8"))
            if float(data.get("created_at", time.time())) < cutoff:
                rel = data.get("relative_path")
                if rel:
                    target = _assert_within_storage(STORAGE_DIR / rel)
                    if target.exists():
                        freed += target.stat().st_size
                        target.unlink(missing_ok=True)
                        removed += 1
                idx_file.unlink(missing_ok=True)
        except Exception:
            continue

    for category in ("chunks", "stems", "exports"):
        base = dirs[category]
        for file_path in base.rglob("*"):
            if file_path.is_file() and file_path.stat().st_mtime < cutoff:
                freed += file_path.stat().st_size
                file_path.unlink(missing_ok=True)
                removed += 1
    return {"removed_files": removed, "freed_bytes": freed}


def get_storage_stats() -> Dict[str, object]:
    dirs = ensure_storage_dirs()

    def _dir_size(path: Path) -> Tuple[int, int]:
        total = 0
        count = 0
        if path.exists():
            for item in path.rglob("*"):
                if item.is_file():
                    total += item.stat().st_size
                    count += 1
        return total, count

    uploads_bytes, uploads_count = _dir_size(dirs["uploads"])
    stems_bytes, stems_count = _dir_size(dirs["stems"])
    exports_bytes, exports_count = _dir_size(dirs["exports"])
    disk = shutil.disk_usage(STORAGE_DIR)

    return {
        "storage_mode": get_object_storage_adapter().mode(),
        "uploads_bytes": uploads_bytes,
        "uploads_count": uploads_count,
        "stems_bytes": stems_bytes,
        "stems_count": stems_count,
        "exports_bytes": exports_bytes,
        "exports_count": exports_count,
        "total_used_bytes": uploads_bytes + stems_bytes + exports_bytes,
        "disk_free_bytes": disk.free,
        "disk_total_bytes": disk.total,
        "max_upload_mb": MAX_UPLOAD_BYTES // (1024 * 1024),
        "retention_hours": TEMP_RETENTION_HOURS,
    }
