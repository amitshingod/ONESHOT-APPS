import React, { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Instagram,
  RefreshCw,
  Send,
  Server,
  Smartphone,
  Youtube,
} from "lucide-react";
import { getApiBaseUrl, setApiBaseUrl } from "../services/api";
import { ensureAndroidStoragePermissions, isNativeAndroid } from "../services/nativeBridge";
import { useStudioStore } from "../store/studioStore";
import { formatBytes } from "../utils/formatters";

export const SettingsPage: React.FC = () => {
  const backendHealthy = useStudioStore((s) => s.backendHealthy);
  const autoSaveEnabled = useStudioStore((s) => s.autoSaveEnabled);
  const localQuota = useStudioStore((s) => s.localQuota);
  const backendStorage = useStudioStore((s) => s.backendStorage);

  const setAutoSave = useStudioStore((s) => s.setAutoSave);
  const refreshBackendStatus = useStudioStore((s) => s.refreshBackendStatus);
  const showToast = useStudioStore((s) => s.showToast);

  const [apiUrlInput, setApiUrlInput] = useState(getApiBaseUrl());
  const [testing, setTesting] = useState(false);

  const handleSaveApiUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiBaseUrl(apiUrlInput);
    setTesting(true);
    await refreshBackendStatus();
    setTesting(false);
    showToast("Updated backend API endpoint.", "info");
  };

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white">Studio Settings &amp; Community</h1>
        <p className="text-xs sm:text-sm text-white/60">
          Configure hybrid AI server connectivity, autosave behavior, Android storage access, and community channels.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Backend Server Connection */}
        <section className="studio-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/75">
              <Server className="w-4 h-4 text-[#2EE59D]" />
              <span>AI Backend Connection</span>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                backendHealthy ? "text-[#2EE59D]" : "text-[#FF5D73]"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {backendHealthy ? "Connected" : "Unreachable"}
            </span>
          </div>

          <form onSubmit={(e) => void handleSaveApiUrl(e)} className="space-y-3">
            <div>
              <label htmlFor="api-base-url" className="block text-xs text-white/60 mb-1">
                FastAPI Server Base URL (leave blank on web proxy, or set LAN/HTTPS URL for Android APK)
              </label>
              <input
                id="api-base-url"
                type="text"
                value={apiUrlInput}
                onChange={(e) => setApiUrlInput(e.target.value)}
                placeholder="http://192.168.1.50:8000"
                className="w-full rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-sm text-white font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={testing}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? "animate-spin" : ""}`} />
              <span>Save &amp; Test Connection</span>
            </button>
          </form>
        </section>

        {/* Persistence, Storage & Mobile */}
        <section className="studio-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/75">
            <HardDrive className="w-4 h-4 text-[#3B9EFF]" />
            <span>Storage &amp; Mobile Runtime</span>
          </div>

          <label className="flex items-center justify-between rounded-2xl bg-black/40 border border-white/[0.08] p-3.5 cursor-pointer">
            <div>
              <p className="text-xs font-semibold text-white">Automatic Project Save</p>
              <p className="text-[11px] text-white/50">Continuously persist timeline edits and DSP knobs to IndexedDB</p>
            </div>
            <input
              type="checkbox"
              checked={autoSaveEnabled}
              onChange={(e) => setAutoSave(e.target.checked)}
              className="w-4 h-4 accent-[#2EE59D]"
            />
          </label>

          <div className="rounded-2xl bg-black/40 border border-white/[0.08] p-3.5 text-xs space-y-1.5 text-white/70 tabular-nums">
            <div className="flex justify-between">
              <span>IndexedDB Local Usage</span>
              <span>{localQuota ? `${formatBytes(localQuota.usageBytes)} / ${formatBytes(localQuota.quotaBytes)}` : "—"}</span>
            </div>
            <div className="flex justify-between">
              <span>Backend Temporary Storage</span>
              <span>{backendStorage ? formatBytes(backendStorage.total_used_bytes) : "Offline"}</span>
            </div>
            <div className="flex justify-between">
              <span>Runtime Platform</span>
              <span>{isNativeAndroid() ? "Capacitor Android Native" : "Web Browser"}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void ensureAndroidStoragePermissions().then((ok) => showToast(ok ? "Storage access ready." : "Storage permission denied.", ok ? "success" : "error"))}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#2EE59D]" />
            <span>Verify Mobile Storage Permissions</span>
          </button>
        </section>
      </div>

      {/* About & Official Community Support Links */}
      <section className="studio-glass rounded-3xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">About AI Audio Studio &amp; Community</h2>
          <p className="text-xs text-white/60 mt-1">
            Open-source hybrid music production studio powered by Meta Demucs neural separation, Web Audio API,
            WaveSurfer.js, FFmpeg, and Capacitor Android. No login, subscriptions, or paywalls required.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <a
            href="https://youtube.com/@oneshot_ytss?si=FCcjdiobOz5Yz4R4x"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-2xl p-4 bg-white/[0.04] hover:bg-[#FF455E]/15 border border-white/10 hover:border-[#FF455E]/45 transition-all"
          >
            <div className="flex items-center gap-3">
              <Youtube className="w-5 h-5 text-[#FF455E]" />
              <div>
                <p className="text-xs font-semibold text-white">YouTube</p>
                <p className="text-[11px] text-white/50">@oneshot_ytss</p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-white/40" />
          </a>

          <a
            href="https://www.instagram.com/amit.shingad?evlk=MXZjd3JwMjc3MmZqbw=="
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-2xl p-4 bg-white/[0.04] hover:bg-[#A86EFF]/15 border border-white/10 hover:border-[#A86EFF]/45 transition-all"
          >
            <div className="flex items-center gap-3">
              <Instagram className="w-5 h-5 text-[#A86EFF]" />
              <div>
                <p className="text-xs font-semibold text-white">Instagram</p>
                <p className="text-[11px] text-white/50">@amit.shingad</p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-white/40" />
          </a>

          <a
            href="https://t.me/ai_to_make_master"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-2xl p-4 bg-white/[0.04] hover:bg-[#3B9EFF]/15 border border-white/10 hover:border-[#3B9EFF]/45 transition-all"
          >
            <div className="flex items-center gap-3">
              <Send className="w-5 h-5 text-[#3B9EFF]" />
              <div>
                <p className="text-xs font-semibold text-white">Telegram</p>
                <p className="text-[11px] text-white/50">t.me/ai_to_make_master</p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-white/40" />
          </a>
        </div>
      </section>
    </div>
  );
};
