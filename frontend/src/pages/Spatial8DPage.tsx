import React, { useState } from "react";
import { Headphones, Info, Orbit, Pause, Play, Sparkles } from "lucide-react";
import { LiveExportPill } from "../components/ui/LiveExportPill";
import { StudioSlider } from "../components/ui/StudioSlider";
import { studioApi } from "../services/api";
import { downloadAudioArtifact } from "../services/nativeBridge";
import { useStudioStore } from "../store/studioStore";
import type { ExportFormat, ExportResponse, Spatial8DPattern, Spatial8DTarget } from "../types/studio";

export const Spatial8DPage: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const spatialPan = useStudioStore((s) => s.spatialPan);
  const spatial8D = activeProject.spatial8D;

  const updateSpatial8D = useStudioStore((s) => s.updateSpatial8D);
  const togglePlay = useStudioStore((s) => s.togglePlay);
  const showToast = useStudioStore((s) => s.showToast);

  const [exportFmt, setExportFmt] = useState<ExportFormat>("mp3");
  const [exportState, setExportState] = useState<"idle" | "processing" | "ready">("idle");
  const [exportResult, setExportResult] = useState<ExportResponse | null>(null);

  const handleExport8D = async () => {
    if (activeProject.tracks.length === 0) {
      showToast("Add or import audio tracks first before rendering 8D mix.", "info");
      return;
    }
    setExportState("processing");
    try {
      const res = (await studioApi.exportProject({
        projectId: activeProject.id,
        title: `${activeProject.name}_8D`,
        mode: "8d_mix",
        tracks: activeProject.tracks,
        masterVolume: activeProject.masterVolume,
        masterEffects: activeProject.masterEffects,
        spatial8D: { ...spatial8D, enabled: true },
        format: exportFmt,
        quality: "high",
        mp3BitrateKbps: exportFmt === "mp3" ? 320 : undefined,
        sampleRate: 44100,
      })) as ExportResponse;
      setExportResult(res);
      setExportState("ready");
      showToast("8D Spatial Mix rendered successfully.", "success");
    } catch (err) {
      setExportState("idle");
      showToast(err instanceof Error ? err.message : "8D render failed.", "error");
    }
  };

  // Compute live SVG coordinates for orbiting sound node
  const orbitAngleRad =
    spatial8D.pattern === "circular"
      ? (spatialPan * Math.PI) / 2
      : spatialPan * (Math.PI / 2.2);
  const orbitX = 110 + Math.sin(orbitAngleRad) * 76;
  const orbitY = 110 - Math.cos(orbitAngleRad) * (spatial8D.pattern === "circular" ? 68 : 16);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white">8D Spatial Audio Studio</h1>
          <p className="text-xs sm:text-sm text-white/60">
            Real-time stereo spatial motion, interaural depth cues, room reverb, and multi-tap echo.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => updateSpatial8D({ enabled: !spatial8D.enabled })}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold border transition-all cursor-pointer ${
              spatial8D.enabled
                ? "bg-[#2EE59D] text-[#04140d] border-[#2EE59D] shadow-[0_0_24px_rgba(46,229,157,0.3)]"
                : "bg-white/[0.06] text-white/75 border-white/15"
            }`}
          >
            <Orbit className="w-4 h-4" />
            <span>{spatial8D.enabled ? "8D Engine Active" : "Enable 8D Engine"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!spatial8D.enabled) updateSpatial8D({ enabled: true });
              void togglePlay();
            }}
            className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold bg-white text-black hover:bg-[#3B9EFF] transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? "Pause Preview" : "Live Preview"}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Live 360° Headphone Radar */}
        <section className="lg:col-span-5 studio-card rounded-3xl p-6 flex flex-col items-center justify-between gap-4">
          <div className="w-full flex items-center justify-between text-xs">
            <span className="font-semibold uppercase tracking-wider text-white/70">Spatial Soundstage</span>
            <span className="tabular-nums font-mono text-[#2EE59D]">
              Pan {spatialPan >= 0 ? `+${Math.round(spatialPan * 100)}R` : `${Math.round(spatialPan * 100)}L`}
            </span>
          </div>

          <div className="relative w-[220px] h-[220px] flex items-center justify-center">
            <svg viewBox="0 0 220 220" className="w-full h-full">
              <circle cx="110" cy="110" r="88" fill="none" stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" />
              <circle cx="110" cy="110" r="56" fill="none" stroke="rgba(255,255,255,0.08)" />
              <line x1="22" y1="110" x2="198" y2="110" stroke="rgba(255,255,255,0.07)" />
              <line x1="110" y1="22" x2="110" y2="198" stroke="rgba(255,255,255,0.07)" />
              <text x="14" y="114" fill="rgba(255,255,255,0.45)" fontSize="10">L</text>
              <text x="199" y="114" fill="rgba(255,255,255,0.45)" fontSize="10">R</text>
              <circle
                cx={orbitX}
                cy={orbitY}
                r={spatial8D.enabled ? 11 : 7}
                fill={spatial8D.enabled ? "#2EE59D" : "#3B9EFF"}
                opacity={0.95}
              />
              <circle
                cx={orbitX}
                cy={orbitY}
                r={22}
                fill={spatial8D.enabled ? "rgba(46,229,157,0.18)" : "rgba(59,158,255,0.14)"}
              />
            </svg>
            <div className="absolute flex flex-col items-center justify-center text-white/80 pointer-events-none">
              <Headphones className="w-6 h-6 text-white/85" />
              <span className="text-[10px] text-white/45 mt-1 uppercase tracking-wider">Listener</span>
            </div>
          </div>

          <div className="w-full rounded-2xl bg-black/45 border border-white/[0.08] p-3 text-[11px] text-white/60 flex items-start gap-2">
            <Info className="w-4 h-4 text-[#3B9EFF] shrink-0 mt-0.5" />
            <span>
              Stereo 8D processing creates a spatial headphone sensation using dynamic stereo panning, interaural
              timing/level cues, and reverberant depth—distinct from physical multichannel surround speaker formats.
            </span>
          </div>
        </section>

        {/* Right: Parameters & Target + 8D Export */}
        <section className="lg:col-span-7 studio-card rounded-3xl p-6 space-y-5">
          {/* Motion Pattern */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-white/70">Motion Trajectory</span>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: "circular", label: "Circular 360°" },
                  { id: "left_to_right", label: "Left → Right" },
                  { id: "right_to_left", label: "Right → Left" },
                ] as { id: Spatial8DPattern; label: string }[]
              ).map((pat) => (
                <button
                  key={pat.id}
                  type="button"
                  onClick={() => updateSpatial8D({ pattern: pat.id, enabled: true })}
                  className={`rounded-xl py-2.5 px-3 text-xs font-medium border transition-all cursor-pointer ${
                    spatial8D.pattern === pat.id
                      ? "bg-[#2EE59D]/15 border-[#2EE59D]/50 text-[#2EE59D]"
                      : "bg-white/[0.04] border-white/10 text-white/75 hover:text-white"
                  }`}
                >
                  {pat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Target Stems */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-white/70">Apply 8D Motion To</span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "mix", label: "Complete Mix" },
                  { id: "selected", label: "Selected Tracks" },
                  { id: "vocals", label: "Vocals Only" },
                  { id: "bass", label: "Bass Only" },
                  { id: "drums", label: "Drums Only" },
                ] as { id: Spatial8DTarget; label: string }[]
              ).map((tgt) => (
                <button
                  key={tgt.id}
                  type="button"
                  onClick={() => updateSpatial8D({ target: tgt.id, enabled: true })}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition-all cursor-pointer ${
                    spatial8D.target === tgt.id
                      ? "bg-[#3B9EFF]/20 border-[#3B9EFF]/50 text-[#88c4ff]"
                      : "bg-white/[0.04] border-white/10 text-white/70 hover:text-white"
                  }`}
                >
                  {tgt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <StudioSlider
              label="Orbit Speed"
              value={spatial8D.speed_hz}
              min={0.03}
              max={1.2}
              step={0.01}
              unit=" Hz"
              defaultValue={0.14}
              accentColor="#2EE59D"
              onChange={(v) => updateSpatial8D({ speed_hz: v, enabled: true })}
            />
            <StudioSlider
              label="Stereo Width"
              value={spatial8D.width}
              min={0.5}
              max={2.0}
              step={0.05}
              defaultValue={1.25}
              accentColor="#3B9EFF"
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateSpatial8D({ width: v, enabled: true })}
            />
            <StudioSlider
              label="Spatial Depth"
              value={spatial8D.depth}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0.45}
              accentColor="#A86EFF"
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateSpatial8D({ depth: v, enabled: true })}
            />
            <StudioSlider
              label="Hall Reverb"
              value={spatial8D.reverb_mix}
              min={0}
              max={0.85}
              step={0.02}
              defaultValue={0.22}
              accentColor="#FFD13B"
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateSpatial8D({ reverb_mix: v, enabled: true })}
            />
            <StudioSlider
              label="Spatial Echo"
              value={spatial8D.echo_mix}
              min={0}
              max={0.75}
              step={0.02}
              defaultValue={0.1}
              accentColor="#FF8A2B"
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateSpatial8D({ echo_mix: v, enabled: true })}
            />
          </div>

          {/* Dedicated 8D Export */}
          <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#2EE59D]" />
              <select
                aria-label="8D export format"
                value={exportFmt}
                onChange={(e) => {
                  setExportFmt(e.target.value as ExportFormat);
                  setExportState("idle");
                }}
                className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-xs text-white"
              >
                <option value="mp3">MP3 (320 kbps)</option>
                <option value="wav">WAV (Lossless)</option>
                <option value="flac">FLAC (Lossless)</option>
                <option value="aac">AAC (M4A)</option>
              </select>
            </div>

            <LiveExportPill
              state={exportState}
              progress={85}
              label="Render 8D Mix"
              readyFilename={exportResult?.filename}
              onStart={() => void handleExport8D()}
              onDownload={() => {
                if (exportResult) void downloadAudioArtifact(exportResult.download_url, exportResult.filename);
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
