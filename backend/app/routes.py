"""FastAPI route definitions for AI Audio Studio."""

from __future__ import annotations

import asyncio
import mimetypes
import shutil
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, JSONResponse

from .audio_dsp import AudioDSPError, run_convert_sync, run_export_sync
from .config import (
    MAX_UPLOAD_BYTES,
    SUPPORTED_EXPORT_FORMATS,
    SUPPORTED_INPUT_EXTENSIONS,
    SUPPORTED_MODELS,
    SUPPORTED_MP3_BITRATES,
)
from .jobs import job_manager
from .models import (
    ChunkUploadResponse,
    ConvertRequest,
    ExportRequest,
    SeparateRequest,
    UploadResponse,
)
from .storage import (
    StorageError,
    compute_waveform_peaks,
    delete_project_storage,
    ensure_storage_dirs,
    get_file_record,
    get_storage_stats,
    new_upload_target,
    probe_audio_file,
    register_file_record,
    sanitize_filename,
    validate_safe_id,
    validate_upload_extension,
)

router = APIRouter(prefix="/api")


def _media_type_for(path: Path) -> str:
    ext = path.suffix.lower()
    mapping = {
        ".wav": "audio/wav",
        ".mp3": "audio/mpeg",
        ".flac": "audio/flac",
        ".aac": "audio/aac",
        ".m4a": "audio/mp4",
        ".ogg": "audio/ogg",
        ".opus": "audio/opus",
        ".webm": "audio/webm",
        ".zip": "application/zip",
    }
    return mapping.get(ext) or mimetypes.guess_type(str(path))[0] or "application/octet-stream"


@router.get("/health")
async def health() -> dict:
    ffmpeg_ok = shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None
    return {
        "status": "ok",
        "ffmpeg_ready": ffmpeg_ok,
        "models_count": len(SUPPORTED_MODELS),
        "supported_input_formats": sorted(e.lstrip(".") for e in SUPPORTED_INPUT_EXTENSIONS),
        "supported_export_formats": sorted(SUPPORTED_EXPORT_FORMATS),
        "supported_mp3_bitrates": sorted(SUPPORTED_MP3_BITRATES),
    }


@router.get("/models")
async def list_models() -> dict:
    return {"models": list(SUPPORTED_MODELS.values())}


@router.get("/storage/stats")
async def storage_stats() -> dict:
    return get_storage_stats()


@router.post("/upload")
async def upload_audio(
    file: UploadFile = File(...),
    project_id: str = Form("default"),
    upload_id: Optional[str] = Form(None),
    chunk_index: Optional[int] = Form(None),
    total_chunks: Optional[int] = Form(None),
    original_filename: Optional[str] = Form(None),
):
    """
    Upload audio (single-shot multipart OR chunked upload via upload_id/chunk_index/total_chunks).
    Validates extension, byte limit, and actual FFprobe audio stream integrity.
    """
    try:
        safe_pid = validate_safe_id(project_id, "project_id")
        clean_name = sanitize_filename(original_filename or file.filename or "audio.wav")
        ext = validate_upload_extension(clean_name)
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    dirs = ensure_storage_dirs()

    # Chunked upload mode
    if chunk_index is not None and total_chunks is not None:
        if total_chunks < 1 or chunk_index < 0 or chunk_index >= total_chunks:
            raise HTTPException(status_code=400, detail="Invalid chunk_index or total_chunks.")
        try:
            safe_uid = validate_safe_id(upload_id or f"up_{uuid.uuid4().hex[:12]}", "upload_id")
        except StorageError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        chunk_dir = dirs["chunks"] / safe_pid / safe_uid
        chunk_dir.mkdir(parents=True, exist_ok=True)
        chunk_file = chunk_dir / f"part_{chunk_index:06d}"

        written = 0
        with chunk_file.open("wb") as out:
            while True:
                buf = await file.read(1024 * 1024)
                if not buf:
                    break
                written += len(buf)
                if written > MAX_UPLOAD_BYTES:
                    chunk_file.unlink(missing_ok=True)
                    raise HTTPException(status_code=413, detail="Chunk exceeds maximum upload size.")
                out.write(buf)

        received_parts = sorted(chunk_dir.glob("part_*"))
        if len(received_parts) < total_chunks:
            return ChunkUploadResponse(
                status="chunk_received",
                upload_id=safe_uid,
                chunk_index=chunk_index,
                total_chunks=total_chunks,
            )

        # Assemble chunks cleanly
        file_id, dest_path = new_upload_target(safe_pid, ext)
        total_written = 0
        try:
            with dest_path.open("wb") as merged:
                for idx in range(total_chunks):
                    part_path = chunk_dir / f"part_{idx:06d}"
                    if not part_path.exists():
                        raise HTTPException(status_code=400, detail=f"Missing chunk {idx}.")
                    with part_path.open("rb") as pf:
                        while True:
                            buf = pf.read(1024 * 1024)
                            if not buf:
                                break
                            total_written += len(buf)
                            if total_written > MAX_UPLOAD_BYTES:
                                raise HTTPException(status_code=413, detail="Assembled file exceeds max upload size.")
                            merged.write(buf)
        finally:
            shutil.rmtree(chunk_dir, ignore_errors=True)

        try:
            metadata = await asyncio.to_thread(probe_audio_file, dest_path, ext)
            peaks = await asyncio.to_thread(compute_waveform_peaks, dest_path)
            rec = register_file_record(file_id, safe_pid, clean_name, dest_path, metadata, peaks)
        except StorageError as exc:
            dest_path.unlink(missing_ok=True)
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        return ChunkUploadResponse(
            status="uploaded",
            upload_id=safe_uid,
            chunk_index=chunk_index,
            total_chunks=total_chunks,
            file_id=rec.file_id,
            project_id=rec.project_id,
            filename=rec.filename,
            metadata=rec.metadata,
            peaks=rec.peaks,
            stream_url=f"/api/files/{rec.file_id}",
        )

    # Standard single-shot upload
    file_id, dest_path = new_upload_target(safe_pid, ext)
    total_written = 0
    try:
        with dest_path.open("wb") as out:
            while True:
                buf = await file.read(1024 * 1024)
                if not buf:
                    break
                total_written += len(buf)
                if total_written > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds maximum allowed upload size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                    )
                out.write(buf)
    except HTTPException:
        dest_path.unlink(missing_ok=True)
        raise

    try:
        metadata = await asyncio.to_thread(probe_audio_file, dest_path, ext)
        peaks = await asyncio.to_thread(compute_waveform_peaks, dest_path)
        rec = register_file_record(file_id, safe_pid, clean_name, dest_path, metadata, peaks)
    except StorageError as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return UploadResponse(
        file_id=rec.file_id,
        project_id=rec.project_id,
        filename=rec.filename,
        metadata=rec.metadata,
        peaks=rec.peaks,
        stream_url=f"/api/files/{rec.file_id}",
    )


@router.get("/files/{file_id}")
async def get_uploaded_file(file_id: str, download: bool = Query(False)):
    try:
        rec = get_file_record(file_id)
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    path = rec.abs_path()
    headers = {}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{rec.filename}"'
    return FileResponse(path, media_type=_media_type_for(path), headers=headers)


@router.post("/separate")
async def separate_audio(req: SeparateRequest):
    try:
        job = await job_manager.enqueue_separation(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return job.to_response()


@router.get("/jobs")
async def list_jobs(project_id: Optional[str] = Query(None)):
    try:
        return {"jobs": job_manager.list_jobs(project_id)}
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/jobs/{job_id}")
async def get_job_status(job_id: str):
    try:
        job = job_manager.get_job(job_id)
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return job.to_response()


@router.post("/jobs/{job_id}/cancel")
async def cancel_job(job_id: str):
    try:
        job = await job_manager.cancel_job(job_id)
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return job.to_response()


@router.get("/stems/{job_id}")
async def get_stems_manifest_or_file(
    job_id: str,
    stem: Optional[str] = Query(None),
    download: bool = Query(False),
):
    try:
        safe_jid = validate_safe_id(job_id, "job_id")
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if stem:
        return await get_stem_audio(safe_jid, stem, download=download)
    if download:
        return await get_stems_zip(safe_jid)

    job = job_manager.jobs.get(safe_jid)
    if not job:
        raise HTTPException(status_code=404, detail=f"Separation job '{safe_jid}' not found.")
    if job.status != "completed" or not job.result:
        return JSONResponse(status_code=202, content={"job_id": safe_jid, "status": job.status, "progress": job.progress})
    return job.result


@router.get("/stems/{job_id}/zip")
async def get_stems_zip(job_id: str):
    try:
        safe_jid = validate_safe_id(job_id, "job_id")
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    dirs = ensure_storage_dirs()
    zip_path = dirs["stems"] / safe_jid / "stems.zip"
    if not zip_path.exists():
        raise HTTPException(status_code=404, detail="Stem ZIP package not found.")
    return FileResponse(
        zip_path,
        media_type="application/zip",
        filename=f"{safe_jid}_stems.zip",
    )


@router.get("/stems/{job_id}/{stem_name}")
async def get_stem_audio(job_id: str, stem_name: str, download: bool = Query(False)):
    try:
        safe_jid = validate_safe_id(job_id, "job_id")
        safe_stem = validate_safe_id(stem_name, "stem_name")
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    dirs = ensure_storage_dirs()
    stem_dir = dirs["stems"] / safe_jid
    if not stem_dir.exists():
        raise HTTPException(status_code=404, detail="Separated stems directory not found.")

    match: Optional[Path] = None
    for candidate in stem_dir.glob(f"{safe_stem}.*"):
        if candidate.is_file() and candidate.suffix.lower() in {".wav", ".flac", ".mp3"}:
            match = candidate
            break
    if not match:
        raise HTTPException(status_code=404, detail=f"Stem '{safe_stem}' not found for job '{safe_jid}'.")

    headers = {}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{match.name}"'
    return FileResponse(match, media_type=_media_type_for(match), headers=headers)


@router.post("/export")
async def export_audio(req: ExportRequest):
    if req.async_job:
        try:
            job = await job_manager.enqueue_export(req)
            return job.to_response()
        except StorageError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        result = await asyncio.to_thread(run_export_sync, req)
        return result
    except (AudioDSPError, StorageError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/exports/{project_id}/{export_id}/{filename}")
async def download_export(project_id: str, export_id: str, filename: str, download: bool = Query(True)):
    try:
        safe_pid = validate_safe_id(project_id, "project_id")
        validate_safe_id(export_id, "export_id")
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    clean_file = sanitize_filename(filename)
    dirs = ensure_storage_dirs()
    target = (dirs["exports"] / safe_pid / clean_file).resolve()
    base = (dirs["exports"] / safe_pid).resolve()
    if base not in target.parents or not target.exists():
        raise HTTPException(status_code=404, detail="Exported artifact not found.")

    headers = {}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{target.name}"'
    return FileResponse(target, media_type=_media_type_for(target), headers=headers)


@router.post("/convert")
async def convert_audio(req: ConvertRequest):
    try:
        result = await asyncio.to_thread(run_convert_sync, req)
        return result
    except (AudioDSPError, StorageError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/projects/{project_id}")
async def delete_project_resources(project_id: str):
    try:
        safe_pid = validate_safe_id(project_id, "project_id")
    except StorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    cancelled = await job_manager.cancel_project_jobs(safe_pid)
    summary = await asyncio.to_thread(delete_project_storage, safe_pid)
    return {
        "status": "deleted",
        "project_id": safe_pid,
        "cancelled_jobs": cancelled,
        **summary,
    }
