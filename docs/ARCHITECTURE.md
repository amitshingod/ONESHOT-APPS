# Architecture — AI Audio Studio

## Hybrid Processing Architecture

AI Audio Studio splits heavy neural inference and lossless audio encoding from real-time multitrack mixing so both desktop browsers and mobile Android devices stay responsive at 60 fps.

```
┌────────────────────────────────────────────────────────────────┐
│                  Frontend (React + TypeScript)                 │
│  Web / Capacitor Android WebView                               │
│                                                                │
│  • Zustand Studio Store + IndexedDB (arrangements & FX state)  │
│  • Web Audio API Engine (zero-drift lookahead scheduler,       │
│    real-time EQ/Compressor/Reverb/Echo/Width/8D spatial bus)   │
│  • WaveSurfer.js + HiDPI Canvas Waveforms                      │
│  • Chunked Large-File Uploader & Background Job Poller         │
└───────────────────────────┬────────────────────────────────────┘
                            │ HTTP REST (/api/*)
                            ▼
┌────────────────────────────────────────────────────────────────┐
│                 Backend Engine (Python + FastAPI)              │
│                                                                │
│  • Validation & Security: ffprobe stream checks, safe path     │
│    containment, upload size/duration caps, TTL temp cleanup    │
│  • Isolated Demucs Worker Subprocess Pool:                     │
│    htdemucs, htdemucs_ft, htdemucs_6s, mdx_extra_q, 2-stem     │
│    with real segment progress callbacks & SIGTERM cancellation │
│  • Audio DSP & Export Engine: FFmpeg (libmp3lame, flac, aac,   │
│    librubberband, afftdn, acompressor) + SciPy fftconvolve     │
│    algorithmic stereo reverb + stereo 8D azimuth/ITD DSP       │
└────────────────────────────────────────────────────────────────┘
```

## AI Model Transparency

| Model ID | Engine | Native Stems | Derived Stems | Notes |
|---|---|---|---|---|
| `htdemucs` | Meta Hybrid Transformer Demucs | Vocals, Drums, Bass, Other | — | Fast 4-stem balanced separation |
| `htdemucs_ft` | Fine-Tuned HTDemucs | Vocals, Drums, Bass, Other | — | Higher separation precision, slower on CPU |
| `htdemucs_6s` | 6-Source HTDemucs | Vocals, Drums, Bass, Guitar, Piano, Other | — | Dedicated Guitar & Piano neural heads |
| `mdx_extra_q` | Quantized MDX-Net Extra | Vocals, Drums, Bass, Other | — | Frequency-domain transient clarity |
| `htdemucs_2s` | HTDemucs 2-Stem | Vocals | Background Audio | Background = `drums + bass + other` residual sum |
| `htdemucs_melody_bg` | 6-Source HTDemucs + Composite | Vocals, Drums, Bass, Guitar, Piano, Other | Melody, Background Audio | Melody = `guitar + piano + other`; Background = all non-vocal stems |

## Storage Separation

- **IndexedDB (`ai_audio_studio_db`)**: Stores project arrangements, track offsets/trims/crossfades, Solo/Mute/Selection, FX chains, 8D settings, and optional local audio blob cache with quota estimation warnings.
- **Backend Temporary Storage (`backend/storage/`)**: Stores uploaded source files, separated stem WAV/FLAC/MP3 files, and rendered exports scoped by sanitized `project_id`, with automatic retention cleanup and explicit `DELETE /api/projects/{id}` teardown.
