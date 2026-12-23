"""Real audio DSP, multitrack mixing, 8D spatialization, effects processing, and FFmpeg transcoding."""

from __future__ import annotations

import math
import subprocess
import tempfile
import uuid
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import soundfile as sf
from scipy import signal

from .config import QUALITY_PRESETS, STORAGE_DIR, SUPPORTED_MP3_BITRATES
from .models import (
    ConvertRequest,
    ExportRequest,
    ExportResult,
    Spatial8DConfig,
    TrackEffectsConfig,
    TrackMixItem,
)
from .storage import (
    ensure_storage_dirs,
    get_file_record,
    probe_audio_file,
    sanitize_filename,
    validate_safe_id,
)


class AudioDSPError(Exception):
    """Raised when audio DSP or encoding fails."""


def _decode_to_stereo_float(input_path: Path, sample_rate: int) -> np.ndarray:
    """Decode any FFmpeg-supported audio file to float32 stereo numpy array (N, 2)."""
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(input_path),
        "-vn",
        "-ac",
        "2",
        "-ar",
        str(sample_rate),
        "-f",
        "f32le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, timeout=180)
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="ignore")
        raise AudioDSPError(f"Failed to decode audio file: {err or 'ffmpeg error'}")
    if not proc.stdout:
        return np.zeros((0, 2), dtype=np.float32)
    arr = np.frombuffer(proc.stdout, dtype=np.float32)
    frames = arr.size // 2
    return arr[: frames * 2].reshape(frames, 2).copy()


def _apply_ffmpeg_track_filters(
    audio: np.ndarray,
    sample_rate: int,
    fx: TrackEffectsConfig,
) -> np.ndarray:
    """Apply FFmpeg-based time-domain/frequency-domain filters (Rubberband pitch/speed, EQ, NR, Compressor)."""
    if audio.shape[0] == 0:
        return audio

    needs_ffmpeg = (
        abs(fx.eq_low_db) > 0.05
        or abs(fx.eq_mid_db) > 0.05
        or abs(fx.eq_high_db) > 0.05
        or fx.bass_boost_db > 0.05
        or abs(fx.treble_db) > 0.05
        or fx.compressor_enabled
        or fx.noise_reduction_amount > 0.01
        or abs(fx.pitch_semitones) > 0.01
        or abs(fx.speed_rate - 1.0) > 0.005
    )
    if not needs_ffmpeg:
        return audio

    filters: List[str] = []

    if fx.noise_reduction_amount > 0.01:
        nr_db = round(4.0 + fx.noise_reduction_amount * 26.0, 2)
        filters.append(f"afftdn=nr={nr_db}:nf=-28:tn=1")

    if abs(fx.pitch_semitones) > 0.01 or abs(fx.speed_rate - 1.0) > 0.005:
        pitch_ratio = 2.0 ** (fx.pitch_semitones / 12.0)
        filters.append(f"rubberband=tempo={fx.speed_rate:.5f}:pitch={pitch_ratio:.5f}:formant=preserved")

    total_low = fx.eq_low_db + fx.bass_boost_db
    if abs(total_low) > 0.05:
        filters.append(f"bass=g={max(-18.0, min(20.0, total_low)):.2f}:f=110:w=0.65")

    if abs(fx.eq_mid_db) > 0.05:
        filters.append(f"equalizer=f=1000:t=q:w=1.1:g={fx.eq_mid_db:.2f}")

    total_high = fx.eq_high_db + fx.treble_db
    if abs(total_high) > 0.05:
        filters.append(f"treble=g={max(-18.0, min(18.0, total_high)):.2f}:f=4200:w=0.65")

    if fx.compressor_enabled:
        thresh_lin = 10.0 ** (fx.compressor_threshold_db / 20.0)
        thresh_lin = max(0.001, min(0.95, thresh_lin))
        filters.append(
            f"acompressor=threshold={thresh_lin:.5f}:ratio={fx.compressor_ratio:.2f}:attack=12:release=140:makeup=1.5"
        )

    if not filters:
        return audio

    with tempfile.TemporaryDirectory() as tmpdir:
        in_wav = Path(tmpdir) / "in.wav"
        out_wav = Path(tmpdir) / "out.wav"
        sf.write(str(in_wav), audio, sample_rate, subtype="FLOAT")
        cmd = [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(in_wav),
            "-af",
            ",".join(filters),
            "-c:a",
            "pcm_f32le",
            "-ar",
            str(sample_rate),
            "-ac",
            "2",
            str(out_wav),
        ]
        proc = subprocess.run(cmd, capture_output=True, timeout=180)
        if proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="ignore")
            raise AudioDSPError(f"DSP filter chain failed: {err}")
        processed, _ = sf.read(str(out_wav), dtype="float32", always_2d=True)
        return processed


def _generate_stereo_reverb_ir(sample_rate: int, decay_sec: float = 1.65) -> Tuple[np.ndarray, np.ndarray]:
    """Generate a smooth stereo algorithmic studio hall impulse response."""
    rng = np.random.default_rng(42)
    length = max(512, int(sample_rate * decay_sec))
    t = np.arange(length, dtype=np.float32) / float(sample_rate)
    envelope = np.exp(-t * (5.2 / max(0.3, decay_sec))).astype(np.float32)

    # Pre-delay 14ms + decorrelated L/R noise diffused with gentle high-frequency damping
    pre_delay = int(0.014 * sample_rate)
    ir_l = rng.standard_normal(length).astype(np.float32) * envelope
    ir_r = rng.standard_normal(length).astype(np.float32) * envelope
    if pre_delay < length:
        ir_l[:pre_delay] *= 0.15
        ir_r[:pre_delay] *= 0.15

    b, a = signal.butter(2, 5500.0 / (0.5 * sample_rate), btype="low")
    ir_l = signal.lfilter(b, a, ir_l).astype(np.float32)
    ir_r = signal.lfilter(b, a, ir_r).astype(np.float32)

    # Normalize energy
    norm = float(np.sqrt(np.sum(ir_l**2) + np.sum(ir_r**2)) / 2.0) or 1.0
    return ir_l / norm, ir_r / norm


def apply_reverb_and_echo(
    audio: np.ndarray,
    sample_rate: int,
    reverb_mix: float,
    echo_mix: float,
    echo_delay_ms: float = 260.0,
    reverb_decay_sec: float = 1.65,
) -> np.ndarray:
    """Apply real algorithmic stereo convolution reverb and multi-tap feedback echo."""
    if audio.shape[0] == 0:
        return audio

    out = audio.astype(np.float32, copy=True)

    if echo_mix > 0.005:
        delay_samples = max(64, int((echo_delay_ms / 1000.0) * sample_rate))
        wet_echo = np.zeros_like(out)
        taps = [1, 2, 3, 4]
        feedback = 0.52
        for idx, tap in enumerate(taps):
            shift = delay_samples * tap
            if shift < out.shape[0]:
                gain = feedback ** idx
                # Ping-pong subtle stereo alternation
                if idx % 2 == 0:
                    wet_echo[shift:, 0] += out[:-shift, 0] * gain
                    wet_echo[shift:, 1] += out[:-shift, 1] * gain * 0.78
                else:
                    wet_echo[shift:, 0] += out[:-shift, 1] * gain * 0.78
                    wet_echo[shift:, 1] += out[:-shift, 0] * gain
        out = out * (1.0 - 0.25 * echo_mix) + wet_echo * echo_mix

    if reverb_mix > 0.005:
        ir_l, ir_r = _generate_stereo_reverb_ir(sample_rate, decay_sec=reverb_decay_sec)
        wet_l = signal.fftconvolve(out[:, 0], ir_l, mode="full")[: out.shape[0]]
        wet_r = signal.fftconvolve(out[:, 1], ir_r, mode="full")[: out.shape[0]]
        wet = np.stack([wet_l, wet_r], axis=-1).astype(np.float32)
        out = out * (1.0 - 0.35 * reverb_mix) + wet * (reverb_mix * 0.95)

    return out


def apply_stereo_width(audio: np.ndarray, width: float) -> np.ndarray:
    """Mid-Side stereo width processing (0.0 = mono, 1.0 = original, 2.0 = wide)."""
    if audio.shape[0] == 0 or abs(width - 1.0) < 0.01:
        return audio
    mid = 0.5 * (audio[:, 0] + audio[:, 1])
    side = 0.5 * (audio[:, 0] - audio[:, 1]) * width
    return np.stack([mid + side, mid - side], axis=-1).astype(np.float32)


def apply_fades_and_normalize(
    audio: np.ndarray,
    sample_rate: int,
    fade_in_sec: float,
    fade_out_sec: float,
    normalize_enabled: bool,
) -> np.ndarray:
    if audio.shape[0] == 0:
        return audio
    out = audio.astype(np.float32, copy=True)

    if fade_in_sec > 0.01:
        n_in = min(out.shape[0], int(fade_in_sec * sample_rate))
        if n_in > 1:
            curve = np.linspace(0.0, 1.0, n_in, dtype=np.float32)[:, None]
            out[:n_in] *= curve

    if fade_out_sec > 0.01:
        n_out = min(out.shape[0], int(fade_out_sec * sample_rate))
        if n_out > 1:
            curve = np.linspace(1.0, 0.0, n_out, dtype=np.float32)[:, None]
            out[-n_out:] *= curve

    if normalize_enabled:
        peak = float(np.max(np.abs(out)))
        if peak > 1e-6:
            target = 10.0 ** (-1.0 / 20.0)  # -1.0 dBFS peak normalization
            out = out * (target / peak)

    return out


def apply_track_effects(
    audio: np.ndarray,
    sample_rate: int,
    fx: TrackEffectsConfig,
) -> np.ndarray:
    """Apply complete ordered DSP effect chain to a stereo float32 buffer."""
    out = _apply_ffmpeg_track_filters(audio, sample_rate, fx)
    out = apply_stereo_width(out, fx.stereo_width)
    out = apply_reverb_and_echo(
        out,
        sample_rate,
        reverb_mix=fx.reverb_mix,
        echo_mix=fx.echo_mix,
        echo_delay_ms=fx.echo_delay_ms,
    )
    out = apply_fades_and_normalize(
        out,
        sample_rate,
        fade_in_sec=fx.fade_in_sec,
        fade_out_sec=fx.fade_out_sec,
        normalize_enabled=fx.normalize_enabled,
    )
    return out


def apply_8d_spatial(
    audio: np.ndarray,
    sample_rate: int,
    cfg: Spatial8DConfig,
) -> np.ndarray:
    """
    Apply stereo 8D psychoacoustic spatialization:
    - Continuous azimuth panning (circular, left_to_right, right_to_left)
    - Subtle interaural micro-delay (Haas ITD up to ~0.45ms) & contralateral air absorption
    - Mid-Side stereo widening + spatial depth reverb/echo

    Note: Standard 2-channel stereo spatial processing creates headphone motion illusions
    using panning, phase/timing cues, and ambience; it is not discrete multichannel surround.
    """
    if audio.shape[0] == 0 or not cfg.enabled:
        return audio

    n = audio.shape[0]
    t = np.arange(n, dtype=np.float32) / float(sample_rate)
    phase = (t * cfg.speed_hz) % 1.0

    if cfg.pattern == "circular":
        pan = np.sin(2.0 * math.pi * cfg.speed_hz * t).astype(np.float32)
        depth_wave = (0.5 - 0.5 * np.cos(2.0 * math.pi * cfg.speed_hz * t)).astype(np.float32)
    elif cfg.pattern == "left_to_right":
        # Smooth periodic sweep L (-1) -> R (+1) with cosine wrap smoothing
        pan = (-1.0 + 2.0 * phase).astype(np.float32)
        depth_wave = (0.25 + 0.75 * np.abs(pan)).astype(np.float32)
    else:  # right_to_left
        pan = (1.0 - 2.0 * phase).astype(np.float32)
        depth_wave = (0.25 + 0.75 * np.abs(pan)).astype(np.float32)

    # Constant-power panning law + depth-modulated loudness distance cue
    angle = (pan + 1.0) * (math.pi / 4.0)
    distance_atten = 1.0 - (cfg.depth * 0.16 * depth_wave)
    gain_l = np.cos(angle) * distance_atten
    gain_r = np.sin(angle) * distance_atten

    # Apply subtle stereo widening before spatial panning
    widened = apply_stereo_width(audio, cfg.width)

    # Subtle interaural time difference (Haas micro-delay up to ~0.45ms) via fractional sample interpolation
    max_itd_samples = 0.00045 * sample_rate * cfg.depth
    idx = np.arange(n, dtype=np.float64)
    delay_l = np.clip(pan, 0.0, 1.0) * max_itd_samples
    delay_r = np.clip(-pan, 0.0, 1.0) * max_itd_samples

    left_shifted = np.interp(np.maximum(0.0, idx - delay_l), idx, widened[:, 0]).astype(np.float32)
    right_shifted = np.interp(np.maximum(0.0, idx - delay_r), idx, widened[:, 1]).astype(np.float32)

    # Apply gentle lowpass warmth blend on far-side / depth-recessed portions
    b_lp, a_lp = signal.butter(1, 3200.0 / (0.5 * sample_rate), btype="low")
    warm_l = signal.lfilter(b_lp, a_lp, left_shifted).astype(np.float32)
    warm_r = signal.lfilter(b_lp, a_lp, right_shifted).astype(np.float32)
    warm_blend = cfg.depth * 0.28 * depth_wave
    left_toned = left_shifted * (1.0 - warm_blend) + warm_l * warm_blend
    right_toned = right_shifted * (1.0 - warm_blend) + warm_r * warm_blend

    panned = np.stack([left_toned * gain_l, right_toned * gain_r], axis=-1).astype(np.float32)

    # Spatial ambience (reverb + subtle echo)
    spatialized = apply_reverb_and_echo(
        panned,
        sample_rate,
        reverb_mix=cfg.reverb_mix,
        echo_mix=cfg.echo_mix,
        echo_delay_ms=210.0,
        reverb_decay_sec=1.35 + cfg.depth * 0.9,
    )
    return spatialized


def _resolve_track_source_path(track: TrackMixItem) -> Path:
    if track.job_id and track.stem_name:
        dirs = ensure_storage_dirs()
        safe_jid = validate_safe_id(track.job_id, "job_id")
        safe_stem = validate_safe_id(track.stem_name, "stem_name")
        stem_dir = dirs["stems"] / safe_jid
        for candidate in stem_dir.glob(f"{safe_stem}.*"):
            if candidate.is_file() and candidate.suffix.lower() in {".wav", ".flac", ".mp3", ".aac", ".m4a"}:
                return candidate
        raise FileNotFoundError(f"Stem '{safe_stem}' for job '{safe_jid}' not found.")
    if track.file_id:
        return get_file_record(track.file_id).abs_path()
    raise AudioDSPError(f"Track '{track.name}' has no file_id or stem reference.")


def _track_matches_8d_target(track: TrackMixItem, target: str) -> bool:
    if target in ("mix", "selected"):
        return track.selected if target == "selected" else True
    cat = (track.stem_category or track.stem_name or track.name or "").lower()
    return target.lower() in cat


def render_multitrack_mix(req: ExportRequest) -> Tuple[np.ndarray, int, Optional[str]]:
    """
    Render multitrack project mixdown honoring Solo, Mute, Selected mode, Trim, Offset,
    Crossfade, Track Pan/Volume, Track FX, 8D Spatialization, and Master Volume/FX.
    """
    sr = int(req.sample_rate)
    tracks = req.tracks
    if not tracks:
        raise AudioDSPError("No tracks provided to mix or export.")

    any_solo = any(t.solo for t in tracks)

    active_tracks: List[TrackMixItem] = []
    for t in tracks:
        if t.muted:
            continue
        if any_solo and not t.solo:
            continue
        if req.mode == "selected_tracks" and not t.selected:
            continue
        if req.mode == "stem" and not t.selected:
            continue
        active_tracks.append(t)

    if not active_tracks:
        # Fallback if mode=selected_tracks had none marked, pick non-muted tracks or fail clearly
        raise AudioDSPError("No audible tracks match the current Solo/Mute/Selection state.")

    rendered_segments: List[Tuple[TrackMixItem, np.ndarray]] = []
    max_samples = 0
    lossy_sources = False

    for track in active_tracks:
        src_path = _resolve_track_source_path(track)
        if src_path.suffix.lower() in {".mp3", ".aac", ".m4a", ".ogg", ".opus", ".webm"}:
            lossy_sources = True
        audio = _decode_to_stereo_float(src_path, sr)
        if audio.shape[0] == 0:
            continue

        start_idx = max(0, int(track.trim_start_sec * sr))
        end_idx = int(track.trim_end_sec * sr) if track.trim_end_sec is not None else audio.shape[0]
        end_idx = max(start_idx, min(audio.shape[0], end_idx))
        clipped = audio[start_idx:end_idx]
        if clipped.shape[0] == 0:
            continue

        processed = apply_track_effects(clipped, sr, track.effects)

        # Apply crossfade envelopes if requested
        if track.crossfade_in_sec > 0.01:
            n_cf = min(processed.shape[0], int(track.crossfade_in_sec * sr))
            if n_cf > 1:
                processed[:n_cf] *= np.sin(np.linspace(0.0, math.pi / 2.0, n_cf, dtype=np.float32))[:, None]
        if track.crossfade_out_sec > 0.01:
            n_cf = min(processed.shape[0], int(track.crossfade_out_sec * sr))
            if n_cf > 1:
                processed[-n_cf:] *= np.cos(np.linspace(0.0, math.pi / 2.0, n_cf, dtype=np.float32))[:, None]

        # Track volume & constant-power stereo panning
        pan = max(-1.0, min(1.0, track.pan))
        angle = (pan + 1.0) * (math.pi / 4.0)
        gain_l = math.cos(angle) * track.volume
        gain_r = math.sin(angle) * track.volume
        processed[:, 0] *= gain_l
        processed[:, 1] *= gain_r

        # Per-track 8D when targeting specific stems/selected tracks
        if req.spatial_8d.enabled and req.spatial_8d.target != "mix":
            if _track_matches_8d_target(track, req.spatial_8d.target):
                processed = apply_8d_spatial(processed, sr, req.spatial_8d)

        offset_samples = max(0, int(track.offset_sec * sr))
        max_samples = max(max_samples, offset_samples + processed.shape[0])
        rendered_segments.append((track, processed))

    if max_samples == 0 or not rendered_segments:
        raise AudioDSPError("Rendered timeline is empty after trimming.")

    mix = np.zeros((max_samples, 2), dtype=np.float32)
    for track, seg in rendered_segments:
        offset_samples = max(0, int(track.offset_sec * sr))
        mix[offset_samples : offset_samples + seg.shape[0]] += seg

    # Master effects & master volume
    mix = apply_track_effects(mix, sr, req.master_effects)
    mix *= float(req.master_volume)

    # Full-mix 8D spatialization when target == "mix" or mode == "8d_mix"
    if (req.spatial_8d.enabled or req.mode == "8d_mix") and req.spatial_8d.target == "mix":
        cfg_8d = req.spatial_8d.model_copy(update={"enabled": True})
        mix = apply_8d_spatial(mix, sr, cfg_8d)

    # Transparent soft-knee peak protection at -0.3 dBFS
    peak = float(np.max(np.abs(mix)))
    ceiling = 10.0 ** (-0.3 / 20.0)
    if peak > ceiling:
        mix = np.tanh(mix * (ceiling / max(peak, 1e-6)) * 1.15) * ceiling

    notice: Optional[str] = None
    if lossy_sources and req.format in {"mp3", "aac", "wav", "flac"}:
        notice = (
            "One or more source tracks originated from a lossy format; increasing export bitrate or using "
            "lossless output preserves the current waveform accurately but cannot restore frequencies lost in the original encoding."
        )
    return mix, sr, notice


def encode_audio_buffer(
    audio: np.ndarray,
    sample_rate: int,
    output_path: Path,
    fmt: str,
    quality: str,
    mp3_bitrate_kbps: Optional[int] = None,
) -> Tuple[int, Optional[int]]:
    """Encode float32 stereo audio buffer to mp3, wav, flac, or aac using FFmpeg."""
    preset = QUALITY_PRESETS.get(quality, QUALITY_PRESETS["high"])
    bitrate_kbps: Optional[int] = None

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_wav = Path(tmpdir) / "mix_src.wav"
        sf.write(str(tmp_wav), audio, sample_rate, subtype="FLOAT")

        cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(tmp_wav), "-ar", str(sample_rate), "-ac", "2"]

        if fmt == "wav":
            codec = str(preset["wav_codec"])
            cmd += ["-c:a", codec, str(output_path)]
        elif fmt == "flac":
            level = str(preset["flac_level"])
            cmd += ["-c:a", "flac", "-compression_level", level, str(output_path)]
        elif fmt == "mp3":
            kbps = mp3_bitrate_kbps if mp3_bitrate_kbps in SUPPORTED_MP3_BITRATES else int(preset["mp3_kbps"])
            bitrate_kbps = kbps
            cmd += ["-c:a", "libmp3lame", "-b:a", f"{kbps}k", str(output_path)]
        elif fmt == "aac":
            kbps = mp3_bitrate_kbps if mp3_bitrate_kbps in SUPPORTED_MP3_BITRATES else int(preset["aac_kbps"])
            bitrate_kbps = kbps
            cmd += ["-c:a", "aac", "-b:a", f"{kbps}k", "-movflags", "+faststart", str(output_path)]
        else:
            raise AudioDSPError(f"Unsupported export format '{fmt}'.")

        proc = subprocess.run(cmd, capture_output=True, timeout=240)
        if proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="ignore")
            raise AudioDSPError(f"FFmpeg export encoding failed: {err}")

    if not output_path.exists() or output_path.stat().st_size == 0:
        raise AudioDSPError("Encoded output file was missing or empty.")

    meta = probe_audio_file(output_path, display_ext=fmt)
    if meta.duration_sec <= 0.0:
        raise AudioDSPError("Encoded output has zero duration.")
    return output_path.stat().st_size, bitrate_kbps


def run_export_sync(req: ExportRequest) -> ExportResult:
    """Execute complete export pipeline (single file or ZIP package)."""
    dirs = ensure_storage_dirs()
    safe_pid = validate_safe_id(req.project_id, "project_id")
    export_dir = dirs["exports"] / safe_pid
    export_dir.mkdir(parents=True, exist_ok=True)

    export_id = f"exp_{uuid.uuid4().hex[:14]}"
    base_title = sanitize_filename(req.title or "studio_mix").rsplit(".", 1)[0]

    if req.mode == "zip_package":
        import shutil
        zip_filename = f"{base_title}_{export_id}.zip"
        zip_path = export_dir / zip_filename
        total_duration = 0.0
        notice: Optional[str] = None
        any_selected = any(t.selected and not t.muted for t in req.tracks)
        stage_dir = dirs["chunks"] / safe_pid / export_id
        stage_dir.mkdir(parents=True, exist_ok=True)
        try:
            tmp_root = stage_dir
            files_to_zip: List[Path] = []

            # Export each selected/audible track individually plus complete mix
            for idx, track in enumerate(req.tracks):
                if track.muted or (any_selected and not track.selected):
                    continue
                single_req = req.model_copy(update={"tracks": [track], "mode": "complete_mix"})
                audio, sr, tr_notice = render_multitrack_mix(single_req)
                if tr_notice:
                    notice = tr_notice
                ext = "m4a" if req.format == "aac" else req.format
                stem_name = sanitize_filename(track.name).rsplit(".", 1)[0]
                out_file = tmp_root / f"{idx + 1:02d}_{stem_name}.{ext}"
                encode_audio_buffer(audio, sr, out_file, req.format, req.quality, req.mp3_bitrate_kbps)
                files_to_zip.append(out_file)

            # Always include full mix
            mix_req = req.model_copy(update={"mode": "8d_mix" if req.spatial_8d.enabled else "complete_mix"})
            mix_audio, sr, mix_notice = render_multitrack_mix(mix_req)
            if mix_notice:
                notice = mix_notice
            total_duration = round(mix_audio.shape[0] / float(sr), 3)
            ext = "m4a" if req.format == "aac" else req.format
            mix_out = tmp_root / f"00_{base_title}_mix.{ext}"
            _, bitrate_kbps = encode_audio_buffer(
                mix_audio, sr, mix_out, req.format, req.quality, req.mp3_bitrate_kbps
            )
            files_to_zip.append(mix_out)

            with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
                for f in files_to_zip:
                    zf.write(f, arcname=f.name)
        finally:
            shutil.rmtree(stage_dir, ignore_errors=True)

        return ExportResult(
            export_id=export_id,
            filename=zip_filename,
            format="zip",
            quality=req.quality,
            bitrate_kbps=bitrate_kbps,
            sample_rate=req.sample_rate,
            duration_sec=total_duration,
            size_bytes=zip_path.stat().st_size,
            download_url=f"/api/exports/{safe_pid}/{export_id}/{zip_filename}",
            notice=notice,
        )

    # Single-file export (original, stem, selected_tracks, complete_mix, 8d_mix)
    audio, sr, notice = render_multitrack_mix(req)
    ext = "m4a" if req.format == "aac" else req.format
    out_filename = f"{base_title}_{export_id}.{ext}"
    out_path = export_dir / out_filename
    size_bytes, bitrate_kbps = encode_audio_buffer(
        audio, sr, out_path, req.format, req.quality, req.mp3_bitrate_kbps
    )
    duration_sec = round(audio.shape[0] / float(sr), 3)

    return ExportResult(
        export_id=export_id,
        filename=out_filename,
        format=req.format,
        quality=req.quality,
        bitrate_kbps=bitrate_kbps,
        sample_rate=sr,
        duration_sec=duration_sec,
        size_bytes=size_bytes,
        download_url=f"/api/exports/{safe_pid}/{export_id}/{out_filename}",
        notice=notice,
    )


def run_convert_sync(req: ConvertRequest) -> ExportResult:
    """Convert an uploaded file to target format with optional DSP/8D effects."""
    rec = get_file_record(req.file_id)
    source_is_lossy = rec.metadata.format.lower() in {"mp3", "aac", "m4a", "ogg", "opus", "webm"}

    export_req = ExportRequest(
        project_id=req.project_id,
        title=Path(rec.filename).stem,
        mode="8d_mix" if (req.spatial_8d and req.spatial_8d.enabled) else "complete_mix",
        tracks=[
            TrackMixItem(
                track_id="convert_src",
                name=rec.filename,
                file_id=rec.file_id,
                effects=req.effects or TrackEffectsConfig(),
            )
        ],
        spatial_8d=req.spatial_8d or Spatial8DConfig(),
        format=req.format,
        quality=req.quality,
        mp3_bitrate_kbps=req.mp3_bitrate_kbps,
        sample_rate=req.sample_rate,
    )
    result = run_export_sync(export_req)

    if source_is_lossy:
        if req.format in {"wav", "flac"}:
            result.notice = (
                f"Converted from lossy {rec.metadata.format.upper()} to lossless {req.format.upper()}. "
                "This preserves the decoded audio without further compression, but cannot restore details already lost in the original file."
            )
        elif result.bitrate_kbps and rec.metadata.bitrate_kbps and result.bitrate_kbps > rec.metadata.bitrate_kbps:
            result.notice = (
                f"Encoded at {result.bitrate_kbps} kbps from a {rec.metadata.bitrate_kbps} kbps {rec.metadata.format.upper()} source. "
                "Increasing bitrate does not recover lost audio information from the original file."
            )
    return result
