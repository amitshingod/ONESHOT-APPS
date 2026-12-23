"""Isolated subprocess worker for genuine Demucs neural source separation & verification."""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Dict, List

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

from .config import DEMUCS_DEVICE, SUPPORTED_MODELS
from .storage import compute_waveform_peaks, probe_audio_file


def emit(event_type: str, **payload: object) -> None:
    msg = {"type": event_type, **payload}
    print(json.dumps(msg), flush=True)


def decode_audio(input_path: Path, target_sr: int) -> np.ndarray:
    with tempfile.TemporaryDirectory() as tmpdir:
        wav_path = Path(tmpdir) / "decoded.wav"
        cmd = [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(input_path),
            "-vn",
            "-ac",
            "2",
            "-ar",
            str(target_sr),
            "-c:a",
            "pcm_f32le",
            str(wav_path),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            raise RuntimeError(f"FFmpeg decode failed: {proc.stderr.strip()}")
        audio, _ = sf.read(str(wav_path), dtype="float32", always_2d=True)
        return audio


def write_stem_file(audio: np.ndarray, sample_rate: int, dest_path: Path, fmt: str) -> None:
    # Peak safeguard without altering normal dynamics
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 0.999:
        audio = audio * (0.995 / peak)

    if fmt == "wav":
        sf.write(str(dest_path), audio, sample_rate, subtype="PCM_16")
        return

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_wav = Path(tmpdir) / "stem.wav"
        sf.write(str(tmp_wav), audio, sample_rate, subtype="FLOAT")
        if fmt == "flac":
            cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(tmp_wav), "-c:a", "flac", "-compression_level", "5", str(dest_path)]
        elif fmt == "mp3":
            cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(tmp_wav), "-c:a", "libmp3lame", "-b:a", "320k", str(dest_path)]
        else:
            raise ValueError(f"Unsupported stem output format: {fmt}")
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            raise RuntimeError(f"Stem encode failed for {dest_path.name}: {proc.stderr.strip()}")


def measure_audio_levels(audio: np.ndarray) -> tuple[float, float]:
    if audio.size == 0:
        return -120.0, -120.0
    peak = float(np.max(np.abs(audio)))
    rms = float(np.sqrt(np.mean(np.square(audio))))
    peak_db = 20.0 * math.log10(max(peak, 1e-6))
    rms_db = 20.0 * math.log10(max(rms, 1e-6))
    return round(peak_db, 2), round(rms_db, 2)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--job-id", required=True)
    parser.add_argument("--model-id", required=True)
    parser.add_argument("--output-format", default="wav", choices=["wav", "flac", "mp3"])
    parser.add_argument("--shifts", type=int, default=1)
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    spec = SUPPORTED_MODELS.get(args.model_id)
    if not spec:
        emit("error", message=f"Unsupported model '{args.model_id}'.")
        return 2

    try:
        emit("progress", progress=5.0, stage="loading_model", message=f"Loading Demucs neural model ({spec['demucs_model']})...")
        model = get_model(spec["demucs_model"])
        samplerate = int(model.samplerate)

        emit("progress", progress=12.0, stage="decoding_audio", message="Decoding input audio to 44.1kHz stereo float...")
        audio_np = decode_audio(input_path, samplerate)
        if audio_np.shape[0] < 64:
            raise RuntimeError("Decoded audio has insufficient samples for separation.")

        wav = torch.from_numpy(audio_np.T.copy())
        ref = wav.mean(0)
        ref_mean = ref.mean()
        ref_std = ref.std() + 1e-8
        wav_norm = (wav - ref_mean) / ref_std

        segment_sec = float(getattr(model, "segment", None) or 7.8)
        overlap = 0.25
        stride_samples = max(1, int((1.0 - overlap) * segment_sec * samplerate))
        est_segments = max(1, math.ceil(wav.shape[-1] / stride_samples))
        num_models = len(model.models) if hasattr(model, "models") else 1
        total_steps = max(1, est_segments * max(1, args.shifts) * num_models)
        completed_steps = 0

        emit(
            "progress",
            progress=16.0,
            stage="separating_stems",
            message=f"Running neural separation ({spec['demucs_model']}, {total_steps} inference pass(es))...",
        )

        def on_demucs_step(info: Dict[str, object]) -> None:
            nonlocal completed_steps
            if info.get("state") == "end":
                completed_steps += 1
                ratio = min(1.0, completed_steps / float(total_steps))
                pct = 16.0 + ratio * 66.0
                emit(
                    "progress",
                    progress=round(pct, 1),
                    stage="separating_stems",
                    message=f"Separating audio segments ({completed_steps}/{total_steps})...",
                )

        with torch.no_grad():
            estimates = apply_model(
                model,
                wav_norm[None],
                device=DEMUCS_DEVICE,
                shifts=args.shifts,
                split=True,
                overlap=overlap,
                progress=False,
                callback=on_demucs_step,
            )[0]

        estimates = estimates * ref_std + ref_mean
        raw_stems: Dict[str, np.ndarray] = {}
        for idx, source_name in enumerate(model.sources):
            raw_stems[source_name] = estimates[idx].cpu().numpy().T.astype(np.float32)

        emit("progress", progress=84.0, stage="encoding_stems", message="Writing and verifying separated audio stems...")

        stem_outputs: List[tuple[str, str, np.ndarray, bool, str | None]] = []
        if args.model_id == "htdemucs_2s":
            vocals = raw_stems["vocals"]
            bg = raw_stems["drums"] + raw_stems["bass"] + raw_stems["other"]
            stem_outputs.append(("vocals", "Vocals", vocals, False, None))
            stem_outputs.append(("background", "Background Audio", bg, True, "Exact residual instrumental sum (drums + bass + other)."))
        elif args.model_id == "htdemucs_melody_bg":
            labels = {
                "vocals": "Vocals",
                "drums": "Drums",
                "bass": "Bass",
                "guitar": "Guitar",
                "piano": "Piano",
                "other": "Other Instruments",
            }
            for k in ["vocals", "drums", "bass", "guitar", "piano", "other"]:
                stem_outputs.append((k, labels[k], raw_stems[k], False, None))
            melody = raw_stems["guitar"] + raw_stems["piano"] + raw_stems["other"]
            background = raw_stems["drums"] + raw_stems["bass"] + melody
            stem_outputs.append(("melody", "Melody (Harmonic Instruments)", melody, True, "Derived harmonic mix of guitar + piano + other."))
            stem_outputs.append(("background", "Background Audio (Instrumental)", background, True, "Derived instrumental bed combining all non-vocal stems."))
        else:
            labels = {
                "vocals": "Vocals",
                "drums": "Drums",
                "bass": "Bass",
                "guitar": "Guitar",
                "piano": "Piano",
                "other": "Other Instruments",
            }
            for source_name in spec["stems"]:
                stem_outputs.append((source_name, labels.get(source_name, source_name.title()), raw_stems[source_name], False, None))

        verified_stems = []
        zip_path = out_dir / "stems.zip"
        written_files: List[Path] = []

        for stem_key, label, stem_audio, is_derived, deriv_note in stem_outputs:
            filename = f"{stem_key}.{args.output_format}"
            stem_path = out_dir / filename
            write_stem_file(stem_audio, samplerate, stem_path, args.output_format)

            # Real output verification via ffprobe + waveform + level analysis
            meta = probe_audio_file(stem_path, display_ext=args.output_format)
            peak_db, rms_db = measure_audio_levels(stem_audio)
            peaks = compute_waveform_peaks(stem_path, num_points=240)
            written_files.append(stem_path)

            verified_stems.append(
                {
                    "name": stem_key,
                    "label": label,
                    "file_id": f"{args.job_id}:{stem_key}",
                    "filename": filename,
                    "format": args.output_format,
                    "size_bytes": meta.size_bytes,
                    "duration_sec": meta.duration_sec,
                    "sample_rate": meta.sample_rate,
                    "channels": meta.channels,
                    "peak_dbfs": peak_db,
                    "rms_dbfs": rms_db,
                    "verified": meta.size_bytes > 0 and meta.duration_sec > 0.01,
                    "derived": is_derived,
                    "derivation_note": deriv_note,
                    "peaks": peaks,
                    "stream_url": f"/api/stems/{args.job_id}/{stem_key}",
                    "download_url": f"/api/stems/{args.job_id}/{stem_key}?download=1",
                }
            )

        emit("progress", progress=95.0, stage="packaging_zip", message="Packaging verified stems into ZIP archive...")
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for wf in written_files:
                zf.write(wf, arcname=wf.name)

        emit(
            "complete",
            progress=100.0,
            stage="completed",
            message=f"Verified {len(verified_stems)} separated stem(s) ready.",
            result={
                "job_id": args.job_id,
                "model": args.model_id,
                "model_name": spec["name"],
                "derived_note": spec["derived_note"],
                "stems": verified_stems,
                "zip_url": f"/api/stems/{args.job_id}/zip",
                "zip_size_bytes": zip_path.stat().st_size,
            },
        )
        return 0
    except Exception as exc:
        emit("error", message=str(exc))
        return 1


if __name__ == "__main__":
    sys.exit(main())
