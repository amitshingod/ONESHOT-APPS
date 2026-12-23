# AI Audio Studio

A full-featured, open-source AI music production platform combining **Demucs neural stem separation**, **synchronized multitrack DAW editing**, **multi-song remixing**, **13 real-time & studio DSP audio effects**, **8D stereo spatialization**, **multi-format FFmpeg mastering/export**, and **Capacitor Android packaging**.

Zero mandatory login, signup, or paid subscriptions.

## Core Capabilities

- **Dashboard**: New Project, Upload Audio (chunked large-file support), AI Separate, Studio Launcher, Recent Projects, IndexedDB & Backend Storage telemetry, Supported Formats matrix, and Live Processing Status.
- **AI Stem Separator**: Real Meta Research **Demucs** inference (`htdemucs`, `htdemucs_ft`, `htdemucs_6s` with Guitar & Piano, `mdx_extra_q`, 2-stem Vocal/Background, and specialized Melody/Background separation) with live worker progress, cancellation, FFprobe verification, WaveSurfer.js auditioning, individual downloads, and ZIP export.
- **Music Studio & Multitrack Timeline Editor**: Drift-free Web Audio API scheduler with Solo, Mute, Selected-Tracks playback, Volume, Pan, Drag alignment, Trim, Split at Playhead, Crossfades, Duplicate, Rename, Delete, and multi-song remixing.
- **8D Audio Studio**: Circular, Left-to-Right, and Right-to-Left stereo spatial motion, movement speed, stereo width, interaural depth cues, reverb, echo, live 360° visualizer, per-stem targeting (`Complete Mix`, `Selected`, `Vocals`, `Bass`, `Drums`), and 8D export.
- **Audio Effects Rack**: 3-Band Equalizer, Bass Boost, Treble Control, Compressor, Studio Reverb, Stereo Echo, Noise Reduction, Pitch Control, Speed Control, Fade In, Fade Out, Stereo Enhancer, and Volume Normalization.
- **Export Center**: Export `Complete Mix`, `Selected Tracks`, `8D Mix`, `Individual Stems`, `Original Audio`, or `ZIP Package` to `MP3` (`128`/`192`/`256`/`320` kbps), `WAV`, `FLAC`, and `AAC` across `Low`, `Standard`, `High`, and `Maximum` quality tiers, plus direct `/api/convert` format conversion.
- **Project Library**: Zero-login IndexedDB persistence separating arrangement settings from temporary media, with Rename, Duplicate, Delete, JSON Settings Export/Import, and low-storage warnings.
- **Web + Android APK**: Responsive AMOLED dark UI with independent touch-friendly mobile dock & Capacitor Android native file/permission/back-button/lifecycle support.

## Project Structure

```
ONESHOT-APPS/
├── backend/              # FastAPI + Demucs + FFmpeg/SciPy audio DSP engine
├── frontend/             # React + TypeScript + Vite + Tailwind + WaveSurfer + Capacitor
│   └── android/          # Native Capacitor Android Gradle project
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DEPLOYMENT.md
│   └── ANDROID_BUILD_GUIDE.md
└── .env.example
```

## Quick Start

### 1. Backend (Python 3.12 + FFmpeg + Demucs)

Ensure `ffmpeg` and `ffprobe` are installed (`sudo apt-get install -y ffmpeg libsndfile1`), then:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### 2. Frontend (React + Vite)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`.

## API Reference

| Endpoint | Purpose |
|---|---|
| `POST /api/upload` | Single-shot or chunked audio upload with FFprobe validation & peak overview |
| `POST /api/separate` | Enqueue background Demucs AI stem separation job |
| `GET /api/jobs/{id}` | Retrieve job progress, stage, logs, and results |
| `POST /api/jobs/{id}/cancel` | Terminate active AI separation or export job |
| `GET /api/stems/{id}` | Fetch stem manifest, stream individual stem, or download ZIP |
| `POST /api/export` | Render multitrack / 8D / stem mix to MP3, WAV, FLAC, AAC, or ZIP |
| `POST /api/convert` | Direct audio format conversion with optional DSP/8D chain |
| `DELETE /api/projects/{id}` | Clean up backend temporary uploads, stems, and exports for a project |

## Testing

### Backend Integration Tests (FastAPI + Real Demucs + FFmpeg)
```bash
cd backend
.venv/bin/python -m pytest -v
```

### Frontend Unit & Component Tests (Vitest + IndexedDB + Web Audio)
```bash
cd frontend
npm test
```

## Android APK Build

See [docs/ANDROID_BUILD_GUIDE.md](docs/ANDROID_BUILD_GUIDE.md) for complete instructions. Quick debug APK build:

```bash
cd frontend
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

## Community & Support

- **YouTube**: https://youtube.com/@oneshot_ytss?si=FCcjdiobOz5Yz4R4x
- **Instagram**: https://www.instagram.com/amit.shingad?evlk=MXZjd3JwMjc3MmZqbw==
- **Telegram**: https://t.me/ai_to_make_master
