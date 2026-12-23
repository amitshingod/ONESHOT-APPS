import React, { useMemo, useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Cpu,
  Download,
  Layers,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
} from "lucide-react";
import { WaveSurferPreview } from "../components/audio/WaveSurferPreview";
import { studioApi } from "../services/api";
import { downloadAudioArtifact } from "../services/nativeBridge";
import { STEM_COLORS, useStudioStore } from "../store/studioStore";
import type { StemCategory, UploadResult } from "../types/studio";
import { formatBytes, formatTimecode } from "../utils/formatters";

export const SeparatorPage: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeProject = useStudioStore((s) => s.activeProject);
  const models = useStudioStore((s) => s.models);
  const jobs = useStudioStore((s) => s.jobs);
  const backendHealthy = useStudioStore((s) => s.backendHealthy);

  const addTrackFromUpload = useStudioStore((s) => s.addTrackFromUpload);
  const importStemsToProject = useStudioStore((s) => s.importStemsToProject);
  const trackBackgroundJob = useStudioStore((s) => s.trackBackgroundJob);
  const cancelBackgroundJob = useStudioStore((s) => s.cancelBackgroundJob);
  const setSection = useStudioStore((s) => s.setSection);
  const showToast = useStudioStore((s) => s.showToast);

  const [selectedModelId, setSelectedModelId] = useState<string>("htdemucs");
  const [outputFormat, setOutputFormat] = useState<"wav" | "flac" | "mp3">("wav");
  const [shifts, setShifts] = useState<number>(1);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadedSource, setUploadedSource] = useState<UploadResult | null>(null);
  const [startingJob, setStartingJob] = useState(false);

  // Fallback list of tracks already uploaded in project with valid fileId
  const uploadedTracksInProject = useMemo(
    () => activeProject.tracks.filter((t) => Boolean(t.fileId)),
    [activeProject.tracks]
  );
  const [selectedFileId, setSelectedFileId] = useState<string>("");

  const effectiveFileId = uploadedSource?.file_id || selectedFileId || uploadedTracksInProject[0]?.fileId || "";
  const activeModel = models.find((m) => m.id === selectedModelId) || models[0];
  const sepJobs = jobs.filter((j) => j.type === "separate");
  const latestCompletedJob = sepJobs.find((j) => j.status === "completed" && j.result?.stems?.length);
  const runningJob = sepJobs.find((j) => j.status === "running" || j.status === "queued");

  const handleUploadSource = async (file: File) => {
    setUploading(true);
    setUploadPct(0);
    try {
      const res = await studioApi.uploadAudio(file, activeProject.id, setUploadPct);
      setUploadedSource(res);
      setSelectedFileId(res.file_id);
      await addTrackFromUpload(res, file);
      showToast(`Uploaded "${file.name}" ready for AI stem separation.`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Audio upload validation failed.", "error");
    } finally {
      setUploading(false);
      setUploadPct(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleStartSeparation = async () => {
    if (!effectiveFileId) {
      showToast("Upload or select an audio track first.", "info");
      return;
    }
    setStartingJob(true);
    try {
      const job = await studioApi.startSeparation({
        file_id: effectiveFileId,
        project_id: activeProject.id,
        model: selectedModelId,
        output_format: outputFormat,
        shifts,
      });
      trackBackgroundJob(job);
      showToast(`Started neural separation (${selectedModelId}).`, "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to start AI separation.", "error");
    } finally {
      setStartingJob(false);
    }
  };

  const handleDownloadStem = async (url: string, filename: string) => {
    try {
      await downloadAudioArtifact(url, filename);
      showToast(`Downloaded ${filename}`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Download failed.", "error");
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.flac,.aac,.m4a,.ogg,.opus,.webm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadSource(f);
        }}
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white">AI Stem Separator</h1>
          <p className="text-xs sm:text-sm text-white/60">
            Real Demucs neural inference running in isolated background workers. Editor stays unlocked during processing.
          </p>
        </div>
      </div>

      {/* Step 1 + 2: Source Audio & Model Selection */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Source Selection Card */}
        <section className="lg:col-span-5 studio-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white/70">
              1. Source Audio Input
            </h2>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? `Uploading ${uploadPct}%` : "Upload File"}</span>
            </button>
          </div>

          {uploadedTracksInProject.length > 0 && (
            <div className="space-y-1.5">
              <label htmlFor="sep-source-select" className="text-xs text-white/60 block">
                Or use an uploaded track in &ldquo;{activeProject.name}&rdquo;
              </label>
              <select
                id="sep-source-select"
                value={effectiveFileId}
                onChange={(e) => {
                  setSelectedFileId(e.target.value);
                  setUploadedSource(null);
                }}
                className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#2EE59D]"
              >
                {uploadedTracksInProject.map((t) => (
                  <option key={t.id} value={t.fileId}>
                    {t.name} ({formatTimecode(t.durationSec)} · {t.format.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
          )}

          {uploadedSource ? (
            <div className="rounded-2xl bg-black/40 border border-[#2EE59D]/30 p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white truncate">{uploadedSource.filename}</span>
                <span className="text-[#2EE59D] font-mono">Validated</span>
              </div>
              <div className="text-white/55 tabular-nums flex flex-wrap gap-3">
                <span>{formatTimecode(uploadedSource.metadata.duration_sec)}</span>
                <span>{uploadedSource.metadata.sample_rate} Hz</span>
                <span>{uploadedSource.metadata.channels}ch</span>
                <span>{formatBytes(uploadedSource.metadata.size_bytes)}</span>
              </div>
            </div>
          ) : effectiveFileId ? null : (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="rounded-2xl border border-dashed border-white/15 hover:border-[#2EE59D]/50 bg-black/30 p-6 text-center cursor-pointer transition-colors"
            >
              <Upload className="w-6 h-6 text-[#2EE59D] mx-auto mb-2" />
              <p className="text-xs font-medium text-white">Drop or tap to select audio</p>
              <p className="text-[11px] text-white/45 mt-1">WAV, MP3, FLAC, AAC, M4A, OGG, WEBM</p>
            </div>
          )}

          {/* Output Stem Format & Quality */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
            <div>
              <label htmlFor="sep-fmt" className="block text-[11px] text-white/60 mb-1">
                Stem Format
              </label>
              <select
                id="sep-fmt"
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value as "wav" | "flac" | "mp3")}
                className="w-full rounded-xl bg-black/50 border border-white/12 px-3 py-2 text-xs text-white"
              >
                <option value="wav">WAV (Lossless PCM)</option>
                <option value="flac">FLAC (Lossless Compressed)</option>
                <option value="mp3">MP3 (320 kbps)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sep-shifts" className="block text-[11px] text-white/60 mb-1">
                Inference Passes
              </label>
              <select
                id="sep-shifts"
                value={shifts}
                onChange={(e) => setShifts(Number(e.target.value))}
                className="w-full rounded-xl bg-black/50 border border-white/12 px-3 py-2 text-xs text-white"
              >
                <option value={1}>1x Standard Speed</option>
                <option value={2}>2x Equivariant Shifts</option>
              </select>
            </div>
          </div>
        </section>

        {/* AI Model Selection Card */}
        <section className="lg:col-span-7 studio-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white/70">
              2. Demucs Neural Model &amp; Supported Stems
            </h2>
            <span className="text-[11px] text-white/50">Honest Model Matrix</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {models.map((m) => {
              const selected = m.id === selectedModelId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedModelId(m.id)}
                  className={`text-left rounded-2xl p-3.5 border transition-all cursor-pointer ${
                    selected
                      ? "bg-[#2EE59D]/10 border-[#2EE59D]/50 shadow-[0_0_20px_rgba(46,229,157,0.12)]"
                      : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.08]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-white truncate">{m.name}</span>
                    <span className="text-[10px] uppercase px-2 py-0.5 rounded-full bg-white/10 text-white/70 shrink-0">
                      {m.speed_tier}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/55 line-clamp-2 mb-2">{m.description}</p>
                  <div className="flex flex-wrap gap-1">
                    {m.stems.map((st) => (
                      <span
                        key={st}
                        className="text-[10px] px-2 py-0.5 rounded-md border border-white/10 bg-black/40 text-white/85 capitalize"
                      >
                        {st}
                        {m.derived_stems.includes(st) ? "*" : ""}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          {activeModel && (
            <div className="rounded-xl bg-black/40 border border-white/[0.08] p-3 text-[11px] text-white/65 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2EE59D] shrink-0 mt-0.5" />
              <span>{activeModel.derived_note}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-white/50">
              {backendHealthy ? "Real CPU Demucs worker pool ready." : "Connect backend server in Settings first."}
            </span>
            <button
              type="button"
              onClick={() => void handleStartSeparation()}
              disabled={!effectiveFileId || startingJob || !backendHealthy}
              data-testid="start-separation-btn"
              className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold bg-gradient-to-r from-[#2EE59D] to-[#3B9EFF] text-[#05140e] shadow-[0_6px_24px_rgba(46,229,157,0.25)] hover:brightness-110 disabled:opacity-40 cursor-pointer transition-all"
            >
              {startingJob ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>Separate Audio Stems</span>
            </button>
          </div>
        </section>
      </div>

      {/* Processing Queue & Live Logs */}
      {sepJobs.length > 0 && (
        <section className="studio-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#2EE59D]" />
              <h2 className="text-sm font-semibold text-white">Processing Queue &amp; Live Worker Logs</h2>
            </div>
            {runningJob && (
              <button
                type="button"
                onClick={() => void cancelBackgroundJob(runningJob.job_id)}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium bg-[#FF455E]/15 border border-[#FF455E]/40 text-[#FF5D73] hover:bg-[#FF455E]/25 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Cancel Active Job</span>
              </button>
            )}
          </div>

          <div className="space-y-3">
            {sepJobs.slice(0, 4).map((job) => (
              <div key={job.job_id} className="rounded-2xl bg-black/45 border border-white/10 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-semibold text-white">{job.model || "demucs"}</span>
                    <span
                      className={`text-[10px] uppercase px-2 py-0.5 rounded-full font-semibold ${
                        job.status === "completed"
                          ? "bg-[#2EE59D]/20 text-[#2EE59D]"
                          : job.status === "failed"
                            ? "bg-[#FF455E]/20 text-[#FF5D73]"
                            : job.status === "cancelled"
                              ? "bg-white/10 text-white/60"
                              : "bg-[#3B9EFF]/20 text-[#3B9EFF]"
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums font-mono text-xs text-white/80">
                      {Math.round(job.progress)}%
                    </span>
                    {(job.status === "queued" || job.status === "running") && (
                      <button
                        type="button"
                        onClick={() => void cancelBackgroundJob(job.job_id)}
                        className="text-xs text-[#FF5D73] hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      job.status === "failed"
                        ? "bg-[#FF455E]"
                        : "bg-gradient-to-r from-[#3B9EFF] to-[#2EE59D]"
                    }`}
                    style={{ width: `${Math.max(3, job.progress)}%` }}
                  />
                </div>
                <p className="text-xs text-white/70">{job.error || job.message}</p>
                {job.logs.length > 0 && (
                  <div className="max-h-24 overflow-y-auto studio-scroll rounded-xl bg-black/60 p-2.5 font-mono text-[11px] text-white/55 space-y-0.5">
                    {job.logs.slice(-6).map((l, idx) => (
                      <div key={idx}>{l}</div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Separated Stems Output Deck */}
      {latestCompletedJob?.result?.stems && (
        <section className="studio-card rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#2EE59D]" />
                <h2 className="text-base sm:text-lg font-semibold text-white">
                  Verified Separated Stems ({latestCompletedJob.result.stems.length})
                </h2>
              </div>
              <p className="text-xs text-white/55 mt-0.5">
                {latestCompletedJob.result.model_name} · {latestCompletedJob.result.derived_note}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {latestCompletedJob.result.zip_url && (
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadStem(
                      latestCompletedJob.result!.zip_url!,
                      `${latestCompletedJob.job_id}_stems.zip`
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-white cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5 text-[#FFD13B]" />
                  <span>Download ZIP ({formatBytes(latestCompletedJob.result.zip_size_bytes || 0)})</span>
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  await importStemsToProject(
                    latestCompletedJob.result!.stems!,
                    latestCompletedJob.job_id
                  );
                  setSection("studio");
                }}
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold bg-[#2EE59D] text-[#05140e] hover:brightness-110 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Load Stems into Studio</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {latestCompletedJob.result.stems.map((stem) => {
              const color = STEM_COLORS[(stem.name as StemCategory) || "custom"] || "#2EE59D";
              return (
                <div
                  key={stem.file_id}
                  className="rounded-2xl bg-black/50 border border-white/10 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span className="font-semibold text-sm text-white truncate">{stem.label}</span>
                      {stem.derived && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-white/65">
                          Derived
                        </span>
                      )}
                      {stem.verified && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#2EE59D]/15 text-[#2EE59D]">
                          Verified
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDownloadStem(stem.download_url, stem.filename)}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] bg-white/[0.06] hover:bg-white/[0.14] text-white/85 border border-white/10 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>{stem.format.toUpperCase()}</span>
                    </button>
                  </div>

                  <WaveSurferPreview
                    audioUrl={stem.stream_url}
                    peaks={stem.peaks}
                    durationSec={stem.duration_sec}
                    color={color}
                    height={44}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/50 tabular-nums">
                    <span>
                      {formatTimecode(stem.duration_sec)} · {stem.sample_rate}Hz · {formatBytes(stem.size_bytes)}
                    </span>
                    <span>
                      Peak {stem.peak_dbfs} dBFS · RMS {stem.rms_dbfs} dBFS
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
