import React, { useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Cpu,
  FileAudio,
  FolderOpen,
  HardDrive,
  Layers,
  Plus,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import { studioApi } from "../services/api";
import { getActiveTimelineDuration, useStudioStore } from "../store/studioStore";
import { formatBytes, formatTimecode, synthesizeStudioDemoWav } from "../utils/formatters";

const SUPPORTED_FORMATS = ["WAV", "MP3", "FLAC", "AAC", "M4A", "OGG", "OPUS", "WEBM"];

export const DashboardPage: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);

  const activeProject = useStudioStore((s) => s.activeProject);
  const projects = useStudioStore((s) => s.projects);
  const jobs = useStudioStore((s) => s.jobs);
  const backendHealthy = useStudioStore((s) => s.backendHealthy);
  const backendStorage = useStudioStore((s) => s.backendStorage);
  const localQuota = useStudioStore((s) => s.localQuota);

  const setSection = useStudioStore((s) => s.setSection);
  const createNewProject = useStudioStore((s) => s.createNewProject);
  const openProject = useStudioStore((s) => s.openProject);
  const addTrackFromUpload = useStudioStore((s) => s.addTrackFromUpload);
  const cancelBackgroundJob = useStudioStore((s) => s.cancelBackgroundJob);
  const showToast = useStudioStore((s) => s.showToast);

  const activeJobs = jobs.filter((j) => j.status === "running" || j.status === "queued");

  const handleFilesSelected = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploading(true);
    setUploadPct(0);
    try {
      for (let i = 0; i < arr.length; i++) {
        const file = arr[i];
        const uploaded = await studioApi.uploadAudio(file, activeProject.id, (pct) => {
          setUploadPct(Math.round(((i + pct / 100) / arr.length) * 100));
        });
        await addTrackFromUpload(uploaded, file);
      }
      showToast(`Imported ${arr.length} audio track(s) into "${activeProject.name}".`, "success");
      setSection("studio");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload failed.", "error");
    } finally {
      setUploading(false);
      setUploadPct(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleLoadDemoGroove = async () => {
    const demoFile = synthesizeStudioDemoWav(6.0, 44100);
    await handleFilesSelected([demoFile]);
  };

  return (
    <div className="space-y-6 pb-8">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.flac,.aac,.m4a,.ogg,.opus,.webm"
        className="hidden"
        onChange={(e) => e.target.files && void handleFilesSelected(e.target.files)}
      />

      {/* Low Storage Warning */}
      {localQuota?.lowStorageWarning && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-100/90 space-y-1">
            <p className="font-semibold">Local browser storage is running low ({localQuota.percentUsed}% used)</p>
            <p className="text-amber-200/75">
              Only {formatBytes(localQuota.remainingBytes)} remaining in IndexedDB. Export and clean up unused
              projects in the Project Library to keep autosave reliable.
            </p>
          </div>
        </div>
      )}

      {/* Hero Action Hub */}
      <section className="studio-glass rounded-3xl p-5 sm:p-7 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#2EE59D]/[0.08] blur-3xl pointer-events-none"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 bg-white/[0.05] border border-white/10 text-[11px] uppercase tracking-[0.14em] text-[#2EE59D]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Hybrid Demucs + Web Audio DAW</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              AI Audio Studio
            </h1>
            <p className="text-sm text-white/65 leading-relaxed">
              Separate vocals & instruments with neural Demucs models, remix multi-song arrangements in real-time
              multitrack sync, craft headphone 8D spatial mixes, and master to WAV, FLAC, MP3, or AAC.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void createNewProject()}
              className="flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium bg-white/[0.06] hover:bg-white/[0.11] border border-white/12 text-white transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#2EE59D]" />
              <span>New Project</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold bg-gradient-to-r from-[#2EE59D] to-[#3B9EFF] text-[#05120e] shadow-[0_6px_24px_rgba(46,229,157,0.24)] hover:brightness-110 transition-all cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              <span>{uploading ? `Uploading ${uploadPct}%` : "Upload Audio"}</span>
            </button>

            <button
              type="button"
              onClick={() => setSection("separator")}
              className="flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium bg-[#3B9EFF]/15 hover:bg-[#3B9EFF]/25 border border-[#3B9EFF]/35 text-[#88c4ff] transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>AI Separate</span>
            </button>

            <button
              type="button"
              onClick={() => setSection("studio")}
              className="flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium bg-white/[0.06] hover:bg-white/[0.11] border border-white/12 text-white transition-all cursor-pointer"
            >
              <Layers className="w-4 h-4 text-[#A86EFF]" />
              <span>Music Studio</span>
            </button>
          </div>
        </div>
      </section>

      {/* Empty State for New Users when current project has 0 tracks */}
      {activeProject.tracks.length === 0 && (
        <section className="studio-card rounded-3xl p-6 sm:p-8 border-dashed border-white/15 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#2EE59D]/12 border border-[#2EE59D]/30 flex items-center justify-center shrink-0">
              <FileAudio className="w-6 h-6 text-[#2EE59D]" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-white">
                Start your first mix in &ldquo;{activeProject.name}&rdquo;
              </h2>
              <p className="text-xs sm:text-sm text-white/60 max-w-xl">
                Upload a song to split into Vocals, Drums, Bass, Guitar, and Piano, or generate a real multi-layer
                demo WAV track to test AI separation, 8D panning, and effects right away.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0 w-full md:w-auto">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 md:flex-none rounded-xl px-4 py-2.5 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] transition-colors cursor-pointer"
            >
              Choose Audio File
            </button>
            <button
              type="button"
              onClick={() => void handleLoadDemoGroove()}
              disabled={uploading || !backendHealthy}
              className="flex-1 md:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white transition-colors cursor-pointer disabled:opacity-45"
            >
              <Wand2 className="w-3.5 h-3.5 text-[#FFD13B]" />
              <span>Generate Sample WAV</span>
            </button>
          </div>
        </section>
      )}

      {/* Telemetry & Info Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Storage Usage */}
        <section className="studio-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/65">
              <HardDrive className="w-4 h-4 text-[#3B9EFF]" />
              <span>Storage Usage</span>
            </div>
            <span className="tabular-nums font-mono text-xs text-[#2EE59D]">
              {localQuota ? `${localQuota.percentUsed}%` : "0%"}
            </span>
          </div>
          <div className="space-y-2">
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  localQuota?.lowStorageWarning ? "bg-amber-400" : "bg-gradient-to-r from-[#3B9EFF] to-[#2EE59D]"
                }`}
                style={{ width: `${Math.min(100, Math.max(3, localQuota?.percentUsed ?? 3))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-white/60 tabular-nums">
              <span>Local IndexedDB: {formatBytes(localQuota?.usageBytes ?? 0)}</span>
              <span>Free: {formatBytes(localQuota?.remainingBytes ?? 0)}</span>
            </div>
            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-white/50 tabular-nums">
              <span>Backend Temp Cache</span>
              <span>{backendStorage ? formatBytes(backendStorage.total_used_bytes) : "Offline"}</span>
            </div>
          </div>
        </section>

        {/* Supported Audio Formats */}
        <section className="studio-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/65">
              <FileAudio className="w-4 h-4 text-[#A86EFF]" />
              <span>Supported Formats</span>
            </div>
            <span className="text-[11px] text-white/45">FFmpeg Engine</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SUPPORTED_FORMATS.map((fmt) => (
              <span
                key={fmt}
                className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] font-mono text-[11px] text-white/80"
              >
                {fmt}
              </span>
            ))}
          </div>
          <p className="text-[11px] text-white/50">
            Export up to 48 kHz WAV/FLAC lossless, AAC, or 320 kbps MP3 &amp; ZIP stem bundles.
          </p>
        </section>

        {/* Processing Status */}
        <section className="studio-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/65">
              <Cpu className="w-4 h-4 text-[#2EE59D]" />
              <span>Processing Status</span>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                backendHealthy ? "text-[#2EE59D]" : "text-[#FF5D73]"
              }`}
            >
              <Activity className="w-3 h-3" />
              {backendHealthy ? "Online" : "Offline"}
            </span>
          </div>
          {activeJobs.length > 0 ? (
            <div className="space-y-2">
              {activeJobs.slice(0, 2).map((job) => (
                <div key={job.job_id} className="rounded-xl bg-black/40 border border-white/10 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white/90 font-medium truncate">{job.model || job.type}</span>
                    <span className="tabular-nums font-mono text-[#2EE59D]">{Math.round(job.progress)}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#2EE59D] transition-all"
                      style={{ width: `${Math.max(5, job.progress)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-white/50">
                    <span className="truncate">{job.stage.replace(/_/g, " ")}</span>
                    <button
                      type="button"
                      onClick={() => void cancelBackgroundJob(job.job_id)}
                      className="text-[#FF5D73] hover:underline cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-black/30 border border-white/[0.06] p-3 text-xs text-white/55">
              {jobs.length > 0
                ? `Idle · Last job ${jobs[0].status} (${jobs[0].model || jobs[0].type})`
                : "No active AI jobs. Queue remains non-blocking while you edit."}
            </div>
          )}
        </section>
      </div>

      {/* Recent Projects */}
      <section className="studio-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-[#FFD13B]" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white/80">Recent Projects</h2>
          </div>
          <button
            type="button"
            onClick={() => setSection("projects")}
            className="inline-flex items-center gap-1 text-xs text-[#2EE59D] hover:underline cursor-pointer"
          >
            <span>All Projects</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {projects.slice(0, 6).map((proj) => {
            const isCurrent = proj.id === activeProject.id;
            const dur = getActiveTimelineDuration(proj.tracks);
            return (
              <button
                key={proj.id}
                type="button"
                onClick={() => {
                  void openProject(proj.id);
                  setSection("studio");
                }}
                className={`text-left rounded-2xl p-4 border transition-all cursor-pointer ${
                  isCurrent
                    ? "bg-[#2EE59D]/[0.08] border-[#2EE59D]/40"
                    : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.08]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="font-medium text-sm text-white truncate">{proj.name}</span>
                  {isCurrent && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#2EE59D]/20 text-[#2EE59D] font-semibold">
                      Active
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs text-white/50 tabular-nums">
                  <span>{proj.tracks.length} track(s)</span>
                  <span>{formatTimecode(dur)}</span>
                </div>
                <p className="mt-2 text-[11px] text-white/40">
                  Updated {new Date(proj.updatedAt).toLocaleDateString()}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
