import React, { useMemo, useState } from "react";
import { ArrowRightLeft, Download, Info, Package, RefreshCw } from "lucide-react";
import { LiveExportPill } from "../components/ui/LiveExportPill";
import { studioApi } from "../services/api";
import { downloadAudioArtifact } from "../services/nativeBridge";
import { getActiveTimelineDuration, useStudioStore } from "../store/studioStore";
import type { ExportFormat, ExportMode, ExportQuality, ExportResponse, JobInfo, Mp3Bitrate } from "../types/studio";
import { estimateExportBytes, formatBytes, formatTimecode } from "../utils/formatters";

const QUALITY_MAP: Record<ExportQuality, Mp3Bitrate> = {
  low: 128,
  standard: 192,
  high: 256,
  maximum: 320,
};

export const ExportPage: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const backendHealthy = useStudioStore((s) => s.backendHealthy);
  const showToast = useStudioStore((s) => s.showToast);

  const [mode, setMode] = useState<ExportMode>("complete_mix");
  const [format, setFormat] = useState<ExportFormat>("mp3");
  const [quality, setQuality] = useState<ExportQuality>("high");
  const [mp3Bitrate, setMp3Bitrate] = useState<Mp3Bitrate>(320);
  const [sampleRate, setSampleRate] = useState<44100 | 48000>(44100);
  const [singleTrackId, setSingleTrackId] = useState<string>("");

  const [exportState, setExportState] = useState<"idle" | "processing" | "ready">("idle");
  const [exportProgress, setExportProgress] = useState(0);
  const [exportResult, setExportResult] = useState<ExportResponse | null>(null);

  // Standalone converter state
  const uploadedFiles = useMemo(
    () => activeProject.tracks.filter((t) => Boolean(t.fileId)),
    [activeProject.tracks]
  );
  const [convertFileId, setConvertFileId] = useState("");
  const [convertFormat, setConvertFormat] = useState<ExportFormat>("flac");
  const [converting, setConverting] = useState(false);
  const [convertResult, setConvertResult] = useState<ExportResponse | null>(null);

  const effectiveTracks = useMemo(() => {
    if (mode === "original" || mode === "stem") {
      const target = activeProject.tracks.find((t) => t.id === singleTrackId) || activeProject.tracks[0];
      return target ? [{ ...target, selected: true }] : [];
    }
    return activeProject.tracks;
  }, [activeProject.tracks, mode, singleTrackId]);

  const durationSec = getActiveTimelineDuration(effectiveTracks);
  const estimatedBytes = estimateExportBytes({
    durationSec,
    format,
    quality,
    mp3BitrateKbps: mp3Bitrate,
    sampleRate,
    trackCount: effectiveTracks.length,
    isZip: mode === "zip_package",
  });

  const handleQualityChange = (q: ExportQuality) => {
    setQuality(q);
    setMp3Bitrate(QUALITY_MAP[q]);
    setSampleRate(q === "high" || q === "maximum" ? 48000 : 44100);
    setExportState("idle");
  };

  const handleStartExport = async () => {
    if (effectiveTracks.length === 0) {
      showToast("Add tracks to your project before exporting.", "info");
      return;
    }
    setExportState("processing");
    setExportProgress(15);
    setExportResult(null);

    try {
      const jobOrResp = await studioApi.exportProject({
        projectId: activeProject.id,
        title: activeProject.name,
        mode,
        tracks: effectiveTracks,
        masterVolume: activeProject.masterVolume,
        masterEffects: activeProject.masterEffects,
        spatial8D: mode === "8d_mix" ? { ...activeProject.spatial8D, enabled: true } : activeProject.spatial8D,
        format,
        quality,
        mp3BitrateKbps: format === "mp3" ? mp3Bitrate : undefined,
        sampleRate,
        asyncJob: true,
      });

      if ("job_id" in jobOrResp) {
        let current: JobInfo = jobOrResp;
        while (current.status === "queued" || current.status === "running") {
          setExportProgress(Math.max(20, current.progress));
          await new Promise((r) => setTimeout(r, 450));
          current = await studioApi.getJob(current.job_id);
        }
        if (current.status === "completed" && current.result) {
          setExportProgress(100);
          setExportResult(current.result as unknown as ExportResponse);
          setExportState("ready");
          showToast("Export ready for download.", "success");
        } else {
          throw new Error(current.error || "Export job failed.");
        }
      } else {
        setExportProgress(100);
        setExportResult(jobOrResp);
        setExportState("ready");
      }
    } catch (err) {
      setExportState("idle");
      showToast(err instanceof Error ? err.message : "Export failed.", "error");
    }
  };

  const handleConvert = async () => {
    const targetFid = convertFileId || uploadedFiles[0]?.fileId;
    if (!targetFid) {
      showToast("Upload a source audio file first to convert.", "info");
      return;
    }
    setConverting(true);
    setConvertResult(null);
    try {
      const res = await studioApi.convertAudio({
        fileId: targetFid,
        projectId: activeProject.id,
        format: convertFormat,
        quality,
        mp3BitrateKbps: convertFormat === "mp3" ? mp3Bitrate : undefined,
        sampleRate,
      });
      setConvertResult(res);
      showToast(`Converted to ${res.format.toUpperCase()}.`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Conversion failed.", "error");
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white">Export Center &amp; Mastering</h1>
        <p className="text-xs sm:text-sm text-white/60">
          Render mixes, individual stems, 8D spatial sessions, or complete ZIP stem packages via FFmpeg.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Export Options */}
        <section className="lg:col-span-7 studio-card rounded-3xl p-6 space-y-5">
          {/* Mode */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-white/70">Export Scope</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: "complete_mix", label: "Complete Mix" },
                  { id: "selected_tracks", label: "Selected Tracks" },
                  { id: "8d_mix", label: "8D Spatial Mix" },
                  { id: "stem", label: "Individual Stem" },
                  { id: "original", label: "Original Track" },
                  { id: "zip_package", label: "ZIP Package" },
                ] as { id: ExportMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    setExportState("idle");
                  }}
                  className={`rounded-xl py-2.5 px-3 text-xs font-medium border transition-all cursor-pointer ${
                    mode === m.id
                      ? "bg-[#2EE59D]/15 border-[#2EE59D]/50 text-[#2EE59D]"
                      : "bg-white/[0.04] border-white/10 text-white/75 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {(mode === "original" || mode === "stem") && activeProject.tracks.length > 0 && (
            <div>
              <label htmlFor="export-track-select" className="block text-xs text-white/60 mb-1">
                Target Track / Stem
              </label>
              <select
                id="export-track-select"
                value={singleTrackId || activeProject.tracks[0]?.id || ""}
                onChange={(e) => {
                  setSingleTrackId(e.target.value);
                  setExportState("idle");
                }}
                className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-xs text-white"
              >
                {activeProject.tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({formatTimecode(t.trimEndSec - t.trimStartSec)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Output Format */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-white/70">Audio Format</span>
            <div className="grid grid-cols-4 gap-2">
              {(["mp3", "wav", "flac", "aac"] as ExportFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => {
                    setFormat(fmt);
                    setExportState("idle");
                  }}
                  className={`rounded-xl py-2.5 text-xs font-semibold uppercase border transition-all cursor-pointer ${
                    format === fmt
                      ? "bg-[#3B9EFF]/20 border-[#3B9EFF]/55 text-[#88c4ff]"
                      : "bg-white/[0.04] border-white/10 text-white/75"
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          {/* Quality Tier & MP3 Bitrates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-white/70">Quality Tier</span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "low", label: "Low Quality" },
                    { id: "standard", label: "Standard" },
                    { id: "high", label: "High Quality" },
                    { id: "maximum", label: "Maximum Quality" },
                  ] as { id: ExportQuality; label: string }[]
                ).map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleQualityChange(q.id)}
                    className={`rounded-xl py-2 px-2.5 text-[11px] font-medium border cursor-pointer ${
                      quality === q.id
                        ? "bg-white/15 border-white/35 text-white"
                        : "bg-white/[0.03] border-white/10 text-white/65"
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-white/70">
                {format === "mp3" ? "MP3 Bitrate" : "Sample Rate"}
              </span>
              {format === "mp3" ? (
                <div className="grid grid-cols-2 gap-2">
                  {([128, 192, 256, 320] as Mp3Bitrate[]).map((kbps) => (
                    <button
                      key={kbps}
                      type="button"
                      onClick={() => {
                        setMp3Bitrate(kbps);
                        setExportState("idle");
                      }}
                      className={`rounded-xl py-2 text-xs font-mono border cursor-pointer ${
                        mp3Bitrate === kbps
                          ? "bg-[#2EE59D]/15 border-[#2EE59D]/50 text-[#2EE59D]"
                          : "bg-white/[0.03] border-white/10 text-white/70"
                      }`}
                    >
                      {kbps} kbps
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {([44100, 48000] as const).map((sr) => (
                    <button
                      key={sr}
                      type="button"
                      onClick={() => {
                        setSampleRate(sr);
                        setExportState("idle");
                      }}
                      className={`rounded-xl py-2 text-xs font-mono border cursor-pointer ${
                        sampleRate === sr
                          ? "bg-[#2EE59D]/15 border-[#2EE59D]/50 text-[#2EE59D]"
                          : "bg-white/[0.03] border-white/10 text-white/70"
                      }`}
                    >
                      {(sr / 1000).toFixed(1)} kHz
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Export Telemetry Summary & Live Trigger */}
        <section className="lg:col-span-5 studio-card rounded-3xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/70">
              <Package className="w-4 h-4 text-[#2EE59D]" />
              <span>Export Specification</span>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl bg-black/45 border border-white/[0.08] p-3">
                <dt className="text-white/45 mb-0.5">Estimated Size</dt>
                <dd className="font-mono font-semibold text-white text-sm tabular-nums">
                  {exportResult ? formatBytes(exportResult.size_bytes) : formatBytes(estimatedBytes)}
                </dd>
              </div>
              <div className="rounded-2xl bg-black/45 border border-white/[0.08] p-3">
                <dt className="text-white/45 mb-0.5">Format</dt>
                <dd className="font-mono font-semibold text-white text-sm uppercase">
                  {mode === "zip_package" ? `ZIP (${format})` : format}
                </dd>
              </div>
              <div className="rounded-2xl bg-black/45 border border-white/[0.08] p-3">
                <dt className="text-white/45 mb-0.5">Bitrate / Depth</dt>
                <dd className="font-mono font-semibold text-white text-sm tabular-nums">
                  {format === "mp3"
                    ? `${mp3Bitrate} kbps`
                    : format === "aac"
                      ? `${QUALITY_MAP[quality]} kbps`
                      : quality === "high" || quality === "maximum"
                        ? "24-bit Lossless"
                        : "16-bit Lossless"}
                </dd>
              </div>
              <div className="rounded-2xl bg-black/45 border border-white/[0.08] p-3">
                <dt className="text-white/45 mb-0.5">Sample Rate</dt>
                <dd className="font-mono font-semibold text-white text-sm tabular-nums">
                  {sampleRate} Hz
                </dd>
              </div>
            </dl>

            <div className="rounded-2xl bg-black/45 border border-white/[0.08] p-3 text-[11px] text-white/60 flex items-start gap-2">
              <Info className="w-4 h-4 text-[#FFD13B] shrink-0 mt-0.5" />
              <span>
                {exportResult?.notice ||
                  "Fidelity Note: Exporting to a lossless format or higher bitrate preserves the current studio signal accurately, but cannot restore frequencies lost in an already-compressed source file."}
              </span>
            </div>
          </div>

          <div className="flex flex-col items-stretch sm:items-end gap-2">
            <LiveExportPill
              state={exportState}
              progress={exportProgress}
              label={`Export ${mode === "zip_package" ? "ZIP Bundle" : format.toUpperCase()}`}
              readyFilename={exportResult?.filename}
              disabled={!backendHealthy || effectiveTracks.length === 0}
              onStart={() => void handleStartExport()}
              onDownload={() => {
                if (exportResult) void downloadAudioArtifact(exportResult.download_url, exportResult.filename);
              }}
            />
          </div>
        </section>
      </div>

      {/* Format Converter Card */}
      <section className="studio-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="w-4 h-4 text-[#A86EFF]" />
          <h2 className="text-sm font-semibold text-white">Direct Audio Format Converter (/api/convert)</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="convert-src" className="block text-xs text-white/60 mb-1">
              Uploaded Source File
            </label>
            <select
              id="convert-src"
              value={convertFileId || uploadedFiles[0]?.fileId || ""}
              onChange={(e) => setConvertFileId(e.target.value)}
              className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-xs text-white"
            >
              {uploadedFiles.length === 0 ? (
                <option value="">No uploaded files in project</option>
              ) : (
                uploadedFiles.map((f) => (
                  <option key={f.id} value={f.fileId}>
                    {f.name} ({f.format.toUpperCase()})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="convert-fmt" className="block text-xs text-white/60 mb-1">
              Target Format
            </label>
            <select
              id="convert-fmt"
              value={convertFormat}
              onChange={(e) => setConvertFormat(e.target.value as ExportFormat)}
              className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-xs text-white"
            >
              <option value="mp3">MP3 ({mp3Bitrate} kbps)</option>
              <option value="wav">WAV (PCM)</option>
              <option value="flac">FLAC (Lossless)</option>
              <option value="aac">AAC (M4A)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => void handleConvert()}
            disabled={converting || uploadedFiles.length === 0 || !backendHealthy}
            className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] disabled:opacity-40 cursor-pointer"
          >
            {converting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ArrowRightLeft className="w-3.5 h-3.5" />}
            <span>{converting ? "Converting..." : "Convert Format"}</span>
          </button>
        </div>

        {convertResult && (
          <div className="rounded-2xl bg-[#2EE59D]/10 border border-[#2EE59D]/30 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-white">{convertResult.filename}</p>
              <p className="text-white/65">
                {formatBytes(convertResult.size_bytes)} · {convertResult.sample_rate} Hz
                {convertResult.notice ? ` · ${convertResult.notice}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void downloadAudioArtifact(convertResult.download_url, convertResult.filename)}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 bg-[#2EE59D] text-black font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
