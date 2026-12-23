"""Hugging Face Space banavi ne backend deploy karo.
Usage: HF_TOKEN=hf_xxx python deploy.py <hf-username>
Token: huggingface.co/settings/tokens -> New token -> Write permission
"""
import os
import sys
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parents[2]  # repo root
token = os.environ.get("HF_TOKEN")
username = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("HF_USERNAME")
if not token or not username:
    sys.exit("HF_TOKEN ane username joiye chhe")

api = HfApi(token=token)
repo_id = f"{username}/ai-audio-studio-backend"

api.create_repo(repo_id, repo_type="space", space_sdk="docker", exist_ok=True)
print("Space ready:", repo_id)

api.upload_file(
    path_or_fileobj=str(ROOT / "deploy/huggingface/Dockerfile"),
    path_in_repo="Dockerfile", repo_id=repo_id, repo_type="space")
api.upload_file(
    path_or_fileobj=str(ROOT / "deploy/huggingface/README.md"),
    path_in_repo="README.md", repo_id=repo_id, repo_type="space")
api.upload_folder(
    folder_path=str(ROOT / "backend"),
    path_in_repo="backend", repo_id=repo_id, repo_type="space",
    ignore_patterns=["tests/*", "__pycache__/*", "storage/*", "models_cache/*", ".env"])
print("Upload complete. Build chalu thayu hashe.")
print(f"Backend URL: https://{username}-ai-audio-studio-backend.hf.space")
print(f"Space page:  https://huggingface.co/spaces/{repo_id}")
