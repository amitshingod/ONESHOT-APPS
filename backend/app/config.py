"""Application configuration and supported audio/model definitions."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, List, TypedDict

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class ModelSpec(TypedDict):
    id: str
    name: str
    engine: str
    demucs_model: str
    description: str
    stems: List[str]
    native_stems: List[str]
    derived_stems: List[str]
    derived_note: str
    two_stems: str | None
    shifts: int
    speed_tier: str


BACKEND_HOST: str = os.getenv("BACKEND_HOST", "0.0.0.0")
BACKEND_PORT: int = int(os.getenv("BACKEND_PORT", "8000"))

CORS_ORIGINS: List[str] = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,capacitor://localhost,http://localhost,https://localhost",
    ).split(",")
    if origin.strip()
]

_storage_raw = os.getenv("STORAGE_DIR", str(BASE_DIR / "storage"))
STORAGE_DIR: Path = Path(_storage_raw).expanduser().resolve()

_torch_home_raw = os.getenv("TORCH_HOME", str(BASE_DIR / "models_cache"))
TORCH_HOME: Path = Path(_torch_home_raw).expanduser().resolve()
os.environ.setdefault("TORCH_HOME", str(TORCH_HOME))

MAX_UPLOAD_MB: int = int(os.getenv("MAX_UPLOAD_MB", "250"))
MAX_UPLOAD_BYTES: int = MAX_UPLOAD_MB * 1024 * 1024
MAX_DURATION_SEC: float = float(os.getenv("MAX_DURATION_SEC", "1800"))
TEMP_RETENTION_HOURS: float = float(os.getenv("TEMP_RETENTION_HOURS", "24"))
MAX_CONCURRENT_AI_JOBS: int = int(os.getenv("MAX_CONCURRENT_AI_JOBS", "1"))

OBJECT_STORAGE_MODE: str = os.getenv("OBJECT_STORAGE_MODE", "local").lower()
S3_BUCKET: str = os.getenv("S3_BUCKET", "")
S3_REGION: str = os.getenv("S3_REGION", "")
S3_ENDPOINT_URL: str = os.getenv("S3_ENDPOINT_URL", "")

DEMUCS_DEFAULT_MODEL: str = os.getenv("DEMUCS_DEFAULT_MODEL", "htdemucs")
DEMUCS_DEVICE: str = os.getenv("DEMUCS_DEVICE", "cpu")

SUPPORTED_INPUT_EXTENSIONS = {
    ".wav",
    ".mp3",
    ".flac",
    ".aac",
    ".m4a",
    ".ogg",
    ".opus",
    ".webm",
}

SUPPORTED_EXPORT_FORMATS = {"mp3", "wav", "flac", "aac"}
SUPPORTED_MP3_BITRATES = {128, 192, 256, 320}

QUALITY_PRESETS: Dict[str, Dict[str, int | str]] = {
    "low": {"mp3_kbps": 128, "aac_kbps": 128, "wav_codec": "pcm_s16le", "flac_level": 3, "sample_rate": 44100},
    "standard": {"mp3_kbps": 192, "aac_kbps": 192, "wav_codec": "pcm_s16le", "flac_level": 5, "sample_rate": 44100},
    "high": {"mp3_kbps": 256, "aac_kbps": 256, "wav_codec": "pcm_s24le", "flac_level": 7, "sample_rate": 48000},
    "maximum": {"mp3_kbps": 320, "aac_kbps": 320, "wav_codec": "pcm_s24le", "flac_level": 8, "sample_rate": 48000},
}

SUPPORTED_MODELS: Dict[str, ModelSpec] = {
    "htdemucs": {
        "id": "htdemucs",
        "name": "Hybrid Transformer Demucs v4 (4-Stem)",
        "engine": "demucs",
        "demucs_model": "htdemucs",
        "description": "Balanced studio separation into Vocals, Drums, Bass, and Other Instruments.",
        "stems": ["vocals", "drums", "bass", "other"],
        "native_stems": ["vocals", "drums", "bass", "other"],
        "derived_stems": [],
        "derived_note": "All 4 stems are direct neural outputs from Meta Research htdemucs.",
        "two_stems": None,
        "shifts": 1,
        "speed_tier": "fast",
    },
    "htdemucs_ft": {
        "id": "htdemucs_ft",
        "name": "Hybrid Transformer Demucs Fine-Tuned (4-Stem)",
        "engine": "demucs",
        "demucs_model": "htdemucs_ft",
        "description": "Fine-tuned 4-model ensemble for cleaner vocal isolation and tighter transients (slower on CPU).",
        "stems": ["vocals", "drums", "bass", "other"],
        "native_stems": ["vocals", "drums", "bass", "other"],
        "derived_stems": [],
        "derived_note": "All 4 stems are direct neural outputs from htdemucs_ft.",
        "two_stems": None,
        "shifts": 1,
        "speed_tier": "deep",
    },
    "htdemucs_6s": {
        "id": "htdemucs_6s",
        "name": "Hybrid Transformer Demucs 6-Source (Guitar & Piano)",
        "engine": "demucs",
        "demucs_model": "htdemucs_6s",
        "description": "Specialized 6-stem model isolating Vocals, Drums, Bass, Guitar, Piano, and Other Instruments.",
        "stems": ["vocals", "drums", "bass", "guitar", "piano", "other"],
        "native_stems": ["vocals", "drums", "bass", "guitar", "piano", "other"],
        "derived_stems": [],
        "derived_note": "All 6 stems including Guitar and Piano are native outputs from htdemucs_6s.",
        "two_stems": None,
        "shifts": 1,
        "speed_tier": "medium",
    },
    "mdx_extra_q": {
        "id": "mdx_extra_q",
        "name": "MDX-Net Extra Quantized (4-Stem)",
        "engine": "demucs",
        "demucs_model": "mdx_extra_q",
        "description": "MDX frequency-domain neural separator with crisp vocal presence and low bleed.",
        "stems": ["vocals", "drums", "bass", "other"],
        "native_stems": ["vocals", "drums", "bass", "other"],
        "derived_stems": [],
        "derived_note": "All 4 stems are direct neural outputs from mdx_extra_q.",
        "two_stems": None,
        "shifts": 1,
        "speed_tier": "medium",
    },
    "htdemucs_2s": {
        "id": "htdemucs_2s",
        "name": "Vocal & Background Audio Isolation (2-Stem)",
        "engine": "demucs",
        "demucs_model": "htdemucs",
        "description": "Separates lead Vocals from full Background Audio (instrumental accompaniment).",
        "stems": ["vocals", "background"],
        "native_stems": ["vocals"],
        "derived_stems": ["background"],
        "derived_note": "Vocals is a native htdemucs stem; Background Audio is the exact residual sum of drums + bass + other.",
        "two_stems": "vocals",
        "shifts": 1,
        "speed_tier": "fast",
    },
    "htdemucs_melody_bg": {
        "id": "htdemucs_melody_bg",
        "name": "Specialized Melody, Instruments & Background (6-Stem + Composite)",
        "engine": "demucs",
        "demucs_model": "htdemucs_6s",
        "description": "Extracts Vocals, Drums, Bass, Guitar, Piano, Other plus composite Melody and Background Audio stems.",
        "stems": ["vocals", "drums", "bass", "guitar", "piano", "other", "melody", "background"],
        "native_stems": ["vocals", "drums", "bass", "guitar", "piano", "other"],
        "derived_stems": ["melody", "background"],
        "derived_note": "Vocals/Drums/Bass/Guitar/Piano/Other are native htdemucs_6s stems; Melody sums harmonic instruments (guitar+piano+other) and Background Audio sums all non-vocal stems.",
        "two_stems": None,
        "shifts": 1,
        "speed_tier": "medium",
    },
}
