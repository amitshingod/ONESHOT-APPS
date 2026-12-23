"""End-to-end Playwright verification across Desktop (1440x900) and Mobile (390x844) against live FastAPI + Vite."""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = Path(
    os.environ.get(
        "E2E_SCREENSHOT_DIR",
        "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/904da5fa-f116-4ceb-ac14-6a10230f9602/scratch",
    )
)
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)


def wait_for_http(url: str, timeout: float = 25.0) -> None:
    import urllib.request

    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.4)
    raise RuntimeError(f"Service at {url} did not become ready in {timeout}s")


def main() -> int:
    backend_proc = subprocess.Popen(
        [
            str(ROOT / "backend" / ".venv" / "bin" / "uvicorn"),
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            "8000",
        ],
        cwd=str(ROOT / "backend"),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    frontend_proc = subprocess.Popen(
        ["npm", "run", "preview", "--", "--host", "127.0.0.1", "--port", "4173"],
        cwd=str(ROOT / "frontend"),
        env={**os.environ, "VITE_API_BASE_URL": "http://127.0.0.1:8000"},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )

    # Actually vite preview does NOT proxy /api unless configured; let's use vite dev OR set VITE_API_BASE_URL in preview!
    # Wait: Vite dev server proxies /api cleanly AND handles CORS; let's run vite dev for E2E or set api url!
    frontend_proc.terminate()
    frontend_proc.wait()
    frontend_proc = subprocess.Popen(
        ["npx", "vite", "--host", "127.0.0.1", "--port", "5173"],
        cwd=str(ROOT / "frontend"),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )

    try:
        wait_for_http("http://127.0.0.1:8000/api/health", timeout=30)
        wait_for_http("http://127.0.0.1:5173", timeout=30)
        print("Live backend and frontend ready.")

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # 1. Desktop E2E Workflow
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            console_errors: list[str] = []
            page.on("pageerror", lambda err: console_errors.append(str(err)))

            page.goto("http://127.0.0.1:5173", wait_until="networkidle")
            page.wait_for_selector("text=AI Audio Studio")
            page.wait_for_selector("text=Engine Ready", timeout=15000)
            page.screenshot(path=str(ARTIFACTS_DIR / "e2e_01_dashboard.png"))

            # Click "Generate Sample WAV" to test real upload -> Studio workflow
            page.click("button:has-text('Generate Sample WAV')")
            page.wait_for_selector("text=Music Studio & Remix Console", timeout=20000)
            page.wait_for_selector("text=studio_demo_groove", timeout=15000)
            page.screenshot(path=str(ARTIFACTS_DIR / "e2e_02_studio.png"))

            # Test Solo / Mute / Play Selected toggles
            page.click("button[title='Solo track']")
            page.wait_for_selector("text=Solo (1)")
            page.click("button[title='Solo track']")

            # Go to AI Separator and run real Demucs inference
            page.click("nav[aria-label='Studio workspace navigation'] button:has-text('AI Separator')")
            page.wait_for_selector("text=AI Stem Separator")
            page.click("[data-testid='start-separation-btn']")
            page.wait_for_selector("text=Verified Separated Stems (4)", timeout=120000)
            page.screenshot(path=str(ARTIFACTS_DIR / "e2e_03_separator_stems.png"))

            # Load separated stems into Studio
            page.click("button:has-text('Load Stems into Studio')")
            page.wait_for_selector("text=Music Studio & Remix Console", timeout=15000)

            # Multitrack Editor
            page.click("nav[aria-label='Studio workspace navigation'] button:has-text('Multitrack Editor')")
            page.wait_for_selector("text=Multitrack Timeline Editor")
            page.screenshot(path=str(ARTIFACTS_DIR / "e2e_04_multitrack.png"))

            # 8D Audio Studio
            page.click("nav[aria-label='Studio workspace navigation'] button:has-text('8D Audio')")
            page.wait_for_selector("text=8D Spatial Audio Studio")
            page.click("button:has-text('Enable 8D Engine')")
            page.click("button:has-text('Render 8D Mix')")
            page.wait_for_selector("button:has-text('Download')", timeout=45000)
            page.screenshot(path=str(ARTIFACTS_DIR / "e2e_05_8d_audio.png"))

            # Audio Effects
            page.click("nav[aria-label='Studio workspace navigation'] button:has-text('Audio Effects')")
            page.wait_for_selector("text=Audio Effects Rack")
            page.click("button:has-text('Vocal Air')")
            page.screenshot(path=str(ARTIFACTS_DIR / "e2e_06_effects.png"))

            # Export Center
            page.click("nav[aria-label='Studio workspace navigation'] button:has-text('Export Center')")
            page.wait_for_selector("text=Export Center & Mastering")
            page.click("button:has-text('Export MP3')")
            page.wait_for_selector("button:has-text('Download')", timeout=45000)
            page.screenshot(path=str(ARTIFACTS_DIR / "e2e_07_export.png"))

            # Project Library (Create, Duplicate, Delete)
            page.click("nav[aria-label='Studio workspace navigation'] button:has-text('Project Library')")
            page.wait_for_selector("text=Project Library (IndexedDB)")
            page.click("button:has-text('Duplicate')")
            page.wait_for_selector("text=(Copy)", timeout=10000)

            # Settings & Community Links
            page.click("nav[aria-label='Studio workspace navigation'] button:has-text('Settings')")
            page.wait_for_selector("text=About AI Audio Studio & Community")
            assert page.locator("a[href*='youtube.com/@oneshot_ytss']").count() == 1
            assert page.locator("a[href*='instagram.com/amit.shingad']").count() == 1
            assert page.locator("a[href='https://t.me/ai_to_make_master']").count() == 1

            assert not console_errors, f"Unhandled page errors: {console_errors}"
            ctx.close()

            # 2. Mobile Responsive Touch Viewport (390x844)
            mctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            mpage = mctx.new_page()
            mpage.goto("http://127.0.0.1:5173", wait_until="networkidle")
            mpage.wait_for_selector("nav[aria-label='Mobile studio dock']")
            # Assert no horizontal overflow on mobile
            overflow = mpage.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
            assert not overflow, "Mobile viewport has unexpected horizontal overflow"
            mpage.screenshot(path=str(ARTIFACTS_DIR / "e2e_08_mobile_home.png"))

            # Open More drawer and navigate to Export Center
            mpage.click("[data-testid='mobile-more-nav']")
            mpage.wait_for_selector("text=All Studio Workspaces")
            mpage.locator("button:has-text('Export Center'):visible").click()
            mpage.wait_for_selector("text=Export Center & Mastering")
            mpage.screenshot(path=str(ARTIFACTS_DIR / "e2e_09_mobile_export.png"))

            mctx.close()
            browser.close()
            print("ALL E2E DESKTOP & MOBILE CHECKS PASSED!")
            return 0
    finally:
        backend_proc.terminate()
        frontend_proc.terminate()
        backend_proc.wait(timeout=5)
        frontend_proc.wait(timeout=5)


if __name__ == "__main__":
    sys.exit(main())
