# AI Audio Studio backend — Hugging Face Spaces (Docker, free CPU)
# Space repo root ma aa Dockerfile + backend/ folder mukvana chhe.
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg curl git \
    && rm -rf /var/lib/apt/lists/*

# Hugging Face Spaces user 1000 thi chale chhe
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    BACKEND_HOST=0.0.0.0 \
    BACKEND_PORT=7860 \
    STORAGE_DIR=/tmp/ai-audio-storage \
    TORCH_HOME=/home/user/.cache/torch \
    DEMUCS_DEVICE=cpu \
    MAX_CONCURRENT_AI_JOBS=1 \
    CORS_ORIGINS=https://localhost,capacitor://localhost,http://localhost

WORKDIR /home/user/app

# CPU-only torch (nanu size, GPU vagar)
RUN pip install --no-cache-dir --user torch torchaudio \
    --index-url https://download.pytorch.org/whl/cpu

COPY --chown=user backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --user -r requirements.txt

COPY --chown=user backend/app ./app

# htdemucs model weights pehlathi download — pehli request fast thashe
RUN python -c "from demucs.pretrained import get_model; get_model('htdemucs')" || true

EXPOSE 7860
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
