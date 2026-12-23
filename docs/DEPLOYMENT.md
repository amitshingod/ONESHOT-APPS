# Deployment Guide — AI Audio Studio

## 1. Backend Deployment (FastAPI + Demucs + FFmpeg)

### System Requirements
- Linux/macOS/Windows host with Python 3.12+
- `ffmpeg` and `ffprobe` installed on `PATH` (with `libmp3lame` and `librubberband`)
- Minimum 4 GB RAM (8+ GB recommended for `htdemucs_6s` / `htdemucs_ft`)

### Production Launch
```bash
cd backend
cp .env.example .env
# Edit CORS_ORIGINS, MAX_UPLOAD_MB, STORAGE_DIR, DEMUCS_DEVICE as needed

.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
```

> Use `--workers 1` when running the built-in in-memory `JobManager` subprocess queue so job status polling (`GET /api/jobs/{id}`) stays consistent across requests. For multi-worker horizontal scaling, front it with Redis/RQ or sticky routing.

## 2. Frontend Web Deployment

```bash
cd frontend
cp .env.example .env
# Set VITE_API_BASE_URL=https://api.your-studio-domain.com (or proxy /api via Nginx)
npm install
npm run build
```

Serve `frontend/dist/` via Nginx, Caddy, Cloudflare Pages, or Vercel, and proxy `/api/*` to the FastAPI backend:

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:8000/api/;
    client_max_body_size 250M;
    proxy_read_timeout 300s;
}
```

## 3. Optional Object Storage Adapter

Set `OBJECT_STORAGE_MODE=s3`, `S3_BUCKET`, `S3_REGION`, and `S3_ENDPOINT_URL` in `backend/.env` to enable S3 URI artifact addressing alongside the local fast processing cache.
