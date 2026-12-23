"""Shared pytest fixtures generating genuine synthesized audio files for backend integration tests."""

from __future__ import annotations

import io
import os
import tempfile
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

# Isolate storage directory per test session before importing app
_TMP_STORAGE = tempfile.mkdtemp(prefix="ai_audio_studio_test_")
os.environ["STORAGE_DIR"] = _TMP_STORAGE
os.environ["MAX_UPLOAD_MB"] = "20"

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client() -> TestClient:
    with TestClient(app) as tc:
        yield tc


def make_wav_bytes(
    duration_sec: float = 2.0,
    freq_l: float = 440.0,
    freq_r: float = 440.0,
    amp: float = 0.4,
    sr: int = 44100,
    add_percussion: bool = False,
) -> bytes:
    n = int(duration_sec * sr)
    t = np.linspace(0.0, duration_sec, n, endpoint=False, dtype=np.float32)
    left = amp * np.sin(2.0 * np.pi * freq_l * t)
    right = amp * np.sin(2.0 * np.pi * freq_r * t)
    if add_percussion:
        # Add clean transient pulses every 0.5s + low bass 90Hz
        bass = 0.25 * np.sin(2.0 * np.pi * 90.0 * t)
        pulses = np.zeros_like(t)
        for beat in np.arange(0.0, duration_sec, 0.5):
            idx = int(beat * sr)
            if idx + 400 < n:
                env = np.exp(-np.arange(400, dtype=np.float32) / 60.0)
                pulses[idx : idx + 400] = 0.35 * env * np.sin(2.0 * np.pi * 160.0 * np.arange(400) / sr)
        left = left + bass + pulses
        right = right + bass + pulses

    stereo = np.stack([left, right], axis=-1).astype(np.float32)
    buf = io.BytesIO()
    sf.write(buf, stereo, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()
