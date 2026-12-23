"""Background job queue manager supporting AI separation & audio export with cancellation and live logs."""

from __future__ import annotations

import asyncio
import json
import shutil
import sys
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .audio_dsp import run_export_sync
from .config import BASE_DIR, MAX_CONCURRENT_AI_JOBS, SUPPORTED_MODELS
from .models import ExportRequest, JobResponse, SeparateRequest
from .storage import ensure_storage_dirs, get_file_record, validate_safe_id


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class JobState:
    job_id: str
    type: str
    status: str
    progress: float
    stage: str
    message: str
    project_id: str
    model: Optional[str] = None
    logs: List[str] = field(default_factory=list)
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
    process: Optional[asyncio.subprocess.Process] = field(default=None, repr=False)
    cancel_requested: bool = False

    def append_log(self, line: str) -> None:
        ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
        self.logs.append(f"[{ts}] {line}")
        if len(self.logs) > 200:
            self.logs = self.logs[-200:]
        self.updated_at = _now_iso()

    def to_response(self) -> JobResponse:
        return JobResponse(
            job_id=self.job_id,
            type=self.type,  # type: ignore[arg-type]
            status=self.status,  # type: ignore[arg-type]
            progress=self.progress,
            stage=self.stage,
            message=self.message,
            project_id=self.project_id,
            model=self.model,
            logs=list(self.logs),
            created_at=self.created_at,
            updated_at=self.updated_at,
            result=self.result,
            error=self.error,
        )


class JobManager:
    def __init__(self) -> None:
        self.jobs: Dict[str, JobState] = {}
        self._queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
        self._workers: List[asyncio.Task[None]] = []
        self._started = False

    def start(self) -> None:
        if self._started:
            return
        self._started = True
        for i in range(max(1, MAX_CONCURRENT_AI_JOBS)):
            task = asyncio.create_task(self._worker_loop(i))
            self._workers.append(task)

    async def stop(self) -> None:
        for job in self.jobs.values():
            if job.process and job.process.returncode is None:
                try:
                    job.process.terminate()
                except ProcessLookupError:
                    pass
        for w in self._workers:
            w.cancel()
        self._workers.clear()
        self._started = False

    async def _worker_loop(self, worker_idx: int) -> None:
        while True:
            job_id, payload = await self._queue.get()
            try:
                job = self.jobs.get(job_id)
                if not job or job.cancel_requested:
                    continue
                if job.type == "separate":
                    await self._run_separation_job(job, payload)
                elif job.type == "export":
                    await self._run_export_job(job, payload)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                job = self.jobs.get(job_id)
                if job and job.status not in {"cancelled", "failed"}:
                    job.status = "failed"
                    job.stage = "failed"
                    job.error = str(exc)
                    job.message = str(exc)
                    job.append_log(f"ERROR: {exc}")
            finally:
                self._queue.task_done()

    async def enqueue_separation(self, req: SeparateRequest) -> JobState:
        self.start()
        if req.model not in SUPPORTED_MODELS:
            raise ValueError(f"Unsupported separation model '{req.model}'.")
        rec = get_file_record(req.file_id)
        safe_pid = validate_safe_id(req.project_id, "project_id")

        job_id = f"job_{uuid.uuid4().hex[:14]}"
        job = JobState(
            job_id=job_id,
            type="separate",
            status="queued",
            progress=0.0,
            stage="queued",
            message=f"Queued for AI separation ({SUPPORTED_MODELS[req.model]['name']}).",
            project_id=safe_pid,
            model=req.model,
        )
        job.append_log(f"Job queued for {rec.filename} using model {req.model}.")
        self.jobs[job_id] = job
        await self._queue.put((job_id, (req, rec.abs_path())))
        return job

    async def enqueue_export(self, req: ExportRequest) -> JobState:
        self.start()
        safe_pid = validate_safe_id(req.project_id, "project_id")
        job_id = f"expjob_{uuid.uuid4().hex[:12]}"
        job = JobState(
            job_id=job_id,
            type="export",
            status="queued",
            progress=0.0,
            stage="queued",
            message="Queued for audio mixdown and encoding.",
            project_id=safe_pid,
        )
        job.append_log(f"Export queued: {req.mode} -> {req.format.upper()}.")
        self.jobs[job_id] = job
        await self._queue.put((job_id, req))
        return job

    async def _run_export_job(self, job: JobState, req: ExportRequest) -> None:
        job.status = "running"
        job.stage = "rendering_mix"
        job.progress = 20.0
        job.message = "Rendering multitrack audio and applying DSP effects..."
        job.append_log("Rendering multitrack timeline & DSP chain...")

        result = await asyncio.to_thread(run_export_sync, req)
        if job.cancel_requested:
            job.status = "cancelled"
            job.stage = "cancelled"
            job.message = "Export cancelled."
            return

        job.progress = 100.0
        job.status = "completed"
        job.stage = "completed"
        job.message = f"Exported {result.filename} ({result.format.upper()})."
        job.result = result.model_dump()
        job.append_log(f"Export completed: {result.filename} ({result.size_bytes} bytes).")

    async def _run_separation_job(self, job: JobState, payload: tuple[SeparateRequest, Path]) -> None:
        req, input_path = payload
        dirs = ensure_storage_dirs()
        out_dir = dirs["stems"] / job.job_id
        out_dir.mkdir(parents=True, exist_ok=True)

        job.status = "running"
        job.stage = "initializing"
        job.progress = 2.0
        job.message = "Starting AI separation worker..."
        job.append_log("Launching isolated Demucs inference process.")

        cmd = [
            sys.executable,
            "-m",
            "app.demucs_worker",
            "--input",
            str(input_path),
            "--out-dir",
            str(out_dir),
            "--job-id",
            job.job_id,
            "--model-id",
            req.model,
            "--output-format",
            req.output_format,
            "--shifts",
            str(req.shifts),
        ]

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(BASE_DIR),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        job.process = proc

        assert proc.stdout is not None
        assert proc.stderr is not None

        stderr_lines: List[str] = []

        async def _read_stderr() -> None:
            while True:
                line = await proc.stderr.readline()
                if not line:
                    break
                text = line.decode("utf-8", errors="ignore").strip()
                if text:
                    stderr_lines.append(text)

        stderr_task = asyncio.create_task(_read_stderr())

        while True:
            raw_line = await proc.stdout.readline()
            if not raw_line:
                break
            text = raw_line.decode("utf-8", errors="ignore").strip()
            if not text:
                continue
            try:
                evt = json.loads(text)
            except json.JSONDecodeError:
                job.append_log(text)
                continue

            etype = evt.get("type")
            if etype == "progress":
                job.progress = float(evt.get("progress", job.progress))
                job.stage = str(evt.get("stage", job.stage))
                job.message = str(evt.get("message", job.message))
                job.append_log(job.message)
            elif etype == "complete":
                job.progress = 100.0
                job.stage = "completed"
                job.status = "completed"
                job.message = str(evt.get("message", "Stem separation complete."))
                job.result = evt.get("result")  # type: ignore[assignment]
                job.append_log(job.message)
            elif etype == "error":
                job.error = str(evt.get("message", "Unknown separation failure"))
                job.append_log(f"ERROR: {job.error}")

        rc = await proc.wait()
        await stderr_task
        job.process = None

        if job.cancel_requested:
            job.status = "cancelled"
            job.stage = "cancelled"
            job.message = "Separation cancelled by user."
            shutil.rmtree(out_dir, ignore_errors=True)
            job.append_log("Worker stopped and temporary stems cleaned up.")
            return

        if rc != 0 or job.status != "completed":
            job.status = "failed"
            job.stage = "failed"
            if not job.error:
                tail = " | ".join(stderr_lines[-3:]) if stderr_lines else f"Worker exited with code {rc}"
                job.error = tail
            job.message = job.error
            shutil.rmtree(out_dir, ignore_errors=True)
            job.append_log(f"Job failed: {job.error}")

    async def cancel_job(self, job_id: str) -> JobState:
        safe_jid = validate_safe_id(job_id, "job_id")
        job = self.jobs.get(safe_jid)
        if not job:
            raise FileNotFoundError(f"Job '{safe_jid}' not found.")

        if job.status in {"completed", "failed", "cancelled"}:
            return job

        job.cancel_requested = True
        job.status = "cancelled"
        job.stage = "cancelled"
        job.message = "Cancelling background job..."
        job.append_log("Cancellation requested.")

        if job.process and job.process.returncode is None:
            try:
                job.process.terminate()
                try:
                    await asyncio.wait_for(job.process.wait(), timeout=3.0)
                except asyncio.TimeoutError:
                    job.process.kill()
            except ProcessLookupError:
                pass
        return job

    def get_job(self, job_id: str) -> JobState:
        safe_jid = validate_safe_id(job_id, "job_id")
        job = self.jobs.get(safe_jid)
        if not job:
            raise FileNotFoundError(f"Job '{safe_jid}' not found.")
        return job

    def list_jobs(self, project_id: Optional[str] = None) -> List[JobResponse]:
        items = list(self.jobs.values())
        if project_id:
            safe_pid = validate_safe_id(project_id, "project_id")
            items = [j for j in items if j.project_id == safe_pid]
        items.sort(key=lambda j: j.created_at, reverse=True)
        return [j.to_response() for j in items[:40]]

    async def cancel_project_jobs(self, project_id: str) -> int:
        safe_pid = validate_safe_id(project_id, "project_id")
        cancelled = 0
        for job in list(self.jobs.values()):
            if job.project_id == safe_pid and job.status in {"queued", "running"}:
                await self.cancel_job(job.job_id)
                cancelled += 1
        return cancelled


job_manager = JobManager()
