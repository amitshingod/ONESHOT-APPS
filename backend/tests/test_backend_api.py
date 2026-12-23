"""Comprehensive backend integration tests covering uploads, validation, real Demucs AI, DSP, 8D, and export."""

from __future__ import annotations

import io
import time
import zipfile
from pathlib import Path

import numpy as np
import soundfile as sf

from .conftest import make_wav_bytes


def test_health_and_models(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["ffmpeg_ready"] is True
    assert "mp3" in data["supported_export_formats"]

    models_res = client.get("/api/models")
    assert models_res.status_code == 200
    models = {m["id"]: m for m in models_res.json()["models"]}
    assert "htdemucs" in models
    assert "htdemucs_6s" in models
    assert set(models["htdemucs"]["stems"]) == {"vocals", "drums", "bass", "other"}
    assert "guitar" in models["htdemucs_6s"]["stems"]
    assert "piano" in models["htdemucs_6s"]["stems"]


def test_upload_and_chunked_upload_and_invalid_files(client):
    # 1. Valid single-shot upload
    wav_bytes = make_wav_bytes(duration_sec=1.5, add_percussion=True)
    res = client.post(
        "/api/upload",
        data={"project_id": "proj_upload_test"},
        files={"file": ("demo_song.wav", wav_bytes, "audio/wav")},
    )
    assert res.status_code == 200
    up = res.json()
    assert up["status"] == "uploaded"
    assert up["file_id"].startswith("aud_")
    assert up["metadata"]["sample_rate"] == 44100
    assert up["metadata"]["channels"] == 2
    assert 1.4 <= up["metadata"]["duration_sec"] <= 1.6
    assert len(up["peaks"]) == 320

    # Stream back uploaded file
    stream_res = client.get(up["stream_url"])
    assert stream_res.status_code == 200
    assert len(stream_res.content) > 1000

    # 2. Chunked upload (3 chunks)
    big_wav = make_wav_bytes(duration_sec=2.0, freq_l=330.0, freq_r=550.0)
    chunks = [big_wav[i : i + len(big_wav) // 3 + 1] for i in range(0, len(big_wav), len(big_wav) // 3 + 1)]
    upload_id = "chunk_test_001"
    final_resp = None
    for idx, ch in enumerate(chunks):
        r = client.post(
            "/api/upload",
            data={
                "project_id": "proj_upload_test",
                "upload_id": upload_id,
                "chunk_index": str(idx),
                "total_chunks": str(len(chunks)),
                "original_filename": "chunked_track.wav",
            },
            files={"file": ("part.bin", ch, "application/octet-stream")},
        )
        assert r.status_code == 200
        final_resp = r.json()
    assert final_resp is not None
    assert final_resp["status"] == "uploaded"
    assert final_resp["file_id"].startswith("aud_")
    assert 1.9 <= final_resp["metadata"]["duration_sec"] <= 2.1

    # 3. Invalid extension rejected
    bad_ext = client.post(
        "/api/upload",
        data={"project_id": "proj_upload_test"},
        files={"file": ("virus.exe", b"MZ1234", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    # 4. Empty file rejected
    empty_res = client.post(
        "/api/upload",
        data={"project_id": "proj_upload_test"},
        files={"file": ("empty.wav", b"", "audio/wav")},
    )
    assert empty_res.status_code == 422

    # 5. Fake audio file (text masquerading as .wav) rejected
    fake_wav = client.post(
        "/api/upload",
        data={"project_id": "proj_upload_test"},
        files={"file": ("fake.wav", b"not real riff wave audio bytes", "audio/wav")},
    )
    assert fake_wav.status_code == 422

    # 6. Path traversal project_id rejected
    traversal = client.post(
        "/api/upload",
        data={"project_id": "../../etc"},
        files={"file": ("demo.wav", wav_bytes, "audio/wav")},
    )
    assert traversal.status_code == 400


def test_real_demucs_separation_and_zip_and_cancel(client):
    wav_bytes = make_wav_bytes(duration_sec=2.0, freq_l=440.0, freq_r=660.0, add_percussion=True)
    up = client.post(
        "/api/upload",
        data={"project_id": "proj_ai_sep"},
        files={"file": ("band_mix.wav", wav_bytes, "audio/wav")},
    ).json()

    # Start real htdemucs separation
    sep_res = client.post(
        "/api/separate",
        json={
            "file_id": up["file_id"],
            "project_id": "proj_ai_sep",
            "model": "htdemucs",
            "output_format": "wav",
            "shifts": 1,
        },
    )
    assert sep_res.status_code == 200
    job_id = sep_res.json()["job_id"]

    # Poll until completed (max 120s on CPU)
    job_data = None
    for _ in range(240):
        jr = client.get(f"/api/jobs/{job_id}")
        assert jr.status_code == 200
        job_data = jr.json()
        if job_data["status"] in {"completed", "failed", "cancelled"}:
            break
        time.sleep(0.5)

    assert job_data is not None
    assert job_data["status"] == "completed", f"Job failed: {job_data.get('error')}"
    assert job_data["progress"] == 100.0
    assert len(job_data["logs"]) >= 3

    stems_manifest = client.get(f"/api/stems/{job_id}").json()
    stems = {s["name"]: s for s in stems_manifest["stems"]}
    assert set(stems.keys()) == {"vocals", "drums", "bass", "other"}
    for stem_name, stem_meta in stems.items():
        assert stem_meta["verified"] is True
        assert stem_meta["size_bytes"] > 1000
        assert 1.8 <= stem_meta["duration_sec"] <= 2.2
        audio_res = client.get(stem_meta["stream_url"])
        assert audio_res.status_code == 200
        decoded, sr = sf.read(io.BytesIO(audio_res.content), dtype="float32")
        assert sr == 44100
        assert decoded.shape[0] > 40000

    # Verify ZIP download
    zip_res = client.get(f"/api/stems/{job_id}/zip")
    assert zip_res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zip_res.content), "r") as zf:
        names = set(zf.namelist())
        assert names == {"vocals.wav", "drums.wav", "bass.wav", "other.wav"}

    # Verify real job cancellation
    sep_cancel_res = client.post(
        "/api/separate",
        json={
            "file_id": up["file_id"],
            "project_id": "proj_ai_sep",
            "model": "htdemucs",
            "output_format": "wav",
            "shifts": 1,
        },
    )
    cancel_jid = sep_cancel_res.json()["job_id"]
    time.sleep(0.4)
    c_res = client.post(f"/api/jobs/{cancel_jid}/cancel")
    assert c_res.status_code == 200
    assert c_res.json()["status"] == "cancelled"


def test_multitrack_solo_mute_volume_sync_and_effects(client):
    # Track 1: 440 Hz tone (0.5 amp), Track 2: 880 Hz tone (0.5 amp)
    t1 = client.post(
        "/api/upload",
        data={"project_id": "proj_mix_test"},
        files={"file": ("track_440.wav", make_wav_bytes(1.5, 440.0, 440.0, 0.5), "audio/wav")},
    ).json()
    t2 = client.post(
        "/api/upload",
        data={"project_id": "proj_mix_test"},
        files={"file": ("track_880.wav", make_wav_bytes(1.5, 880.0, 880.0, 0.5), "audio/wav")},
    ).json()

    # Solo Track 1 -> Output must have energy at 440 Hz and near-zero at 880 Hz
    solo_exp = client.post(
        "/api/export",
        json={
            "project_id": "proj_mix_test",
            "title": "solo_verify",
            "mode": "complete_mix",
            "format": "wav",
            "quality": "standard",
            "sample_rate": 44100,
            "tracks": [
                {"track_id": "tr1", "name": "Low440", "file_id": t1["file_id"], "solo": True, "muted": False, "volume": 1.0},
                {"track_id": "tr2", "name": "High880", "file_id": t2["file_id"], "solo": False, "muted": False, "volume": 1.0},
            ],
        },
    )
    assert solo_exp.status_code == 200
    solo_wav = client.get(solo_exp.json()["download_url"]).content
    arr, sr = sf.read(io.BytesIO(solo_wav), dtype="float32")
    fft_mag = np.abs(np.fft.rfft(arr[:, 0]))
    freqs = np.fft.rfftfreq(arr.shape[0], 1.0 / sr)
    mag_440 = float(np.max(fft_mag[(freqs > 430) & (freqs < 450)]))
    mag_880 = float(np.max(fft_mag[(freqs > 870) & (freqs < 890)]))
    assert mag_440 > mag_880 * 20.0

    # Selected-track mode: select only Track 2
    sel_exp = client.post(
        "/api/export",
        json={
            "project_id": "proj_mix_test",
            "title": "selected_verify",
            "mode": "selected_tracks",
            "format": "wav",
            "sample_rate": 44100,
            "tracks": [
                {"track_id": "tr1", "name": "Low440", "file_id": t1["file_id"], "selected": False},
                {"track_id": "tr2", "name": "High880", "file_id": t2["file_id"], "selected": True},
            ],
        },
    )
    assert sel_exp.status_code == 200
    sel_wav = client.get(sel_exp.json()["download_url"]).content
    arr_sel, sr_sel = sf.read(io.BytesIO(sel_wav), dtype="float32")
    fft_sel = np.abs(np.fft.rfft(arr_sel[:, 0]))
    freqs_sel = np.fft.rfftfreq(arr_sel.shape[0], 1.0 / sr_sel)
    assert float(np.max(fft_sel[(freqs_sel > 870) & (freqs_sel < 890)])) > float(np.max(fft_sel[(freqs_sel > 430) & (freqs_sel < 450)])) * 20.0

    # Timeline synchronization offset + speed/effects check (Track 2 placed at offset_sec=1.0 -> total duration >= 2.4s)
    sync_exp = client.post(
        "/api/export",
        json={
            "project_id": "proj_mix_test",
            "title": "sync_fx_verify",
            "mode": "complete_mix",
            "format": "wav",
            "sample_rate": 44100,
            "tracks": [
                {
                    "track_id": "tr1",
                    "name": "Low440",
                    "file_id": t1["file_id"],
                    "offset_sec": 0.0,
                    "trim_start_sec": 0.0,
                    "trim_end_sec": 1.0,
                    "effects": {
                        "eq_low_db": 4.0,
                        "bass_boost_db": 3.0,
                        "compressor_enabled": True,
                        "reverb_mix": 0.25,
                        "echo_mix": 0.2,
                        "fade_in_sec": 0.1,
                        "fade_out_sec": 0.1,
                        "stereo_width": 1.4,
                        "normalize_enabled": True,
                    },
                },
                {
                    "track_id": "tr2",
                    "name": "High880",
                    "file_id": t2["file_id"],
                    "offset_sec": 1.0,
                    "volume": 0.6,
                    "effects": {"pitch_semitones": 2.0, "speed_rate": 1.0},
                },
            ],
        },
    )
    assert sync_exp.status_code == 200
    assert sync_exp.json()["duration_sec"] >= 2.4


def test_8d_spatial_export_formats_convert_and_cleanup(client):
    src = client.post(
        "/api/upload",
        data={"project_id": "proj_8d_export"},
        files={"file": ("stereo_pad.wav", make_wav_bytes(3.0, 440.0, 440.0, 0.45), "audio/wav")},
    ).json()

    # 8D Circular processing check: L vs R energy ratio must oscillate noticeably across halves/quarters
    exp_8d = client.post(
        "/api/export",
        json={
            "project_id": "proj_8d_export",
            "title": "pad_8d",
            "mode": "8d_mix",
            "format": "wav",
            "sample_rate": 44100,
            "spatial_8d": {
                "enabled": True,
                "pattern": "circular",
                "speed_hz": 0.35,
                "width": 1.4,
                "depth": 0.6,
                "reverb_mix": 0.2,
                "echo_mix": 0.1,
                "target": "mix",
            },
            "tracks": [{"track_id": "t1", "name": "Pad", "file_id": src["file_id"]}],
        },
    )
    assert exp_8d.status_code == 200
    wav_8d = client.get(exp_8d.json()["download_url"]).content
    arr_8d, sr = sf.read(io.BytesIO(wav_8d), dtype="float32")
    # Measure RMS difference L-R across 0.5s windows -> panning creates strong variance in L/R balance
    balances = []
    win = int(0.4 * sr)
    for start in range(0, arr_8d.shape[0] - win, win):
        rms_l = float(np.sqrt(np.mean(arr_8d[start : start + win, 0] ** 2)))
        rms_r = float(np.sqrt(np.mean(arr_8d[start : start + win, 1] ** 2)))
        balances.append(rms_l - rms_r)
    assert max(balances) > 0.05 and min(balances) < -0.05

    # Test all required export formats: MP3 (128, 320), FLAC, AAC, ZIP
    for fmt, bitrate in [("mp3", 128), ("mp3", 320), ("flac", None), ("aac", None), ("zip", None)]:
        mode = "zip_package" if fmt == "zip" else "complete_mix"
        actual_fmt = "mp3" if fmt == "zip" else fmt
        res = client.post(
            "/api/export",
            json={
                "project_id": "proj_8d_export",
                "title": f"test_{fmt}",
                "mode": mode,
                "format": actual_fmt,
                "quality": "maximum" if bitrate == 320 else "high",
                "mp3_bitrate_kbps": bitrate,
                "sample_rate": 44100,
                "tracks": [{"track_id": "t1", "name": "Pad", "file_id": src["file_id"], "selected": True}],
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["size_bytes"] > 500
        dl = client.get(body["download_url"])
        assert dl.status_code == 200

    # Test /api/convert (WAV -> MP3 192 kbps)
    conv = client.post(
        "/api/convert",
        json={
            "file_id": src["file_id"],
            "project_id": "proj_8d_export",
            "format": "mp3",
            "quality": "standard",
            "mp3_bitrate_kbps": 192,
            "sample_rate": 44100,
        },
    )
    assert conv.status_code == 200
    assert conv.json()["format"] == "mp3"
    assert conv.json()["bitrate_kbps"] == 192

    # Test DELETE /api/projects/{id}
    del_res = client.delete("/api/projects/proj_8d_export")
    assert del_res.status_code == 200
    assert del_res.json()["status"] == "deleted"
    assert del_res.json()["deleted_files"] >= 1
    assert client.get(f"/api/files/{src['file_id']}").status_code == 404
