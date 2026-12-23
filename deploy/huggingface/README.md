---
title: AI Audio Studio Backend
emoji: 🎛️
colorFrom: green
colorTo: black
sdk: docker
app_port: 7860
pinned: false
---

# AI Audio Studio — Backend (Demucs)

FastAPI + Demucs stem separation backend for the AI Audio Studio Android app.

## Deploy (free, Hugging Face Spaces)

1. huggingface.co par account banavo (free)
2. **New Space** → naam `ai-audio-studio-backend` → SDK: **Docker** → Hardware: **CPU basic (free)**
3. Space bane pachhi **Files** tab ma:
   - `deploy/huggingface/Dockerfile` ne Space na root ma `Dockerfile` naam thi upload karo
   - Aa README ne Space na root ma `README.md` naam thi upload karo
   - Aakhu `backend/` folder upload karo
4. Build chalu thashe (10–20 min, torch + model download). Green **Running** aave etle taiyaar.
5. Backend URL: `https://<tamaru-username>-ai-audio-studio-backend.hf.space`
6. Android app ma **Settings → AI Backend Connection** ma aa URL nakhi **Save & Test Connection** dabavo.

## Notes

- Free CPU par ek song separation ma ketlik minutes lagshe — normal chhe.
- Space 48 kalak use na thay to sleep thai jashe; pehli request par jagta 1–2 min lagshe.
- Storage temporary chhe; stems download kari levana.
