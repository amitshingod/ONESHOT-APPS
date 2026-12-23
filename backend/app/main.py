"""FastAPI entrypoint for AI Audio Studio backend."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import BACKEND_HOST, BACKEND_PORT, CORS_ORIGINS
from .jobs import job_manager
from .routes import router
from .storage import cleanup_expired_storage, ensure_storage_dirs


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_storage_dirs()
    cleanup_expired_storage()
    job_manager.start()
    try:
        yield
    finally:
        await job_manager.stop()


app = FastAPI(
    title="AI Audio Studio Engine",
    version="1.0.0",
    description="Hybrid FastAPI + Demucs AI stem separation, multitrack DSP, 8D spatial audio, and FFmpeg export backend.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=BACKEND_HOST, port=BACKEND_PORT, reload=False)
